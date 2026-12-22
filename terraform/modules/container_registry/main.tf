# Responsabilidad unica: el registro de imagenes existe y no admite credenciales
# de larga duracion. Quien puede empujar o descargar no se decide aqui, sino en
# el modulo access_control: mezclar ambas cosas obliga a que este modulo conozca
# identidades que no son asunto suyo.

resource "azurerm_container_registry" "this" {
  name                = var.name
  resource_group_name = var.resource_group_name
  location            = var.location
  sku                 = var.sku
  tags                = var.tags

  # El punto entero del reto es no tener credenciales de larga duracion. El
  # usuario administrador del ACR es exactamente eso: un usuario y una
  # contrasena eternos. Se publica con OIDC y se descarga con la identidad del
  # kubelet, asi que nadie lo necesita.
  admin_enabled = false
}
