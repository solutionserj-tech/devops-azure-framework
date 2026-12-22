variable "container_registry_id" {
  description = "Id del registro sobre el que se conceden los permisos de imagen."
  type        = string
}

variable "kubernetes_cluster_id" {
  description = "Id del cluster sobre el que se conceden los permisos de despliegue."
  type        = string
}

variable "kubernetes_namespace" {
  description = <<-EOT
    Namespace al que queda acotado el permiso de escritura del pipeline. Es la
    diferencia entre poder desplegar una aplicacion y poder escribir en todo el
    cluster.
  EOT
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$", var.kubernetes_namespace))
    error_message = "Un namespace de Kubernetes es una etiqueta RFC 1123: minusculas, digitos y guiones, sin empezar ni terminar en guion."
  }
}

variable "pipeline_principal_id" {
  description = "Id de objeto del service principal con el que GitHub Actions publica y despliega."
  type        = string
}

variable "kubelet_principal_id" {
  description = "Id de objeto de la identidad con la que los nodos del cluster descargan imagenes."
  type        = string
}
