# El modulo declara el minimo que necesita; la raiz es quien fija la version
# exacta y quien configura el proveedor. Un modulo que fija version o que define
# un bloque `provider` no se puede reutilizar desde otra raiz.
terraform {
  required_version = ">= 1.9"

  required_providers {
    azuread = {
      source  = "hashicorp/azuread"
      version = ">= 3.0"
    }
  }
}
