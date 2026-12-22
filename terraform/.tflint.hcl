# Reglas de calidad de codigo Terraform. Solo el ruleset `terraform`, que viene
# incluido en el binario: el de azurerm habria que descargarlo con `tflint --init`
# desde GitHub en cada ejecucion de CI, y una dependencia de red mas en un control
# bloqueante se paga en falsos rojos. Lo que ese ruleset anadiria -SKUs y tamanos
# de VM inexistentes- lo detecta igual el primer `plan` contra Azure.

config {
  # Sin esto solo analiza la raiz, y los cuatro modulos -que es donde estan los
  # recursos- se quedarian sin revisar.
  call_module_type = "all"
}

plugin "terraform" {
  enabled = true
  preset  = "all"
}
