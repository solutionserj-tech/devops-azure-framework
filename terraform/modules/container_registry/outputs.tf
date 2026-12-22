output "id" {
  description = "Id del recurso. Lo consume access_control como scope de las asignaciones de rol."
  value       = azurerm_container_registry.this.id
}

output "name" {
  description = "Nombre del registro, tal y como se declaro."
  value       = azurerm_container_registry.this.name
}

output "login_server" {
  description = "Host del registro, p.ej. <acr>.azurecr.io."
  value       = azurerm_container_registry.this.login_server
}
