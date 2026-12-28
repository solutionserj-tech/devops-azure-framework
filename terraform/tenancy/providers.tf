# Configuracion de los proveedores. Solo aqui.

provider "azurerm" {
  features {}

  subscription_id = var.subscription_id
}

# El cluster se CONSUME, no se crea. Es la diferencia entera entre esta raiz y
# la de al lado, y es lo que hace que el proveedor de Kubernetes se configure
# contra algo que ya existe en vez de contra una salida que el `plan` todavia no
# conoce.
data "azurerm_kubernetes_cluster" "this" {
  name                = var.aks_cluster_name
  resource_group_name = var.resource_group_name
}

# Los namespaces salen del estado de la raiz principal y no de una lista escrita
# a mano. Copiarlos seria mantener la misma verdad en dos sitios, que es
# exactamente como se colo D-054: `additional_consumers` creaba una identidad
# que `outputs.tf` no mencionaba, y la mitad que faltaba no se noto en dias.
# Aqui, anadir un consumidor alla aparece solo.
data "terraform_remote_state" "infra" {
  backend = "local"

  config = {
    path = var.infra_state_path
  }
}

locals {
  # `kube_admin_config` es la credencial de administrador LOCAL del cluster, y
  # solo existe mientras `aks_local_account_disabled` sea `false`. Se usa porque
  # es lo que funciona hoy: el operador no tiene ningun rol RBAC de AKS -ser
  # Owner de la suscripcion es plano de control, no plano de datos- y sin rol la
  # credencial de usuario no autoriza ni un `kubectl get namespaces`.
  #
  # Esto ata esta raiz a P-013: el dia que las cuentas locales se desactiven,
  # esto deja de funcionar y hay que pasar a la credencial de usuario con el
  # plugin `kubelogin`, mas un rol RBAC para quien aplica. Esta escrito como
  # pendiente -P-024- y no como sorpresa.
  kube = data.azurerm_kubernetes_cluster.this.kube_admin_config[0]
}

provider "kubernetes" {
  host                   = local.kube.host
  client_certificate     = base64decode(local.kube.client_certificate)
  client_key             = base64decode(local.kube.client_key)
  cluster_ca_certificate = base64decode(local.kube.cluster_ca_certificate)
}

provider "helm" {
  kubernetes = {
    host                   = local.kube.host
    client_certificate     = base64decode(local.kube.client_certificate)
    client_key             = base64decode(local.kube.client_key)
    cluster_ca_certificate = base64decode(local.kube.cluster_ca_certificate)
  }
}
