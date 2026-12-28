# Entradas de la raiz, agrupadas por responsabilidad y en el mismo orden en que
# main.tf compone los modulos.
#
# Ningun nombre de recurso lleva valor por defecto. Los defaults que si existen
# son decisiones de politica o de coste, no identidades, y estan justificados uno
# a uno.
#
# Las validaciones de formato viven en el modulo que usa el valor, no aqui: es el
# modulo el que conoce la regla, y repetirla en los dos sitios garantiza que un
# dia discrepen.

# ---------------------------------------------------------------------------
# Donde se crea todo
# ---------------------------------------------------------------------------

variable "subscription_id" {
  description = "Subscription de Azure donde se crea todo."
  type        = string
}

variable "tenant_id" {
  description = "Tenant de Entra ID donde vive la app registration."
  type        = string
}

variable "resource_group_name" {
  description = "Grupo de recursos a crear."
  type        = string
}

variable "location" {
  description = "Region de Azure, p.ej. brazilsouth. Sin valor por defecto: la region es una decision real."
  type        = string
}

# ---------------------------------------------------------------------------
# Registro de contenedores
# ---------------------------------------------------------------------------

variable "acr_name" {
  description = "Nombre del ACR, sin el sufijo .azurecr.io. Es global en todo Azure."
  type        = string
}

variable "acr_sku" {
  description = "SKU del ACR. Basic basta para el reto; Premium solo aporta geo-replicacion y private link."
  type        = string
  default     = "Basic"
}

# ---------------------------------------------------------------------------
# Cluster de Kubernetes
# ---------------------------------------------------------------------------

variable "aks_cluster_name" {
  description = "Nombre del cluster de AKS."
  type        = string
}

# El namespace ya no es uno solo ni vive aqui: cada consumidor declara el suyo en
# `consumers`. Ver D-056.

variable "aks_node_count" {
  description = "Nodos del pool por defecto."
  type        = number
  default     = 2
}

variable "aks_vm_size" {
  description = "Tamano de los nodos. El mas barato que sostiene el plano de datos de AKS."
  type        = string
  default     = "Standard_B2s"
}

variable "aks_kubernetes_version" {
  description = <<-EOT
    Version de Kubernetes. `null` deja que AKS elija la suya por defecto. Si la
    fijas, recuerda que `kubectl` en el framework debe quedar a una version menor
    como mucho de esta.
  EOT
  type        = string
  default     = null
}

variable "aks_local_account_disabled" {
  description = <<-EOT
    Desactiva las credenciales de administrador local del cluster. Es lo correcto
    -el pipeline no las usa, entra por OIDC y Azure RBAC- pero deja `false` por
    defecto para no quedarte fuera del cluster si la integracion con Entra ID no
    esta rematada. Ponlo a `true` cuando hayas comprobado que entras sin ellas.
  EOT
  type        = bool
  default     = false
}

# ---------------------------------------------------------------------------
# Repositorios consumidores que se autentican
# ---------------------------------------------------------------------------

variable "github_org" {
  description = "Organizacion de GitHub duena de los repositorios consumidores. Una sola para todos: la federacion se hace por repositorio, pero la organizacion va dentro del subject y aqui no se mezclan tenants."
  type        = string
}

