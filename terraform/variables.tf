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

variable "aks_namespace" {
  description = "Namespace donde despliega el consumidor. Acota el permiso de escritura del service principal."
  type        = string
}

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
# Repositorio consumidor que se autentica
# ---------------------------------------------------------------------------

variable "github_org" {
  description = "Organizacion de GitHub duena del repositorio consumidor."
  type        = string
}

variable "github_repository" {
  description = "Repositorio consumidor, solo el nombre."
  type        = string
}

variable "github_subject_prefix" {
  description = <<-EOT
    Prefijo del `subject` de las credenciales federadas. Vacio usa el clasico
    `repo:<org>/<repo>`. Rellenalo con lo que devuelva GitHub cuando el
    repositorio use subjects inmutables (por defecto desde el 15/07/2026):
      gh api repos/<org>/<repo>/actions/oidc/customization/sub --jq .sub_claim_prefix
  EOT
  type        = string
  default     = ""
}

variable "deploy_environment" {
  description = <<-EOT
    Environment protegido de GitHub. Tiene que coincidir EXACTAMENTE con el nombre
    del environment en GitHub: de el sale el `subject` de la segunda credencial
    federada.
  EOT
  type        = string
  default     = "production"
}

# ---------------------------------------------------------------------------
# Transversal
# ---------------------------------------------------------------------------

variable "tags" {
  description = "Etiquetas aplicadas a todos los recursos. Se anaden a la marca de gestion de locals.tf."
  type        = map(string)
  default     = {}
}
