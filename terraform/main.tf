# Composicion. Este fichero no declara infraestructura: decide que modulos se
# combinan y les pasa lo que cada uno necesita. Leerlo de arriba abajo deberia
# bastar para entender el conjunto sin abrir ningun modulo.
#
# Reproduce exactamente lo que docs/azure-setup.md explica a mano. Si los dos
# dejan de coincidir, el documento manda: es el que se ha ejecutado contra Azure.
#
# El grupo de recursos se queda aqui y no en un modulo: es el ambito en el que
# viven los demas, un unico recurso sin logica, y envolverlo seria ceremonia.

resource "azurerm_resource_group" "this" {
  name     = var.resource_group_name
  location = var.location
  tags     = local.common_tags
}

module "container_registry" {
  source = "./modules/container_registry"

  name                = var.acr_name
  resource_group_name = azurerm_resource_group.this.name
  location            = azurerm_resource_group.this.location
  sku                 = var.acr_sku
  tags                = local.common_tags
}

module "kubernetes_cluster" {
  source = "./modules/kubernetes_cluster"

  name                   = var.aks_cluster_name
  resource_group_name    = azurerm_resource_group.this.name
  location               = azurerm_resource_group.this.location
  tenant_id              = var.tenant_id
  node_count             = var.aks_node_count
  vm_size                = var.aks_vm_size
  kubernetes_version     = var.aks_kubernetes_version
  local_account_disabled = var.aks_local_account_disabled
  tags                   = local.common_tags
}

# Identidades de los repositorios consumidores. Una instancia del MISMO modulo
# por entrada del mapa: no hay logica nueva, solo otra identidad con su propio
# par de subjects.
#
# Antes esto eran dos bloques -uno en singular para un consumidor distinguido y
# un `for_each` para los demas- que hacian exactamente lo mismo con dos juegos de
# variables. D-055 los unifico. Las direcciones del estado de lo que ya estaba
# aplicado se conservan con los bloques de moved.tf.
module "consumer_identity" {
  source   = "./modules/github_oidc_identity"
  for_each = var.consumers

  github_org         = var.github_org
  github_repository  = each.value.github_repository
  deploy_environment = each.value.deploy_environment
  subject_prefix     = each.value.github_subject_prefix
}

# Va el ultimo a proposito: es el unico que necesita conocer a los tres
# anteriores, y es la razon por la que las asignaciones de rol se componen desde
# la raiz en vez de dentro de cada modulo. Un modulo que llama a otro deja de
# poder sustituirse.
module "access_control" {
  source = "./modules/access_control"

  container_registry_id = module.container_registry.id
  kubernetes_cluster_id = module.kubernetes_cluster.id
  kubelet_principal_id  = module.kubernetes_cluster.kubelet_identity_principal_id

  # Cada consumidor recibe los tres roles del pipeline sobre el mismo registro y
  # el mismo cluster, pero *RBAC Writer* va acotado a SU namespace y no a uno
  # compartido: compartirlo dejaba al pipeline de un repositorio borrar lo que
  # habia desplegado el de al lado (D-056).
  #
  # El cuarto rol -AcrPull del kubelet- NO se reparte por consumidor: es del
  # cluster, no del repositorio, y asignarlo dos veces sobre el mismo principal y
  # el mismo scope hace que Azure responda RoleAssignmentExists.
  pipelines = {
    for key, consumer in var.consumers : key => {
      principal_id = module.consumer_identity[key].principal_id
      namespace    = consumer.namespace
    }
  }
}
