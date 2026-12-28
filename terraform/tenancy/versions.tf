# Raiz separada de la de al lado a proposito, y no un modulo mas de aquella.
#
# El motivo no es el tamano, es el ciclo de vida. La raiz principal crea el
# registro, el cluster y las identidades: cambia cuando cambia la
# infraestructura. Esta escribe DENTRO del cluster: cambia cada vez que entra un
# microservicio. Juntarlas obligaria a configurar el proveedor de Kubernetes con
# la salida de un recurso de la misma raiz, que es el patron que falla en un
# `apply` desde cero -el `plan` no conoce la credencial todavia- y que ademas
# ata un `apply` de namespaces a un `plan` que toca el cluster entero.
#
# El estado es el suyo, no el de la otra: un `apply` que falle aqui deja un
# namespace a medias, no un grupo de recursos.

terraform {
  required_version = ">= 1.9"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 5.0"
    }
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 2.38"
    }
    helm = {
      source  = "hashicorp/helm"
      version = "~> 3.0"
    }
  }

  # Estado local, igual que la raiz principal y por el mismo motivo: para un
  # operador es una pieza menos. En cuanto sean dos, hace falta bloqueo.
  # backend "azurerm" {}
}
