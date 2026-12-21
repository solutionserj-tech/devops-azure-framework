# Las salidas estan puestas para una sola cosa: rellenar P-001 y P-002 sin copiar
# nada a mano. `terraform output -raw <nombre>` da el valor suelto.
#
# Ninguna es un secreto. Son identificadores, y el acceso lo concede la federacion
# OIDC, no conocerlos. Aun asi el framework los guarda como secrets de GitHub para
# no publicar la topologia del tenant en cada log.

output "acr_name" {
  description = "vars.ACR_NAME del repositorio consumidor."
  value       = azurerm_container_registry.this.name
}

output "acr_login_server" {
  description = "Host del registro, p.ej. <acr>.azurecr.io. El framework lo deriva de acr_name, pero se expone para verificar."
  value       = azurerm_container_registry.this.login_server
}

output "aks_cluster" {
  description = "vars.AKS_CLUSTER."
  value       = azurerm_kubernetes_cluster.this.name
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

output "azure_client_id" {
  description = "secrets.AZURE_CLIENT_ID."
  value       = azuread_application.github.client_id
}

output "azure_tenant_id" {
  description = "secrets.AZURE_TENANT_ID."
  value       = var.tenant_id
}

output "azure_subscription_id" {
  description = "secrets.AZURE_SUBSCRIPTION_ID."
  value       = var.subscription_id
}

output "kubernetes_version" {
  description = <<-EOT
    Version del servidor. El pin de `kubectl` en reusable-aks-deploy.yml debe quedar
    a una minor como mucho de esta: la mas reciente no es necesariamente la correcta.
  EOT
  value       = azurerm_kubernetes_cluster.this.kubernetes_version
}

output "gh_cli_commands" {
  description = "Los comandos de `gh` que dejan el repositorio consumidor configurado. Revisalos antes de ejecutarlos."
  value       = <<-EOT
    gh variable set ACR_NAME           --repo ${var.github_org}/${var.github_repository} --body '${azurerm_container_registry.this.name}'
    gh variable set AKS_CLUSTER        --repo ${var.github_org}/${var.github_repository} --body '${azurerm_kubernetes_cluster.this.name}'
    gh variable set AKS_RESOURCE_GROUP --repo ${var.github_org}/${var.github_repository} --body '${azurerm_resource_group.this.name}'
    gh variable set AKS_NAMESPACE      --repo ${var.github_org}/${var.github_repository} --body '${var.aks_namespace}'
    gh variable set DEPLOY_ENVIRONMENT --repo ${var.github_org}/${var.github_repository} --body '${var.deploy_environment}'
    gh secret   set AZURE_CLIENT_ID       --repo ${var.github_org}/${var.github_repository} --body '${azuread_application.github.client_id}'
    gh secret   set AZURE_TENANT_ID       --repo ${var.github_org}/${var.github_repository} --body '${var.tenant_id}'
    gh secret   set AZURE_SUBSCRIPTION_ID --repo ${var.github_org}/${var.github_repository} --body '${var.subscription_id}'
  EOT
}
