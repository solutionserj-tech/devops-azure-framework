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
  description = "Nodos del pool por defecto. Dos o mas para tener resiliencia de nodo; uno solo vale para entornos de prueba."
  type        = number
  default     = 2

  # El minimo es uno, pero el valor por defecto sigue siendo dos: lo barato
  # hay que pedirlo a proposito.
  #
  # El motivo que antes exigia dos es real pero condicional, no absoluto. La
  # plantilla del framework despliega con `maxUnavailable: 0` y `maxSurge: 1`,
  # asi que un rollout necesita hueco para un pod mas, y con un unico nodo ese
  # hueco tiene que salir del mismo nodo. Con los valores por defecto -dos
  # replicas de 50m de CPU y 96Mi de memoria- los tres pods caben de sobra en
  # un Standard_B2s, y la plantilla no lleva `podAntiAffinity` ni
  # `topologySpreadConstraints` que obliguen a repartirlos entre nodos. Subir
  # `replicas` o las peticiones sin subir el nodo si deja el rollout esperando
  # hueco indefinidamente.
  #
  # Lo que un solo nodo cuesta siempre, quepa o no el surge: no hay
  # resiliencia de nodo -si cae, caen todas las replicas- y un upgrade del
  # cluster no tiene donde drenar, asi que `maxUnavailable: 0` deja de ser una
  # promesa que el cluster pueda cumplir.
  validation {
    condition     = var.node_count >= 1
    error_message = "El pool necesita al menos un nodo."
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

variable "node_pool_max_surge" {
  description = <<-EOT
    Nodos extra que AKS puede anadir al actualizar el pool, como numero o como
    porcentaje. `10%` es lo que AKS aplica por defecto y lo que se declara aqui
    para que el `plan` salga limpio. Con un solo nodo cualquier porcentaje
    redondea a uno.
  EOT
  type        = string
  default     = "10%"

  validation {
    condition     = can(regex("^[1-9][0-9]*%?$", var.node_pool_max_surge))
    error_message = "Un entero positivo o un porcentaje, por ejemplo `1` o `10%`."
  }
}
