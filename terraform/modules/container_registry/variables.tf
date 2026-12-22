variable "name" {
  description = "Nombre del registro, sin el sufijo .azurecr.io. Es global en todo Azure."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9]{5,50}$", var.name))
    error_message = "El nombre del ACR solo admite minusculas y digitos, entre 5 y 50 caracteres. Azure rechaza guiones aqui."
  }
}

variable "resource_group_name" {
  description = "Grupo de recursos que contiene el registro."
  type        = string
}

variable "location" {
  description = "Region de Azure donde se crea el registro."
  type        = string
}

variable "sku" {
  description = "SKU del registro. Basic basta para publicar y descargar por digest."
  type        = string
  default     = "Basic"

  validation {
    condition     = contains(["Basic", "Standard", "Premium"], var.sku)
    error_message = "SKU no valida. Azure solo acepta Basic, Standard o Premium."
  }
}

variable "tags" {
  description = "Etiquetas aplicadas al registro."
  type        = map(string)
  default     = {}
}
