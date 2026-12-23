# Responsabilidad unica: quien puede hacer que. Ningun recurso de infraestructura
# se crea aqui; solo se conceden permisos sobre los que crean los otros modulos.
#
# Esta separado a proposito. Es la parte que hay que poder auditar de un vistazo,
# y repartida entre el modulo del registro y el del cluster habria que leer dos
# ficheros para saber si el pipeline puede borrar algo.

locals {
  # El modelo de minimo privilegio completo, en una tabla. Cada entrada dice el
  # por que de su rol; si alguna vez alguien necesita ampliar uno, el sitio donde
  # justificarlo es este.
  base_role_assignments = {
    # Publicar imagenes. AcrPush, no Contributor: el pipeline no necesita borrar
    # el registro ni cambiar su configuracion.
    pipeline_acr_push = {
      scope        = var.container_registry_id
      role         = "AcrPush"
      principal_id = var.pipeline_principal_id
    }

    # Obtener kubeconfig de usuario. NO es el rol de administrador del cluster:
    # ese rol trae las credenciales locales de admin, que es justo lo que se
    # intenta evitar.
    pipeline_aks_user = {
      scope        = var.kubernetes_cluster_id
      role         = "Azure Kubernetes Service Cluster User Role"
      principal_id = var.pipeline_principal_id
    }

    # Escribir, pero solo dentro de un namespace. El scope lleva el namespace
    # pegado al id del cluster; Azure no exige que el namespace exista todavia.
    pipeline_aks_namespace_writer = {
      scope        = "${var.kubernetes_cluster_id}/namespaces/${var.kubernetes_namespace}"
      role         = "Azure Kubernetes Service RBAC Writer"
      principal_id = var.pipeline_principal_id
    }

    # Equivale a `az aks update --attach-acr`: deja que los nodos descarguen la
    # imagen con su propia identidad, sin imagePullSecrets ni contrasenas dentro
    # del cluster. No lo usa el pipeline, lo usa el kubelet.
    kubelet_acr_pull = {
      scope        = var.container_registry_id
      role         = "AcrPull"
      principal_id = var.kubelet_principal_id
    }
  }

  # Mismos tres roles del pipeline, por cada consumidor adicional. Se generan en
  # vez de escribirse para que no haya dos tablas que mantener en paralelo: si
  # alguien cambia un rol arriba, hay que cambiarlo tambien aqui, y eso es
  # exactamente el fallo que una tabla generada evita.
  #
  # AcrPull del kubelet no se repite: es del cluster, no del repositorio.
  additional_role_assignments = merge([
    for key, principal_id in var.additional_pipeline_principal_ids : {
      "${key}_acr_push" = {
        scope        = var.container_registry_id
        role         = "AcrPush"
        principal_id = principal_id
      }
      "${key}_aks_user" = {
        scope        = var.kubernetes_cluster_id
        role         = "Azure Kubernetes Service Cluster User Role"
        principal_id = principal_id
      }
      "${key}_aks_namespace_writer" = {
        scope        = "${var.kubernetes_cluster_id}/namespaces/${var.kubernetes_namespace}"
        role         = "Azure Kubernetes Service RBAC Writer"
        principal_id = principal_id
      }
    }
  ]...)

  # Las claves de la tabla base NO cambian, asi que las direcciones del estado de
  # las cuatro asignaciones que ya existen siguen siendo las mismas: este cambio
  # no mueve ni recrea nada de lo aplicado.
  role_assignments = merge(local.base_role_assignments, local.additional_role_assignments)
}

resource "azurerm_role_assignment" "this" {
  for_each = local.role_assignments

  scope                = each.value.scope
  role_definition_name = each.value.role
  principal_id         = each.value.principal_id

  # El service principal se acaba de crear en este mismo apply y la replicacion
  # de Entra ID tarda: sin esto, Azure responde que el principal no existe.
  skip_service_principal_aad_check = true
}
