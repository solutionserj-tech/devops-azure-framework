variable "name" {
  description = "Nombre del cluster. Se usa tambien como prefijo DNS del plano de control."
  type        = string

  validation {
    condition     = can(regex("^[a-zA-Z0-9][a-zA-Z0-9_-]{0,61}[a-zA-Z0-9]$", var.name))
    error_message = "El nombre del cluster debe empezar y terminar en alfanumerico y admite guiones o guiones bajos en medio."
  }
}

variable "resource_group_name" {
  description = "Grupo de recursos que contiene el cluster."
  type        = string
}

variable "location" {
  description = "Region de Azure donde se crea el cluster."
  type        = string
}

variable "tenant_id" {
  description = "Tenant de Entra ID contra el que el cluster resuelve identidades para Azure RBAC."
  type        = string
}

variable "node_count" {
  description = "Nodos del pool por defecto."
  type        = number
  default     = 2

  # Dos, no uno: con un solo nodo un rollout con `maxUnavailable: 0` no tiene
  # donde programar el pod nuevo y se queda esperando para siempre.
  validation {
    condition     = var.node_count >= 2
    error_message = "Hacen falta al menos dos nodos para que un rollout sin indisponibilidad pueda reprogramar."
  }
}

variable "vm_size" {
  description = "Tamano de los nodos del pool por defecto."
  type        = string
  default     = "Standard_B2s"
}

variable "kubernetes_version" {
  description = <<-EOT
    Version de Kubernetes del plano de control. `null` deja que AKS elija la suya
    por defecto. Si la fijas, recuerda que el pin de `kubectl` en el framework
    debe quedar a una version menor como mucho de esta.
  EOT
  type        = string
  default     = null

  validation {
    condition     = var.kubernetes_version == null || can(regex("^[0-9]+\\.[0-9]+(\\.[0-9]+)?$", var.kubernetes_version))
    error_message = "Usa el formato 1.31 o 1.31.2, o deja null para que AKS elija."
  }
}

variable "local_account_disabled" {
  description = <<-EOT
    Desactiva las credenciales de administrador local del cluster. Es lo correcto
    -el pipeline no las usa, entra por OIDC y Azure RBAC- pero el valor por
    defecto es `false` para no quedarte fuera del cluster si la integracion con
    Entra ID no esta rematada. Ponlo a `true` cuando hayas comprobado que entras
    sin ellas.
  EOT
  type        = bool
  default     = false
}

variable "tags" {
  description = "Etiquetas aplicadas al cluster."
  type        = map(string)
  default     = {}
}
