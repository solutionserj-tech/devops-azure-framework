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

variable "kubelet_principal_id" {
  description = "Id de objeto de la identidad con la que los nodos del cluster descargan imagenes."
  type        = string
}

variable "pipeline_principal_ids" {
  description = <<-EOT
    Ids de objeto de los service principals con los que GitHub Actions publica y
    despliega, indexados por la clave del consumidor. Cada uno recibe los mismos
    tres roles: AcrPush sobre el registro, Cluster User sobre el cluster y RBAC
    Writer acotado al namespace.

    Es un mapa y no un principal suelto mas un mapa de «adicionales» porque los
    dos caminos concedian exactamente los mismos permisos por dos vias distintas
    (D-055). La clave entra en el nombre de la entrada de la tabla -`<clave>_acr_push`,
    que es como sale en `granted_roles`- y en la direccion del estado; no entra en
    ningun nombre de Azure.
  EOT
  type        = map(string)

  validation {
    condition     = length(var.pipeline_principal_ids) > 0
    error_message = "Sin ningun principal no hay nada que autorizar: estos permisos existen para que alguien despliegue."
  }
}
