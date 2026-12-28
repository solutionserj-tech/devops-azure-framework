# ---------------------------------------------------------------------------
# A que suscripcion y a que cluster
# ---------------------------------------------------------------------------
# Repetidas a proposito, no heredadas. Esta raiz no es un modulo de la de al
# lado: tiene su propio estado y su propio ciclo, y pedirle los tres datos que
# identifican el cluster es mas barato que atarla a la otra para siempre.

variable "subscription_id" {
  description = "Id de la suscripcion de Azure donde vive el cluster. El mismo valor que en la raiz principal."
  type        = string

  validation {
    condition     = var.subscription_id != ""
    error_message = "subscription_id no puede estar vacio."
  }
}

variable "resource_group_name" {
  description = "Grupo de recursos donde vive el cluster. Salida `aks_resource_group` de la raiz principal."
  type        = string

  validation {
    condition     = var.resource_group_name != ""
    error_message = "resource_group_name no puede estar vacio."
  }
}

variable "aks_cluster_name" {
  description = "Nombre del cluster de AKS. Salida `aks_cluster` de la raiz principal. Aqui se consume, no se crea."
  type        = string

  validation {
    condition     = var.aks_cluster_name != ""
    error_message = "aks_cluster_name no puede estar vacio."
  }
}

# ---------------------------------------------------------------------------
# De donde salen los namespaces
# ---------------------------------------------------------------------------

variable "infra_state_path" {
  description = "Ruta al fichero de estado de la raiz principal, de donde se lee `consumer_namespaces`. Relativa a este directorio. El dia que el estado de la raiz principal se mueva a un backend remoto, esto y el bloque `terraform_remote_state` de providers.tf cambian a la vez."
  type        = string
  default     = "../terraform.tfstate"
}

variable "adopt_existing_namespaces" {
  description = <<-DESC
    Namespaces que YA existen en el cluster y hay que adoptar en vez de crear.
    Para el primer `apply`: Terraform los importa en vez de crearlos. Dejarlos
    aqui despues no rompe nada -Terraform ignora un `import` cuyo destino ya
    esta en el estado-, pero vaciala igual: lo que esta lista afirma es que esos
    namespaces todavia no estan adoptados. Existe porque `mibanco-devsecops` se
    creo a mano antes que esta raiz y borrarlo y rehacerlo tiraria el Deployment
    de Node que corre dentro.
  DESC
  type        = set(string)
  default     = []
}

# ---------------------------------------------------------------------------
# Exposicion publica (fase 3)
# ---------------------------------------------------------------------------

variable "install_ngrok_operator" {
  description = "Instala el operador de ngrok en el cluster. En `false` -el valor por defecto- esta raiz solo gestiona namespaces y no hace falta ningun token."
  type        = bool
  default     = false
}

variable "ngrok_access_token" {
  description = "Token de ngrok con el que el operador se autentica. Pasalo por `TF_VAR_ngrok_access_token`, nunca en un .tfvars: a diferencia del resto de este repositorio, esto SI es un secreto y da de alta endpoints publicos en la cuenta de ngrok (R-027)."
  type        = string
  default     = ""
  sensitive   = true
}

variable "ngrok_operator_namespace" {
  description = "Namespace donde se instala el operador de ngrok. Separado de los namespaces de los consumidores: es componente de plataforma, no carga de trabajo de nadie."
  type        = string
  default     = "ngrok-operator"
}

variable "ngrok_operator_chart_version" {
  description = "Version del chart `ngrok/ngrok-operator`. Fijada por el mismo motivo que Trivy o yq: una version que se mueve sola no es una dependencia controlada. Cambiarla es una decision, no un efecto secundario de reinstalar."
  type        = string
  default     = "0.21.0"
}

# ---------------------------------------------------------------------------
# Etiquetado
# ---------------------------------------------------------------------------

variable "labels" {
  description = "Etiquetas extra que se anaden a cada namespace creado aqui. Las que pone esta raiz para identificar al consumidor van primero y estas pueden sobrescribirlas."
  type        = map(string)
  default     = {}
}
