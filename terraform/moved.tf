# Mover un recurso dentro de un modulo le cambia la direccion en el estado, y
# Terraform lo interpreta como «destruye el de antes y crea uno nuevo». Para un
# ACR y un cluster de AKS eso no es una molestia, es una perdida.
#
# Estos bloques le dicen que es el mismo recurso en otro sitio, asi que quien ya
# hubiera aplicado la version plana -la de antes de D-039- puede actualizar con
# un `plan` que no propone ningun cambio.
#
# El grupo de recursos no aparece porque no se ha movido: sigue en la raiz.
#
# Se pueden retirar cuando se tenga la certeza de que nadie queda en un estado
# anterior a D-039. Mientras haya dudas, cuestan nueve bloques y evitan un
# destroy de produccion.

moved {
  from = azurerm_container_registry.this
  to   = module.container_registry.azurerm_container_registry.this
}

moved {
  from = azurerm_kubernetes_cluster.this
  to   = module.kubernetes_cluster.azurerm_kubernetes_cluster.this
}

moved {
  from = azuread_application.github
  to   = module.github_oidc_identity.azuread_application.this
}

moved {
  from = azuread_service_principal.github
  to   = module.github_oidc_identity.azuread_service_principal.this
}

# Lleva `for_each`: mover el recurso entero conserva las claves `main` y
# `environment`, que no han cambiado.
moved {
  from = azuread_application_federated_identity_credential.github
  to   = module.github_oidc_identity.azuread_application_federated_identity_credential.this
}

# Las cuatro asignaciones de rol eran bloques sueltos y ahora son instancias de
# un `for_each`, asi que el destino lleva la clave entre corchetes.
moved {
  from = azurerm_role_assignment.github_acr_push
  to   = module.access_control.azurerm_role_assignment.this["pipeline_acr_push"]
}

moved {
  from = azurerm_role_assignment.github_aks_user
  to   = module.access_control.azurerm_role_assignment.this["pipeline_aks_user"]
}

moved {
  from = azurerm_role_assignment.github_aks_namespace_writer
  to   = module.access_control.azurerm_role_assignment.this["pipeline_aks_namespace_writer"]
}

moved {
  from = azurerm_role_assignment.kubelet_acr_pull
  to   = module.access_control.azurerm_role_assignment.this["kubelet_acr_pull"]
}
