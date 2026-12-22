# Las salidas estan puestas para una sola cosa: rellenar P-001 y P-002 sin copiar
# nada a mano. `terraform output -raw <nombre>` da el valor suelto.
#
# Ninguna es un secreto. Son identificadores, y el acceso lo concede la federacion
# OIDC, no conocerlos. Aun asi el framework los guarda como secrets de GitHub para
# no publicar la topologia del tenant en cada log.

# ---------------------------------------------------------------------------
# Variables del repositorio consumidor
# ---------------------------------------------------------------------------

output "acr_name" {
  description = "vars.ACR_NAME del repositorio consumidor."
  value       = module.container_registry.name
}

output "acr_login_server" {
  description = "Host del registro, p.ej. <acr>.azurecr.io. El framework lo deriva de acr_name, pero se expone para verificar."
  value       = module.container_registry.login_server
}

output "aks_cluster" {
  description = "vars.AKS_CLUSTER."
  value       = module.kubernetes_cluster.name
}

output "aks_resource_group" {
  description = "vars.AKS_RESOURCE_GROUP."
  value       = azurerm_resource_group.this.name
}

output "aks_namespace" {
  description = "vars.AKS_NAMESPACE."
  value       = var.aks_namespace
}

output "deploy_environment" {
  description = "vars.DEPLOY_ENVIRONMENT. Crea el Environment con este nombre exacto en GitHub."
  value       = var.deploy_environment
}

# ---------------------------------------------------------------------------
# Secrets del repositorio consumidor
# ---------------------------------------------------------------------------

output "azure_client_id" {
  description = "secrets.AZURE_CLIENT_ID."
  value       = module.github_oidc_identity.client_id
}

output "azure_tenant_id" {
  description = "secrets.AZURE_TENANT_ID."
  value       = var.tenant_id
}

output "azure_subscription_id" {
  description = "secrets.AZURE_SUBSCRIPTION_ID."
  value       = var.subscription_id
}

# ---------------------------------------------------------------------------
# Para verificar y para depurar
# ---------------------------------------------------------------------------

output "kubernetes_version" {
  description = <<-EOT
    Version del servidor. El pin de `kubectl` en reusable-aks-deploy.yml debe quedar
    a una version menor como mucho de esta: la mas reciente no es necesariamente la
    correcta.
  EOT
  value       = module.kubernetes_cluster.kubernetes_version
}

output "federated_subjects" {
  description = "Los `subject` registrados en Entra ID. Comparalos con el `sub` del token de GitHub cuando la autenticacion falle con AADSTS700213."
  value       = module.github_oidc_identity.federated_subjects
}

output "granted_roles" {
  description = "Que rol tiene cada identidad y sobre que ambito. Permite revisar el minimo privilegio sin abrir el portal."
  value       = module.access_control.granted_roles
}

output "gh_cli_commands" {
  description = "Los comandos de `gh` que dejan el repositorio consumidor configurado. Revisalos antes de ejecutarlos."
  value       = <<-EOT
    gh variable set ACR_NAME           --repo ${var.github_org}/${var.github_repository} --body '${module.container_registry.name}'
    gh variable set AKS_CLUSTER        --repo ${var.github_org}/${var.github_repository} --body '${module.kubernetes_cluster.name}'
    gh variable set AKS_RESOURCE_GROUP --repo ${var.github_org}/${var.github_repository} --body '${azurerm_resource_group.this.name}'
    gh variable set AKS_NAMESPACE      --repo ${var.github_org}/${var.github_repository} --body '${var.aks_namespace}'
    gh variable set DEPLOY_ENVIRONMENT --repo ${var.github_org}/${var.github_repository} --body '${var.deploy_environment}'
    gh secret   set AZURE_CLIENT_ID       --repo ${var.github_org}/${var.github_repository} --body '${module.github_oidc_identity.client_id}'
    gh secret   set AZURE_TENANT_ID       --repo ${var.github_org}/${var.github_repository} --body '${var.tenant_id}'
    gh secret   set AZURE_SUBSCRIPTION_ID --repo ${var.github_org}/${var.github_repository} --body '${var.subscription_id}'
  EOT
}
