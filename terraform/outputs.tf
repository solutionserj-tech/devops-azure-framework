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
  description = "secrets.AZURE_CLIENT_ID del consumidor PRINCIPAL. Para los demas, `consumer_client_ids`: cada repositorio tiene su propia identidad (D-045) y escribirle el id de otra hace que su despliegue falle al autenticarse."
  value       = module.github_oidc_identity.client_id
}

output "consumer_client_ids" {
  description = "secrets.AZURE_CLIENT_ID de cada repositorio consumidor, el principal incluido, indexado por repositorio."
  value       = { for repo, consumer in local.consumers : repo => consumer.client_id }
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
  description = "Los `subject` registrados en Entra ID para el consumidor PRINCIPAL. Comparalos con el `sub` del token de GitHub cuando la autenticacion falle con AADSTS700213."
  value       = module.github_oidc_identity.federated_subjects
}

output "consumer_federated_subjects" {
  description = "Lo mismo para cada repositorio consumidor, el principal incluido. Un AADSTS700213 en el segundo consumidor no se diagnostica con los subjects del primero."
  value       = { for repo, consumer in local.consumers : repo => consumer.federated_subjects }
}

output "granted_roles" {
  description = "Que rol tiene cada identidad y sobre que ambito. Permite revisar el minimo privilegio sin abrir el portal."
  value       = module.access_control.granted_roles
}

output "gh_cli_commands" {
  description = "Los comandos de `gh` que dejan configurado cada repositorio consumidor. Revisalos antes de ejecutarlos: escriben variables y secretos."
  value       = join("\n\n", [for repo in sort(keys(local.gh_cli_commands)) : local.gh_cli_commands[repo]])
}

output "gh_cli_commands_by_consumer" {
  description = "Los mismos comandos separados por repositorio, para configurar uno solo: `terraform output -json gh_cli_commands_by_consumer`."
  value       = local.gh_cli_commands
}
