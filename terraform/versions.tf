# Versiones y estado. La raiz es la unica que fija versiones exactas: los modulos
# solo declaran el minimo que necesitan, para poder reutilizarse desde otra raiz
# que use otra version del proveedor.

terraform {
  required_version = ">= 1.9"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 5.0"
    }
    azuread = {
      source  = "hashicorp/azuread"
      version = "~> 3.0"
    }
  }

  # El estado se queda en local a proposito: para un reto de un solo operador es
  # una pieza menos que explicar. En cuanto lo toque mas de una persona hace falta
  # estado remoto con bloqueo, o dos `apply` simultaneos se pisan. Descomentar y
  # rellenar; el contenedor y la cuenta de almacenamiento se crean aparte, porque
  # el backend no puede crear aquello donde guarda su propio estado.
  #
  # El estado contiene ids y nombres de recursos: va cifrado y con acceso
  # restringido, nunca en Git.
  #
  # backend "azurerm" {
  #   resource_group_name  = "<grupo-del-estado>"
  #   storage_account_name = "<cuenta-del-estado>"
  #   container_name       = "tfstate"
  #   key                  = "devops-azure-framework.tfstate"
  #   use_oidc             = true
  # }
}
