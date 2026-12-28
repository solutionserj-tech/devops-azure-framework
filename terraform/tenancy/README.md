# Terraform: dentro del clúster

Esta es la **segunda** raíz de Terraform del repositorio. La de al lado
([`terraform/`](../README.md)) crea el tenant: grupo de recursos, registro,
clúster e identidades federadas. Esta crea lo que vive **dentro** del clúster:
los namespaces de cada consumidor y, opcionalmente, el operador que los expone
en público.

## Por qué está separada

No por tamaño. Por ciclo de vida y por credenciales.

| | `terraform/` | `terraform/tenancy/` |
|---|---|---|
| Qué gestiona | El tenant de Azure | Objetos dentro del clúster |
| Con qué se autentica | Azure AD | El kubeconfig **del clúster**, que solo existe si el clúster existe |
| Cada cuánto se toca | Casi nunca | Cada vez que entra un consumidor |
| Si el `apply` falla a medias | Se queda un grupo de recursos | Se queda un namespace |

Si fueran una sola raíz, el proveedor de Kubernetes tendría que configurarse
con una salida que el primer `plan` todavía no conoce, y Terraform avisa de eso
con razón: un `plan` que no puede resolver la configuración de un proveedor no
es un `plan`, es un error aplazado.

## Qué crea

1. **Un namespace por consumidor.** Los nombres **no** están escritos aquí: se
   leen de la salida `consumer_namespaces` de la raíz principal con
   `terraform_remote_state`. Añadir un consumidor allí lo hace aparecer aquí
   solo. Copiar la lista sería mantener la misma verdad en dos sitios, que es
   exactamente cómo se coló **D-054**.

2. **El operador de ngrok**, solo si `install_ngrok_operator = true`. Por
   defecto está en `false` y esta raíz no toca nada público.

Lo que **no** crea: ningún Deployment, Service ni Ingress. Eso lo renderiza y lo
aplica el CD de cada consumidor desde su perfil (**D-057**). La frontera es la
de siempre: el consumidor declara **qué** expone, la plataforma decide **con
qué**.

## Credenciales: léelo antes de aplicar

El proveedor de Kubernetes se configura con `kube_admin_config`, que es la
credencial de administrador **local** del clúster. Funciona hoy porque
`aks_local_account_disabled` está en `false`.

No es un descuido, es lo único que funciona: ser *Owner* de la suscripción es
plano de control, no plano de datos. Sin un rol RBAC de AKS asignado, la
credencial de usuario no autoriza ni un `kubectl get namespaces` —  devuelve
`Forbidden`.

El día que se desactiven las cuentas locales (**P-013**), esto deja de
funcionar y hay que pasar a la credencial de usuario con `kubelogin`, más un
rol RBAC para quien aplique. Está anotado como **P-024**, no olvidado.

## Cómo se aplica

```powershell
# El CURL_CA_BUNDLE de esta maquina apunta a un bundle de PostgreSQL que no
# existe, y eso rompe la red de Azure CLI. Sin esto el plan muere con
# "Could not find a suitable TLS CA certificate bundle".
Remove-Item Env:CURL_CA_BUNDLE -ErrorAction SilentlyContinue

cd terraform/tenancy
terraform init
terraform plan -out=tfplan
terraform apply tfplan
```

### El primer `apply`: namespaces que ya existían

`mibanco-devsecops` se creó a mano antes que esta raíz, y dentro corre el
Deployment de Node desde el 2026-12-26. Borrarlo y rehacerlo tiraría una carga
de trabajo viva, así que se **adopta**:

```hcl
adopt_existing_namespaces = ["mibanco-devsecops"]
```

El plan entonces dice `1 to import, 1 to add, 1 to change, 0 to destroy`: el
que existía se importa y se le añaden las etiquetas, el que falta se crea, y no
se destruye nada.

Dejarla puesta después **no rompe nada**: Terraform ignora un bloque `import`
cuyo destino ya está en el estado, y el siguiente `plan` sale `No changes`
—comprobado el 2026-12-28, tras el `apply` real—. Aun así vacíala, porque lo que
la variable dice es «esto todavía no está adoptado», y eso deja de ser cierto en
cuanto el `import` pasa.

### Exponer en público

```powershell
$env:TF_VAR_ngrok_access_token = "<token de ngrok>"
terraform apply -var install_ngrok_operator=true
```

El token es **el único secreto de verdad** de todo el Terraform de este
repositorio: da de alta endpoints públicos en la cuenta de ngrok. Va por
entorno, nunca en un `.tfvars` (**R-027**). El `Secret` lo crea esta raíz y no
el chart a propósito: pasarlo con `--set` lo dejaría escrito en los valores de
la release de Helm, que se guardan en el propio clúster y se leen con un
`helm get values`.

El plan gratuito de ngrok da **3 endpoints en línea** y **un solo dominio
estático**. De ahí sale la decisión de que cada consumidor sirva bajo su propio
prefijo de ruta en vez de pedir un host para cada uno.

## Estado

Local, igual que la raíz de al lado, y por el mismo motivo pendiente de mover a
un backend remoto: para un operador el estado local es una pieza menos, y en
cuanto sean dos hace falta bloqueo. Cuando se mueva, `infra_state_path` y el bloque
`terraform_remote_state` de [`providers.tf`](providers.tf) cambian a la vez: el
`backend = "local"` de ahí tiene que apuntar a donde esté el estado de la raíz
principal, no a donde esté el de esta.
