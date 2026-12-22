# Infraestructura minima para que el pipeline del framework funcione de punta a
# punta: un ACR donde publicar, un AKS donde desplegar y una identidad federada
# que permita a GitHub Actions hablar con ambos sin guardar ningun secreto.
#
# Reproduce exactamente lo que docs/azure-setup.md explica a mano. Si los dos
# dejan de coincidir, el documento manda: es el que se ha ejecutado contra Azure.

locals {
  # Los dos contextos que se autentican. No es redundancia: `reusable-acr-publish.yml`
  # corre sin environment y emite el token con el subject de la rama, mientras que
  # `reusable-aks-deploy.yml` corre con `environment:` y emite OTRO subject. Registrar
  # solo uno deja media tuberia sin poder autenticarse, con AADSTS700213.
  federated_subjects = {
    main = {
      name    = "${var.github_repository}-main"
      subject = "repo:${var.github_org}/${var.github_repository}:ref:refs/heads/main"
    }
    environment = {
      name    = "${var.github_repository}-env-${var.deploy_environment}"
      subject = "repo:${var.github_org}/${var.github_repository}:environment:${var.deploy_environment}"
    }
  }
}

resource "azurerm_resource_group" "this" {
  name     = var.resource_group_name
  location = var.location
  tags     = var.tags
}

# ---------------------------------------------------------------------------
# Registro de contenedores
# ---------------------------------------------------------------------------

resource "azurerm_container_registry" "this" {
  name                = var.acr_name
  resource_group_name = azurerm_resource_group.this.name
  location            = azurerm_resource_group.this.location
  sku                 = var.acr_sku
  tags                = var.tags

  # El punto entero del reto es no tener credenciales de larga duracion. El usuario
  # administrador del ACR es exactamente eso: un usuario y una contrasena eternos.
  # Se publica con OIDC y se descarga con la identidad del kubelet.
  admin_enabled = false
}

# ---------------------------------------------------------------------------
# Cluster de Kubernetes
# ---------------------------------------------------------------------------

resource "azurerm_kubernetes_cluster" "this" {
  name                = var.aks_cluster_name
  resource_group_name = azurerm_resource_group.this.name
  location            = azurerm_resource_group.this.location
  dns_prefix          = var.aks_cluster_name
  kubernetes_version  = var.aks_kubernetes_version != "" ? var.aks_kubernetes_version : null
  tags                = var.tags

  local_account_disabled = var.aks_local_account_disabled

  default_node_pool {
    name       = "system"
    node_count = var.aks_node_count
    vm_size    = var.aks_vm_size
  }

  # Obligatorio desde azurerm 5.x. `Manual` mantiene el pool fijo de arriba. El otro
  # modo delega la eleccion de nodos en el aprovisionamiento automatico de AKS, que
  # para dos nodos de tamano conocido solo anade una pieza en movimiento.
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

# Equivale a `az aks update --attach-acr`: deja que los nodos descarguen la imagen
# con su propia identidad, sin imagePullSecrets ni contrasenas en el cluster.
resource "azurerm_role_assignment" "kubelet_acr_pull" {
  scope                            = azurerm_container_registry.this.id
  role_definition_name             = "AcrPull"
  principal_id                     = azurerm_kubernetes_cluster.this.kubelet_identity[0].object_id
  skip_service_principal_aad_check = true
}

# ---------------------------------------------------------------------------
# Identidad federada de GitHub Actions
# ---------------------------------------------------------------------------

resource "azuread_application" "github" {
  display_name = "gh-${var.github_repository}-oidc"
}

resource "azuread_service_principal" "github" {
  client_id = azuread_application.github.client_id
}

resource "azuread_application_federated_identity_credential" "github" {
  for_each = local.federated_subjects

  application_id = azuread_application.github.id
  display_name   = each.value.name
  description    = "GitHub Actions - ${each.key}"
  audiences      = ["api://AzureADTokenExchange"]
  issuer         = "https://token.actions.githubusercontent.com"
  subject        = each.value.subject
}

# ---------------------------------------------------------------------------
# Permisos minimos del pipeline
# ---------------------------------------------------------------------------

# Publicar imagenes. AcrPush, no Contributor: no necesita borrar el registro.
resource "azurerm_role_assignment" "github_acr_push" {
  scope                            = azurerm_container_registry.this.id
  role_definition_name             = "AcrPush"
  principal_id                     = azuread_service_principal.github.object_id
  skip_service_principal_aad_check = true
}

# Obtener kubeconfig de usuario. NO es el rol de administrador: ese rol trae las
# credenciales de admin del cluster, que es lo que se intenta evitar.
resource "azurerm_role_assignment" "github_aks_user" {
  scope                            = azurerm_kubernetes_cluster.this.id
  role_definition_name             = "Azure Kubernetes Service Cluster User Role"
  principal_id                     = azuread_service_principal.github.object_id
  skip_service_principal_aad_check = true
}

# Escribir, pero solo dentro de un namespace. El scope lleva el namespace pegado al
# id del cluster; Azure no exige que el namespace exista todavia.
resource "azurerm_role_assignment" "github_aks_namespace_writer" {
  scope                            = "${azurerm_kubernetes_cluster.this.id}/namespaces/${var.aks_namespace}"
  role_definition_name             = "Azure Kubernetes Service RBAC Writer"
  principal_id                     = azuread_service_principal.github.object_id
  skip_service_principal_aad_check = true
}
