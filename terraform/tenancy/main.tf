locals {
  # El mapa de la raiz principal viene indexado por REPOSITORIO. Aqui se le da la
  # vuelta, porque lo que identifica a un namespace es su nombre: es la direccion
  # del objeto en el cluster y es lo que hay que escribir en un `terraform import`.
  #
  # Si dos consumidores compartieran namespace, esta expresion falla con «Two
  # different items produced the key», y eso es deliberado: la raiz principal ya
  # valida que los namespaces son distintos, y que aqui vuelva a romperse evita
  # que un cambio alli se traduzca en un namespace desaparecido en silencio.
  namespace_owners = {
    for repo, namespace in data.terraform_remote_state.infra.outputs.consumer_namespaces :
    namespace => repo
  }
}

# ---------------------------------------------------------------------------
# Namespaces de los consumidores
# ---------------------------------------------------------------------------
# Esto es lo que D-056 dejo pendiente de automatizar: los namespaces existen
# porque alguien los creo a mano, y el pipeline no puede crearlos -su rol de
# AKS esta acotado a UN namespace, asi que no puede crear el suyo propio-. Ese
# es justo el motivo por el que vive en Terraform y no en el CD.
resource "kubernetes_namespace" "consumer" {
  for_each = local.namespace_owners

  metadata {
    name = each.key

    labels = merge(
      {
        # Kubernetes pone esta etiqueta en todo namespace por su cuenta. Va
        # escrita aqui con su mismo valor para que el proveedor no la vea como
        # una diferencia y pida quitarla en cada plan.
        "kubernetes.io/metadata.name" = each.key

        "app.kubernetes.io/managed-by" = "terraform"
        "framework.devops/consumer"    = each.value
      },
      var.labels,
    )

    annotations = {
      "framework.devops/managed-by" = "terraform/tenancy"
    }
  }
}

# Adopcion de los namespaces que ya estaban. Con la variable vacia -lo normal-
# este bloque no genera nada.
import {
  for_each = var.adopt_existing_namespaces

  to = kubernetes_namespace.consumer[each.value]
  id = each.value
}

# ---------------------------------------------------------------------------
# Operador de ngrok
# ---------------------------------------------------------------------------
# Por que un operador y no un `ngrok http` en un portatil: lo que se expone es
# un Service del cluster, y el tunel tiene que sobrevivir a que se cierre la
# sesion de quien lo levanto. El operador traduce Ingress estandar, que es
# exactamente lo que el framework ya renderiza desde D-057: el consumidor
# declara QUE expone y esta raiz decide CON QUE.

resource "kubernetes_namespace" "ngrok_operator" {
  count = var.install_ngrok_operator ? 1 : 0

  metadata {
    name = var.ngrok_operator_namespace

    labels = {
      "kubernetes.io/metadata.name"  = var.ngrok_operator_namespace
      "app.kubernetes.io/managed-by" = "terraform"
    }
  }
}

# El chart espera encontrar el token en un Secret que ya exista, y el Secret se
# crea aqui en vez de dejarselo al chart por una razon concreta: pasarlo con
# `--set` lo deja escrito en los valores de la release de Helm, que se guardan en
# el propio cluster y se leen con un `helm get values`.
resource "kubernetes_secret" "ngrok_credentials" {
  count = var.install_ngrok_operator ? 1 : 0

  metadata {
    name      = "ngrok-credentials"
    namespace = kubernetes_namespace.ngrok_operator[0].metadata[0].name
  }

  # Las dos claves llevan el mismo token: una autentica al agente que abre el
  # tunel y la otra a la API que da de alta el endpoint. El operador necesita
  # ambas cosas y un token de cuenta sirve para las dos.
  data = {
    AGENT_ACCESS_TOKEN       = var.ngrok_access_token
    API_MANAGER_ACCESS_TOKEN = var.ngrok_access_token
  }

  type = "Opaque"

  lifecycle {
    precondition {
      condition     = var.ngrok_access_token != ""
      error_message = "install_ngrok_operator esta en true pero ngrok_access_token esta vacio. Exportalo con TF_VAR_ngrok_access_token; no lo pongas en un .tfvars."
    }
  }
}

resource "helm_release" "ngrok_operator" {
  count = var.install_ngrok_operator ? 1 : 0

  name       = "ngrok-operator"
  repository = "https://charts.ngrok.com"
  chart      = "ngrok-operator"
  version    = var.ngrok_operator_chart_version
  namespace  = kubernetes_namespace.ngrok_operator[0].metadata[0].name

  # El namespace lo crea el recurso de arriba, no el chart: asi queda con las
  # mismas etiquetas que el resto y no se borra al desinstalar la release.
  create_namespace = false

  set = [
    {
      name  = "credentials.secret.name"
      value = kubernetes_secret.ngrok_credentials[0].metadata[0].name
    },
  ]
}
