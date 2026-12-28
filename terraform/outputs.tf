# Las salidas estan puestas para una sola cosa: rellenar P-001 y P-002 sin copiar
# nada a mano. `terraform output -raw <nombre>` da el valor suelto.
#
# Ninguna es un secreto. Son identificadores, y el acceso lo concede la federacion
# OIDC, no conocerlos. Aun asi el framework los guarda como secrets de GitHub para
# no publicar la topologia del tenant en cada log.

# ---------------------------------------------------------------------------
# Variables de los repositorios consumidores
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

output "consumer_namespaces" {
  description = "vars.AKS_NAMESPACE de cada repositorio consumidor, indexado por repositorio. Crea cada namespace en el cluster antes del primer despliegue: no lo crea ni Terraform ni el pipeline (D-056)."
  value       = { for repo, consumer in local.consumers : repo => consumer.namespace }
}

output "consumer_deploy_environments" {
  description = "vars.DEPLOY_ENVIRONMENT de cada repositorio consumidor, indexado por repositorio. Crea en GitHub un Environment con ese nombre exacto: de el sale el subject de la segunda credencial federada (R-020)."
  value       = { for repo, consumer in local.consumers : repo => consumer.deploy_environment }
}

# ---------------------------------------------------------------------------
# Secrets de los repositorios consumidores
# ---------------------------------------------------------------------------

output "consumer_client_ids" {
  description = "secrets.AZURE_CLIENT_ID de cada repositorio consumidor, indexado por repositorio. Cada uno tiene su propia identidad (D-045): escribirle el id de otra hace que su despliegue falle al autenticarse."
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

output "consumer_federated_subjects" {
  description = "Los `subject` registrados en Entra ID para cada repositorio consumidor. Comparalos con el `sub` del token de GitHub cuando la autenticacion falle con AADSTS700213: los de un consumidor no diagnostican a otro."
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
