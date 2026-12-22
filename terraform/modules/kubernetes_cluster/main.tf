# Responsabilidad unica: el cluster donde despliega el consumidor, con la
# integracion con Entra ID encendida para que los permisos se puedan acotar
# despues con asignaciones de rol de Azure. Ni los roles ni el registro de
# imagenes se tocan aqui.

resource "azurerm_kubernetes_cluster" "this" {
  name                = var.name
  resource_group_name = var.resource_group_name
  location            = var.location
  dns_prefix          = var.name
  kubernetes_version  = var.kubernetes_version
  tags                = var.tags

  local_account_disabled = var.local_account_disabled

  default_node_pool {
    name       = "system"
    node_count = var.node_count
    vm_size    = var.vm_size

    # Se declara aunque coincida con lo que AKS pone por defecto. Si no se
    # declara, Azure lo rellena solo y cada `plan` propone quitarlo: un plan que
    # nunca sale limpio deja de servir para detectar deriva, que es justo para lo
    # que se ejecuta en CI.
    upgrade_settings {
      max_surge = var.node_pool_max_surge
    }
  }

  # Obligatorio desde azurerm 5.x. `Manual` mantiene el pool fijo de arriba. El
  # otro modo delega la eleccion de nodos en el aprovisionamiento automatico de
  # AKS, que para dos nodos de tamano conocido solo anade una pieza en
  # movimiento.
  node_provisioning_profile {
    mode = "Manual"
  }

  identity {
    type = "SystemAssigned"
  }

  # Hace falta para poder acotar el permiso de escritura a un namespace con una
  # asignacion de rol de Azure. Sin esto, el unico camino es un Role + RoleBinding
  # dentro del cluster, que ya no se gestiona desde aqui.
  azure_active_directory_role_based_access_control {
    azure_rbac_enabled = true
    tenant_id          = var.tenant_id
  }
}
