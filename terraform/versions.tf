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
  # backend "azurerm" {
  #   resource_group_name  = "<grupo-del-estado>"
  #   storage_account_name = "<cuenta-del-estado>"
  #   container_name       = "tfstate"
  #   key                  = "devops-azure-framework.tfstate"
  #   use_oidc             = true
  # }
}

provider "azurerm" {
  subscription_id = var.subscription_id
  features {}
}

provider "azuread" {
  tenant_id = var.tenant_id
}
