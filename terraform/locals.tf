locals {
  # Marca de gestion aplicada a todo lo que se crea aqui, para que quien lo
  # encuentre en el portal sepa que editarlo a mano no sobrevive al proximo
  # `apply`. Las etiquetas del usuario van despues y pueden sobrescribirla.
  common_tags = merge({ managed_by = "terraform" }, var.tags)
}

locals {
  # Vista unica de los consumidores: el principal y los de `additional_consumers`
  # en el mismo mapa. Existe solo para las salidas y no crea, mueve ni renombra
  # nada: `main.tf` sigue instanciando el modulo del principal por separado, y
  # unificar tambien eso es P-022.
  #
  # Se indexa por repositorio y no por la clave del mapa porque el repositorio es
  # lo que se escribe en el comando de `gh`, y porque el principal no tiene clave.
  # La clave sigue mandando donde mandaba: en los nombres de los recursos, en las
  # direcciones del estado (D-045) y en `granted_roles`.
  consumers = merge(
    {
      (var.github_repository) = {
        deploy_environment = var.deploy_environment
        client_id          = module.github_oidc_identity.client_id
        federated_subjects = module.github_oidc_identity.federated_subjects
      }
    },
    {
      for key, consumer in var.additional_consumers : consumer.github_repository => {
        deploy_environment = consumer.deploy_environment
        client_id          = module.additional_consumer_identity[key].client_id
        federated_subjects = module.additional_consumer_identity[key].federated_subjects
      }
    }
  )

  # Los comandos que configuran cada repositorio. Se generan por consumidor y no
  # para uno solo porque la version anterior solo emitia los del principal: la
  # identidad del segundo consumidor se creaba en Azure y sus tres roles se
  # asignaban, pero su `client_id` no salia por ningun lado, asi que su CD moria
  # en `azure/login` con «Not all values are present» (D-054).
  #
  # El valor de cada clave va entero, con su cabecera, para poder configurar un
  # repositorio suelto sin recortar a mano el bloque de todos.
  gh_cli_commands = {
    for repo, consumer in local.consumers : repo => join("\n", [
      "# ${repo}",
      "gh variable set ACR_NAME           --repo ${var.github_org}/${repo} --body '${module.container_registry.name}'",
      "gh variable set AKS_CLUSTER        --repo ${var.github_org}/${repo} --body '${module.kubernetes_cluster.name}'",
      "gh variable set AKS_RESOURCE_GROUP --repo ${var.github_org}/${repo} --body '${azurerm_resource_group.this.name}'",
      "gh variable set AKS_NAMESPACE      --repo ${var.github_org}/${repo} --body '${var.aks_namespace}'",
      "gh variable set DEPLOY_ENVIRONMENT --repo ${var.github_org}/${repo} --body '${consumer.deploy_environment}'",
      "gh secret   set AZURE_CLIENT_ID       --repo ${var.github_org}/${repo} --body '${consumer.client_id}'",
      "gh secret   set AZURE_TENANT_ID       --repo ${var.github_org}/${repo} --body '${var.tenant_id}'",
      "gh secret   set AZURE_SUBSCRIPTION_ID --repo ${var.github_org}/${repo} --body '${var.subscription_id}'",
    ])
  }
}
