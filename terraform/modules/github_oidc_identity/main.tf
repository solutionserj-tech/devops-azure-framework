# Responsabilidad unica: la identidad con la que GitHub Actions se autentica en
# Azure, sin ningun secreto guardado en el repositorio. Lo que esa identidad
# puede hacer se decide en el modulo access_control.

locals {
  repository = "${var.github_org}/${var.github_repository}"

  # Los dos contextos que se autentican. No es redundancia: `reusable-acr-publish.yml`
  # corre sin environment y emite el token con el subject de la rama, mientras que
  # `reusable-aks-deploy.yml` corre con `environment:` y emite OTRO subject. Registrar
  # solo uno deja media tuberia sin poder autenticarse, con AADSTS700213.
  federated_credentials = {
    main = {
      display_name = "${var.github_repository}-main"
      subject      = "repo:${local.repository}:ref:refs/heads/main"
    }
    environment = {
      display_name = "${var.github_repository}-env-${var.deploy_environment}"
      subject      = "repo:${local.repository}:environment:${var.deploy_environment}"
    }
  }
}

resource "azuread_application" "this" {
  display_name = "gh-${var.github_repository}-oidc"
}

resource "azuread_service_principal" "this" {
  client_id = azuread_application.this.client_id
}

resource "azuread_application_federated_identity_credential" "this" {
  for_each = local.federated_credentials

  application_id = azuread_application.this.id
  display_name   = each.value.display_name
  description    = "GitHub Actions - ${each.key}"
  audiences      = ["api://AzureADTokenExchange"]
  issuer         = "https://token.actions.githubusercontent.com"
  subject        = each.value.subject
}
