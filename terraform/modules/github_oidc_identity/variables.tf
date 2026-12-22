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
