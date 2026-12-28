# Nada de lo que sale de aqui es un secreto. Son nombres de objetos del cluster,
# puestos para poder comprobar que lo que esta raiz cree que existe es lo que
# existe de verdad.

output "consumer_namespaces" {
  description = "Namespaces creados o adoptados, indexados por el repositorio consumidor al que pertenecen. Tiene que cuadrar con la salida del mismo nombre de la raiz principal: si no cuadra, una de las dos esta mirando un estado viejo."
  value       = { for namespace, repo in local.namespace_owners : repo => namespace }
}

output "kubernetes_api_fqdn" {
  description = "Nombre del plano de control contra el que se aplico. Sirve para confirmar que se apunto al cluster que se queria antes de crear nada dentro. Se usa `fqdn` y no el `host` del kubeconfig porque ese ultimo viene marcado como sensible y una salida que hay que descubrir con `-raw` no sirve para echarle un vistazo."
  value       = data.azurerm_kubernetes_cluster.this.fqdn
}

output "ngrok_operator_installed" {
  description = "Si el operador de ngrok esta gestionado por esta raiz. En `false` no hay ninguna exposicion publica montada desde aqui."
  value       = var.install_ngrok_operator
}

output "ngrok_operator_namespace" {
  description = "Namespace del operador de ngrok, o cadena vacia si no esta instalado."
  value       = var.install_ngrok_operator ? var.ngrok_operator_namespace : ""
}
