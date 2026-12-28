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
#
# Los tres `to` que apuntan a `module.github_oidc_identity` nombran un modulo que
# ya no existe en la configuracion, y eso es correcto: Terraform encadena los
# movimientos, asi que un estado plano llega a su direccion de hoy en dos saltos,
# pasando por el bloque de D-055 que esta mas abajo. El `plan` lo confirma
# imprimiendo la direccion final, no la intermedia.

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

# ---------------------------------------------------------------------------
# D-055: un solo mapa de consumidores
# ---------------------------------------------------------------------------
#
# El consumidor que tenia variables sueltas y un modulo en singular pasa a ser
# una entrada mas del mapa. En Azure no cambia nada -los nombres de la
# aplicacion y de las credenciales salen de `github_repository`, no de la clave-,
# pero en el estado cambia la direccion, y sin estos bloques Terraform
# destruiria la aplicacion de Entra ID y sus dos credenciales federadas para
# crear otras identicas con OTRO `client_id`. Ese `client_id` esta escrito como
# secreto en el repositorio consumidor, asi que la recreacion no se notaria
# hasta el siguiente despliegue, que fallaria con AADSTS700213.
#
# Las claves de abajo no son genericas: son las que este despliegue usa en su
# `terraform.tfvars`. Un `moved` exige direcciones literales, asi que no se
# pueden generar a partir del mapa; quien use otras claves tiene que cambiar
# estos bloques y anadir uno por consumidor.

moved {
  from = module.github_oidc_identity
  to   = module.consumer_identity["node"]
}

# Este ya estaba en un `for_each`, asi que conserva su clave y solo cambia el
# nombre del modulo. Con su identidad todavia sin aplicar, hoy es un no-op; deja
# de serlo en cuanto exista.
moved {
  from = module.additional_consumer_identity["py"]
  to   = module.consumer_identity["py"]
}

# Las tres asignaciones del pipeline se llamaban `pipeline_*` porque habia un
# pipeline distinguido. Ahora llevan la clave de su consumidor, como las de
# cualquier otro. El rol del kubelet no se mueve: no es de ningun repositorio y
# su clave no ha cambiado.
moved {
  from = module.access_control.azurerm_role_assignment.this["pipeline_acr_push"]
  to   = module.access_control.azurerm_role_assignment.this["node_acr_push"]
}

moved {
  from = module.access_control.azurerm_role_assignment.this["pipeline_aks_user"]
  to   = module.access_control.azurerm_role_assignment.this["node_aks_user"]
}

moved {
  from = module.access_control.azurerm_role_assignment.this["pipeline_aks_namespace_writer"]
  to   = module.access_control.azurerm_role_assignment.this["node_aks_namespace_writer"]
}
