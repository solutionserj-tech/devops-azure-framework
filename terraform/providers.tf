# Los proveedores se configuran solo aqui. Un modulo que define su propio bloque
# `provider` deja de poder usarse con `for_each` o `count` y obliga a cualquier
# raiz que lo consuma a heredar esa configuracion.
#
# Ninguno recibe credenciales: en un runner las toma del token OIDC y en local del
# `az login` del operador. No hay sitio donde poner una clave, que es justo lo que
# se busca.

provider "azurerm" {
  subscription_id = var.subscription_id
  features {}
}

provider "azuread" {
  tenant_id = var.tenant_id
}
