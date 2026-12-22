output "client_id" {
  description = "Id de cliente de la aplicacion. Es el valor de secrets.AZURE_CLIENT_ID en el repositorio consumidor."
  value       = azuread_application.this.client_id
}

output "principal_id" {
  description = "Id de objeto del service principal. Lo consume access_control para asignarle los roles."
  value       = azuread_service_principal.this.object_id
}

output "federated_subjects" {
  description = <<-EOT
    Los `subject` registrados, para poder compararlos con el `sub` del token que
    emite GitHub cuando la autenticacion falla. Es el dato que resuelve un
    AADSTS700213 en un minuto en vez de en una tarde.
  EOT
  value       = { for key, credential in local.federated_credentials : key => credential.subject }
}