variable "consumers" {
  description = <<-EOT
    Los repositorios consumidores que comparten este registro y este cluster,
    todos en el MISMO mapa. Antes habia dos caminos para lo mismo -un consumidor
    principal con variables sueltas y los demas en una tabla aparte-, y D-055 los
    unifico en este.

    Cada entrada crea su PROPIA identidad: application, service principal y dos
    credenciales federadas, mas las tres asignaciones de rol del pipeline sobre
    el registro, el cluster y el namespace. `AcrPull` no se repite por
    consumidor: es de la identidad kubelet, que es del cluster y no del
    repositorio.

    Hace falta una entrada por repositorio porque el `subject` del token de OIDC
    lleva dentro el repositorio -y, en el formato inmutable, su ID numerico-: una
    credencial emitida para un repositorio no sirve para otro, y el intercambio
    falla con AADSTS700213.

    Son identidades separadas y no credenciales extra sobre la misma aplicacion a
    proposito. Compartir identidad daria a los dos repositorios exactamente los
    mismos permisos, de modo que comprometer uno seria comprometer los dos; y
    ampliar permisos por comodidad es justo lo que D-042 se niega a hacer.

    La clave del mapa entra en las direcciones del estado y en los nombres de la
    tabla de roles -`<clave>_acr_push` y sus dos hermanas, que es como salen en
    `granted_roles`-. Cambiarla destruye y recrea la identidad, y con ella el
    `client_id` que habria que volver a escribir en el secreto del repositorio.
    En Azure no entra en ningun nombre: todos salen de `github_repository`.

    `deploy_environment` no lleva valor por defecto a proposito. Tiene que
    coincidir caracter a caracter con el nombre del Environment en GitHub, y un
    default silencioso es exactamente la trampa que describe R-020: el desajuste
    no se ve hasta que el despliegue falla con AADSTS700213.

    `namespace` tampoco lo lleva, y ademas tiene que ser DISTINTO en cada
    consumidor. Compartirlo es lo que hacia que *RBAC Writer* de uno alcanzara a
    los Deployments del otro: no es un detalle de orden, es que el pipeline de un
    repositorio podia borrar lo que habia desplegado el de al lado (D-056).

    El namespace tiene que EXISTIR antes del primer despliegue, y no lo crea ni
    Terraform ni el pipeline: crear namespaces es permiso de ambito de cluster y
    *RBAC Writer* esta acotado a uno que ya existe. Lo crea el operador, con el
    comando que esta en docs/azure-setup.md.

    Ejemplo:
      consumers = {
        node = {
          github_repository     = "mibanco-challenge-api"
          deploy_environment    = "development"
          namespace             = "mibanco-challenge-api"
          github_subject_prefix = "repo:miorg@123456/mirepo@7890123"
        }
        py = {
          github_repository     = "mibanco-challenge-api-py"
          deploy_environment    = "development"
          namespace             = "mibanco-challenge-api-py"
          github_subject_prefix = "repo:miorg@123456/mirepo-py@7890124"
        }
      }
  EOT
  type = map(object({
    github_repository  = string
    deploy_environment = string

    # El namespace de Kubernetes donde despliega, y el unico sitio del cluster
    # sobre el que su pipeline tiene *RBAC Writer*. Uno por consumidor: ver la
    # validacion de abajo y D-056.
    namespace = string

    # Vacio construye el clasico `repo:<org>/<repo>`. Rellenalo con lo que
    # devuelva GitHub cuando el repositorio use subjects inmutables (por defecto
    # desde el 15/07/2026), sin deducirlo (R-021):
    #   gh api repos/<org>/<repo>/actions/oidc/customization/sub --jq .sub_claim_prefix
    github_subject_prefix = optional(string, "")
  }))

  validation {
    condition     = length(var.consumers) > 0
    error_message = "Hace falta al menos un consumidor: el registro y el cluster existen para que alguien despliegue en ellos."
  }

  validation {
    condition     = alltrue([for c in var.consumers : c.github_repository != ""])
    error_message = "Cada consumidor necesita github_repository."
  }

  validation {
    condition     = alltrue([for c in var.consumers : c.deploy_environment != ""])
    error_message = "Cada consumidor necesita deploy_environment: de el sale el subject de su segunda credencial federada."
  }

  # Dos entradas con el mismo repositorio serian dos identidades para el mismo
  # sitio, y las salidas -indexadas por repositorio- solo ensenarian una de las
  # dos, que es la clase de fallo callado que D-054 vino a cerrar. Antes esta
  # comprobacion era cruzada contra `github_repository`; con un solo mapa se
  # resuelve dentro de la propia variable.
  validation {
    condition     = length(distinct([for c in var.consumers : c.github_repository])) == length(var.consumers)
    error_message = "Hay dos entradas con el mismo github_repository: deja solo una."
  }

  validation {
    condition = alltrue([
      for c in var.consumers : can(regex("^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$", c.namespace))
    ])
    error_message = "Cada namespace es una etiqueta RFC 1123: minusculas, digitos y guiones, sin empezar ni terminar en guion."
  }

  # Esta es la comprobacion que da sentido a D-056. Dos consumidores en el mismo
  # namespace vuelven a tener *RBAC Writer* sobre los Deployments del otro, y el
  # `plan` no lo diria: las dos asignaciones serian validas y distintas, con el
  # mismo scope.
  validation {
    condition     = length(distinct([for c in var.consumers : c.namespace])) == length(var.consumers)
    error_message = "Hay dos consumidores en el mismo namespace: el pipeline de uno podria borrar lo que despliega el otro. Dale un namespace propio a cada uno."
  }
}

# ---------------------------------------------------------------------------
# Transversal
# ---------------------------------------------------------------------------

variable "tags" {
  description = "Etiquetas aplicadas a todos los recursos. Se anaden a la marca de gestion de locals.tf."
  type        = map(string)
  default     = {}
}
