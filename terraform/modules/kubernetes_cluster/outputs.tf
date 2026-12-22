output "id" {
  description = "Id del recurso. Lo consume access_control como scope de las asignaciones de rol."
  value       = azurerm_kubernetes_cluster.this.id
}

output "name" {
  description = "Nombre del cluster, tal y como se declaro."
  value       = azurerm_kubernetes_cluster.this.name
}

output "kubernetes_version" {
  description = "Version que el plano de control esta ejecutando de verdad, que no tiene por que ser la pedida."
  value       = azurerm_kubernetes_cluster.this.kubernetes_version
}

output "kubelet_identity_principal_id" {
  description = <<-EOT
    Identidad con la que los nodos descargan imagenes. Es la que necesita AcrPull;
    sin ella el cluster solo puede descargar con un imagePullSecret, que es
    exactamente la credencial de larga duracion que se intenta evitar.
  EOT
  value       = azurerm_kubernetes_cluster.this.kubelet_identity[0].object_id
}
