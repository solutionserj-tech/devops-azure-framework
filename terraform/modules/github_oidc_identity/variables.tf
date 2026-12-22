# Los tres valores de abajo no son decorativos: de ellos se construye el `subject`
# de las credenciales federadas, y el `subject` tiene que coincidir caracter a
# caracter con el que GitHub pone en el token. Un fallo aqui no se ve hasta que
# el workflow falla con AADSTS700213.

variable "github_org" {
  description = "Organizacion o usuario de GitHub dueno del repositorio consumidor."
  type        = string

  validation {
    condition     = can(regex("^[A-Za-z0-9][A-Za-z0-9-]*$", var.github_org))
    error_message = "Solo el nombre de la organizacion: sin barras, sin URL y sin el nombre del repositorio."
  }
}

variable "github_repository" {
  description = "Repositorio consumidor, solo el nombre, sin la organizacion delante."
  type        = string

  validation {
    condition     = can(regex("^[A-Za-z0-9._-]+$", var.github_repository))
    error_message = "Solo el nombre del repositorio: sin barras y sin la organizacion delante."
  }
}

variable "deploy_environment" {
  description = <<-EOT
    Environment protegido de GitHub. Tiene que coincidir EXACTAMENTE con el nombre
    del environment en GitHub, mayusculas incluidas: de el sale el `subject` de la
    segunda credencial federada.
  EOT
  type        = string
  default     = "production"
}

variable "subject_prefix" {
  description = <<-EOT
    Prefijo del `subject`, desde `repo:` hasta justo antes de `:ref:` o de
    `:environment:`. Vacio construye el clasico `repo:<org>/<repo>`.

    Hace falta cuando el repositorio consumidor usa "subjects inmutables", que
    llevan dentro los IDs numericos de la organizacion y del repositorio
    -`repo:<org>@<id>/<repo>@<id>`-. Es el comportamiento por defecto en los
    repositorios creados desde el 15 de julio de 2026, y los IDs no se pueden
    quitar. Dejar el clasico en ese caso falla con AADSTS700213.

    El valor exacto lo da GitHub; no se compone a mano:
      gh api repos/<org>/<repo>/actions/oidc/customization/sub --jq .sub_claim_prefix
  EOT
  type        = string
  default     = ""

  validation {
    condition = var.subject_prefix == "" || (
      startswith(var.subject_prefix, "repo:") &&
      !strcontains(var.subject_prefix, ":ref:") &&
      !strcontains(var.subject_prefix, ":environment:")
    )
    error_message = "Es solo el prefijo, no el subject entero: empieza por `repo:` y termina antes de `:ref:` o `:environment:`."
  }
}
