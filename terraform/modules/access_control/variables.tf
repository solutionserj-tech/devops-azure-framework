variable "container_registry_id" {
  description = "Id del registro sobre el que se conceden los permisos de imagen."
  type        = string
}

variable "kubernetes_cluster_id" {
  description = "Id del cluster sobre el que se conceden los permisos de despliegue."
  type        = string
}

variable "kubelet_principal_id" {
  description = "Id de objeto de la identidad con la que los nodos del cluster descargan imagenes."
  type        = string
}

variable "pipelines" {
  description = <<-EOT
    Los pipelines que publican y despliegan, indexados por la clave del
    consumidor. De cada uno hacen falta dos cosas: el id de objeto de su service
    principal y el namespace al que queda acotado su permiso de escritura.

    Es un mapa y no un principal suelto mas un mapa de «adicionales» porque los
    dos caminos concedian exactamente los mismos permisos por dos vias distintas
    (D-055). La clave entra en el nombre de la entrada de la tabla -`<clave>_acr_push`,
    que es como sale en `granted_roles`- y en la direccion del estado; no entra en
    ningun nombre de Azure.

    El namespace viene por pipeline y no como una variable suelta del modulo
    porque es la diferencia entre poder desplegar UNA aplicacion y poder escribir
    donde despliega el de al lado (D-056). Que no se repita entre consumidores lo
    comprueba la raiz, que es quien ve el mapa entero.
  EOT
  type = map(object({
    principal_id = string
    namespace    = string
  }))

  validation {
    condition     = length(var.pipelines) > 0
    error_message = "Sin ningun pipeline no hay nada que autorizar: estos permisos existen para que alguien despliegue."
  }

  validation {
    condition = alltrue([
      for p in var.pipelines : can(regex("^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$", p.namespace))
    ])
    error_message = "Un namespace de Kubernetes es una etiqueta RFC 1123: minusculas, digitos y guiones, sin empezar ni terminar en guion."
  }
}
