# Ningun nombre de recurso lleva valor por defecto. Los defaults que si existen son
# decisiones de politica o de coste, no identidades, y estan justificados uno a uno.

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

variable "acr_name" {
  description = "Nombre del ACR, sin el sufijo .azurecr.io. Global, 5-50 caracteres alfanumericos en minuscula."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{5,50}$", var.acr_name))
    error_message = "El nombre del ACR solo admite minusculas y digitos, entre 5 y 50 caracteres. Azure rechaza guiones aqui."
  }
}

variable "aks_cluster_name" {
  description = "Nombre del cluster de AKS."
  type        = string
}

variable "aks_namespace" {
  description = "Namespace donde despliega el consumidor. Acota el permiso de escritura del service principal."
  type        = string
}

variable "github_org" {
  description = "Organizacion de GitHub duena del repositorio consumidor."
  type        = string
}

variable "github_repository" {
  description = "Repositorio consumidor, solo el nombre."
  type        = string
}

variable "deploy_environment" {
  description = <<-EOT
    Environment protegido de GitHub. Tiene que coincidir EXACTAMENTE con el nombre del
    environment en GitHub: de el sale el `subject` de la segunda credencial federada.
  EOT
  type        = string
  default     = "production"
}

# ---- Decisiones de coste y politica, no identidades ----

variable "acr_sku" {
  description = "SKU del ACR. Basic basta para el reto; Premium solo aporta geo-replicacion y private link."
  type        = string
  default     = "Basic"
}

variable "aks_node_count" {
  description = "Nodos del pool por defecto. Dos para que `maxUnavailable: 0` pueda reprogramar durante un rollout."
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
    Version de Kubernetes. Vacio deja que AKS elija la por defecto. Si la fijas,
    recuerda que `kubectl` en el framework debe quedar a una minor como mucho de esta.
  EOT
  type        = string
  default     = ""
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

variable "tags" {
  description = "Etiquetas aplicadas a todos los recursos."
  type        = map(string)
  default     = {}
}
