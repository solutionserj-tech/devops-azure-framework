# Responsabilidad unica: quien puede hacer que. Ningun recurso de infraestructura
# se crea aqui; solo se conceden permisos sobre los que crean los otros modulos.
#
# Esta separado a proposito. Es la parte que hay que poder auditar de un vistazo,
# y repartida entre el modulo del registro y el del cluster habria que leer dos
# ficheros para saber si el pipeline puede borrar algo.

locals {
  # El modelo de minimo privilegio completo, en una tabla: los tres roles que
  # necesita un pipeline, uno por consumidor. Cada entrada dice el por que de su
  # rol; si alguna vez alguien necesita ampliar uno, el sitio donde justificarlo
  # es este.
  #
  # Se generan en vez de escribirse para que no haya una tabla por consumidor que
  # mantener en paralelo: con dos tablas, cambiar un rol en una y olvidar la otra
  # es cuestion de tiempo. Antes habia justo eso -una tabla fija para el pipeline
  # «principal» y otra generada para los demas-, y D-055 las fundio.
  pipeline_role_assignments = merge([
    for key, pipeline in var.pipelines : {
      # Publicar imagenes. AcrPush, no Contributor: el pipeline no necesita
      # borrar el registro ni cambiar su configuracion.
      "${key}_acr_push" = {
        scope        = var.container_registry_id
        role         = "AcrPush"
        principal_id = pipeline.principal_id
      }

      # Obtener kubeconfig de usuario. NO es el rol de administrador del cluster:
      # ese rol trae las credenciales locales de admin, que es justo lo que se
      # intenta evitar.
      "${key}_aks_user" = {
        scope        = var.kubernetes_cluster_id
        role         = "Azure Kubernetes Service Cluster User Role"
        principal_id = pipeline.principal_id
      }

      # Escribir, pero solo dentro de SU namespace. El scope lleva el namespace
      # pegado al id del cluster; Azure no exige que el namespace exista todavia,
      # asi que esta asignacion se puede crear antes que el namespace -y de hecho
      # es lo que pasa: el namespace lo crea el operador a mano, porque crearlo
      # es permiso de ambito de cluster y este rol no lo tiene-.
      #
      # Que el namespace sea de cada consumidor y no uno compartido es lo que
      # hace que este rol signifique algo: con uno solo, los dos pipelines podian
      # borrar los Deployments del otro (D-056).
      "${key}_aks_namespace_writer" = {
        scope        = "${var.kubernetes_cluster_id}/namespaces/${pipeline.namespace}"
        role         = "Azure Kubernetes Service RBAC Writer"
        principal_id = pipeline.principal_id
      }
    }
  ]...)

  # El unico permiso que no es de ningun repositorio, y por eso no se reparte por
  # consumidor. Equivale a `az aks update --attach-acr`: deja que los nodos
  # descarguen la imagen con su propia identidad, sin imagePullSecrets ni
  # contrasenas dentro del cluster. No lo usa el pipeline, lo usa el kubelet.
  #
  # Repetirlo por consumidor seria el mismo principal sobre el mismo scope, y
  # Azure responde RoleAssignmentExists.
  kubelet_role_assignments = {
    kubelet_acr_pull = {
      scope        = var.container_registry_id
      role         = "AcrPull"
      principal_id = var.kubelet_principal_id
    }
  }

  role_assignments = merge(local.pipeline_role_assignments, local.kubelet_role_assignments)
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
