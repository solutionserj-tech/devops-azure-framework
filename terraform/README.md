# Terraform — infraestructura mínima del pipeline

Crea lo justo para que el pipeline del framework funcione de punta a punta: un ACR donde
publicar, un AKS donde desplegar y una identidad federada que permita a GitHub Actions hablar
con ambos **sin guardar ningún secreto**.

Resuelve los pendientes P-001 y P-002. Es la alternativa automatizada a
[`docs/azure-setup.md`](../docs/azure-setup.md), que hace lo mismo a mano con `az`. Los dos
caminos producen el mismo resultado; usa uno u otro, no los dos sobre los mismos recursos.

## Uso

```bash
# Requisito previo, una sola vez por suscripcion. Sin esto el apply falla a
# mitad con MissingSubscriptionRegistration, con el grupo de recursos ya creado.
for ns in Microsoft.ContainerRegistry Microsoft.ContainerService Microsoft.Compute Microsoft.Network; do
  az provider register --namespace "$ns"
done

cd terraform
cp terraform.tfvars.example terraform.tfvars   # y rellénalo
terraform init
terraform plan
terraform apply
```

> **El registro de proveedores no lo hace Terraform a propósito.** `azurerm` sabe hacerlo, pero
> exige `*/register/action` sobre la suscripción, y la identidad del pipeline no llega al plano de
> la suscripción: sus cuatro roles se acotan al registro y al clúster. El detalle y los comandos de
> comprobación están en el punto 0 de [`docs/azure-setup.md`](../docs/azure-setup.md).

Al terminar, `terraform output -raw gh_cli_commands` imprime los comandos de `gh` que dejan
configurado **cada** repositorio consumidor, cada bloque con su cabecera. Para uno solo, `terraform output -json gh_cli_commands_by_consumer`.
**Léelos antes de ejecutarlos**: escriben variables y secretos en un repositorio.

## Cómo está organizado

La raíz no declara infraestructura: compone módulos y les pasa lo que cada uno necesita.
Leer [`main.tf`](main.tf) de arriba abajo debería bastar para entender el conjunto sin abrir
ningún módulo.

```
terraform/
├── versions.tf      versión de Terraform, de los proveedores y el backend
├── providers.tf     configuración de los proveedores (solo aquí)
├── variables.tf     entradas, agrupadas por responsabilidad
├── locals.tf        expresiones reutilizadas en la raíz
├── main.tf          grupo de recursos + composición de los cuatro módulos
├── moved.tf         migración de estado: de la versión plana y del consumidor principal
├── outputs.tf       lo que hace falta para configurar cada repositorio consumidor
└── modules/
    ├── container_registry/    el registro, y que no admita credenciales eternas
    ├── kubernetes_cluster/    el clúster, con Azure RBAC activado
    ├── github_oidc_identity/  la app de Entra ID y sus dos credenciales federadas
    └── access_control/        quién puede hacer qué: todas las asignaciones de rol
```

Cada módulo tiene siempre los mismos cuatro ficheros — `main.tf`, `variables.tf`,
`outputs.tf`, `versions.tf` — y ninguno llama a otro.

### Por qué los permisos están en su propio módulo

`access_control` es el único que necesita conocer a los otros tres: el id del registro, el del
clúster, el del service principal y el de la identidad del kubelet. Hay dos formas de resolverlo
y solo una se sostiene.

Repartir las asignaciones de rol entre el módulo del registro y el del clúster obligaría a cada
uno a recibir identidades que no son asunto suyo, y a leer dos ficheros para responder a la única
pregunta que de verdad hay que poder auditar: si el pipeline puede borrar algo. Componerlas desde
la raíz las deja en un sitio, en una tabla, con el motivo de cada rol al lado.

Que un módulo llame a otro es la tercera opción, y es la que no se toma: un módulo con
dependencias dentro deja de poder sustituirse por otro.

### Si ya habías aplicado la versión plana

Meter un recurso en un módulo le cambia la dirección en el estado, y Terraform lo lee como
«destruye el de antes y crea uno nuevo». Para un ACR y un clúster de AKS eso no es una molestia.

[`moved.tf`](moved.tf) tiene los nueve bloques que le dicen que es el mismo recurso en otro sitio,
así que la actualización se hace con un `plan` que no propone ningún cambio. El grupo de recursos no
aparece porque no se ha movido. Se pueden retirar cuando nadie quede en un estado anterior.

### Qué fija versiones y qué no

| Dónde | Qué declara | Por qué |
| --- | --- | --- |
| `versions.tf` de la raíz | `~> 5.0`, `~> 3.0` | La raíz es quien decide con qué versión se ejecuta. |
| `versions.tf` de cada módulo | `>= 5.0`, `>= 3.0` | Un módulo declara el mínimo que necesita. Si fijara una versión exacta, no podría usarse desde otra raíz. |
| `.terraform.lock.hcl` | Los hashes | Es la única fuente de la versión exacta, y **sí se versiona**. |

Los módulos tampoco definen bloques `provider`: uno que lo hace deja de poder usarse con
`for_each` o `count` y obliga a cualquier raíz que lo consuma a heredar esa configuración.

## Qué crea

| Recurso | Módulo | Por qué |
| --- | --- | --- |
| Grupo de recursos | *(raíz)* | Ámbito de todo lo demás. Un solo recurso sin lógica; envolverlo sería ceremonia. |
| Container Registry | `container_registry` | Destino de la imagen. `admin_enabled = false`: el usuario administrador del ACR es exactamente la credencial eterna que el reto pide evitar. |
| Clúster de AKS | `kubernetes_cluster` | Identidad asignada por el sistema y Azure RBAC activado. |
| App registration + service principal, **uno por consumidor** | `github_oidc_identity` | La identidad con la que GitHub Actions se autentica. Sin client secret: no existe ninguno. |
| **Dos** credenciales federadas por consumidor | `github_oidc_identity` | Una por cada contexto que se autentica. Ver abajo. |
| `AcrPush` sobre el ACR | `access_control` | Publicar. No `Contributor`: el pipeline no necesita borrar el registro. |
| `Cluster User Role` sobre el AKS | `access_control` | Obtener kubeconfig de usuario. **No** es el rol de administrador. |
| `RBAC Writer` acotado al namespace **de su consumidor** | `access_control` | Escribir, pero solo en el namespace de ese consumidor: ni en todo el clúster ni en el de al lado. |
| `AcrPull` para el kubelet | `access_control` | Equivale a `az aks update --attach-acr`. Los nodos descargan la imagen con su propia identidad, sin `imagePullSecrets`. |

`terraform output granted_roles` imprime los cuatro permisos con su ámbito, para revisar el
mínimo privilegio sin abrir el portal.

### Los consumidores van todos en el mismo mapa

`consumers` es la lista de repositorios que comparten este registro y este
cluster. **No hay un consumidor principal**: hasta D-055 el primero tenía
variables sueltas —`github_repository`, `deploy_environment`,
`github_subject_prefix`— y los demás vivían en una tabla aparte, que eran dos
caminos para conceder exactamente los mismos permisos. Ahora hay uno.

Cada entrada crea **su propia identidad**: application, service principal y sus
dos credenciales federadas, mas `AcrPush` sobre el registro, *Cluster User*
sobre el cluster y *RBAC Writer* acotado a **su** namespace.

Hace falta una entrada por repositorio porque el `subject` del token lleva dentro
el repositorio —y, en el formato inmutable, su ID numérico—: una credencial
emitida para uno no sirve para otro, y el intercambio falla con `AADSTS700213`.

Son **identidades separadas**, no credenciales extra sobre la misma aplicación.
Compartir identidad daría a los dos repositorios exactamente los mismos permisos,
de modo que comprometer uno sería comprometer los dos. Ampliar permisos por
comodidad es justo lo que D-042 se niega a hacer.

`AcrPull` del kubelet **no** se repite: es del clúster, no del repositorio.
Asignarlo dos veces sobre el mismo principal y el mismo scope hace que Azure
responda `RoleAssignmentExists`.

La clave de cada entrada entra en las direcciones del estado y en los nombres
que salen en `granted_roles` —`node_acr_push` y sus dos hermanas—, no en ningún
nombre de Azure: esos salen todos de `github_repository`. Unificar los dos
caminos movió siete direcciones del estado, y por eso lleva bloques `moved` en
[`moved.tf`](moved.tf): con ellos el `plan` da `0 to change, 0 to destroy` sobre
todo lo que ya estaba aplicado. Sin ellos, Terraform habría destruido la
aplicación de Entra ID para crear otra idéntica con otro `client_id`, y eso no se
habría notado hasta el siguiente despliegue.

Cada consumidor tiene **su propio `client_id`**, y escribirle el de otro hace que
su despliegue falle en `azure/login` con `Not all values are present`. Los da
`terraform output consumer_client_ids`, indexados por repositorio. Lo mismo con
los subjects: `consumer_federated_subjects` los trae de todos, y es lo que hace
falta para diagnosticar un `AADSTS700213` de un consumidor concreto (D-054). Las
salidas que devolvían solo las del principal ya no existen: no quedaba un
principal al que señalar.

Cada consumidor tiene además **su propio namespace**, declarado en su entrada y
distinto del de los demás: es el único sitio del clúster donde su pipeline puede
escribir. Compartirlo era un agujero real y no un desorden —los dos pipelines
tenían *RBAC Writer* sobre el mismo namespace, así que el CD de uno podía borrar
el Deployment del otro—, y una validación de la raíz rechaza ahora que se
repita (D-056). Los da `terraform output consumer_namespaces`.

Añadir una entrada al mapa **no basta**: hay que aplicar, y hay que **crear el
namespace en el clúster** antes del primer despliegue. Mientras el `apply` no
corra, la identidad no existe en Azure y su `client_id` sale como
`(known after apply)`.

El namespace ya no se crea a mano: lo crea la segunda raíz,
[`terraform/tenancy/`](tenancy/README.md), leyendo esta misma salida. Lo que no
cambia es el orden —primero esta raíz, luego aquella—, porque aquella necesita
que el clúster exista para poder autenticarse contra él (D-058).

### Las dos credenciales federadas no son redundancia

`reusable-acr-publish.yml` corre **sin** `environment:` y su token lleva el subject de la rama.
`reusable-aks-deploy.yml` corre **con** `environment:` y su token lleva otro subject distinto.
Registrar solo una deja media tubería sin poder autenticarse, con `AADSTS700213`.

```
repo:<org>/<repo>:ref:refs/heads/main
repo:<org>/<repo>:environment:<entorno>
```

Cuando eso falle, `terraform output consumer_federated_subjects` imprime los dos subjects
registrados de cada consumidor, para compararlos con el `sub` del
token que emite GitHub. Es el dato que resuelve un
`AADSTS700213` en un minuto en vez de en una tarde.

## Calidad del código

Cuatro herramientas, todas bloqueantes, todas en el job `Terraform` de
[`framework-checks.yml`](../.github/workflows/framework-checks.yml).

| Herramienta | Qué comprueba | Configuración |
| --- | --- | --- |
| `terraform fmt -check` | Formato canónico, recursivo. | — |
| `terraform validate` | La forma de la configuración contra el esquema real de los proveedores. | — |
| TFLint | Convenciones: `snake_case`, `type` y `description` en toda variable, outputs documentados, declaraciones sin usar, sintaxis obsoleta. | [`.tflint.hcl`](.tflint.hcl) |
| Checkov | Seguridad de la configuración, 24 exclusiones justificadas una a una. | [`.checkov.yml`](.checkov.yml) |
| Trivy `config` | Segunda opinión, ordenada por severidad. | [`.trivyignore.yaml`](.trivyignore.yaml) |

Para reproducirlo en local, mismas versiones que CI:

```bash
tflint --recursive --format=compact          # con TFLINT_CONFIG_FILE apuntando a .tflint.hcl
checkov --config-file .checkov.yml
trivy config --exit-code 1 --ignorefile .trivyignore.yaml .
```

> **TFLint necesita `--recursive`.** Sin él solo analiza la raíz y los módulos —que es donde
> están los recursos— se quedan sin revisar. Y como `--recursive` entra en cada directorio a
> buscar allí su propia configuración, la de la raíz hay que pasarla por `TFLINT_CONFIG_FILE`
> con ruta absoluta, o los módulos se lintan con las reglas por defecto, que son menos.

### Por qué dos escáneres de seguridad y no uno

Sobre este mismo código Trivy levanta 6 hallazgos y Checkov 24. La diferencia no es que uno sea
mejor: son las opiniones de Checkov sobre funciones del registro que solo existen en SKU Premium,
más un falso positivo suyo. Compararlos es lo que distingue una decisión de diseño de un hueco
real. El coste es mantener dos listas de exclusiones con los mismos motivos y distintos
identificadores, y se asume a cambio de esa señal.

### Las exclusiones son decisiones, no silencio

Nada se excluye sin un motivo escrito al lado, y lo que no figura en la lista bloquea —
comprobaciones nuevas incluidas. Se agrupan en cuatro familias:

1. **Incompatibles con el diseño.** Rangos de IP autorizados y clúster privado dejarían al
   despliegue sin forma de entrar: los runners hospedados por GitHub tienen IP de salida
   dinámicas.
2. **Exigen una SKU o recursos que este reto no crea.** Private link y geo-replicación del
   registro, Log Analytics, disk encryption set, SLA de pago del plano de control.
3. **Ya cubiertas antes, y mejor.** Las dos que piden que el registro escanee imágenes:
   `reusable-sca.yml` ya analiza la imagen con Trivy y el gate bloquea el push si hay `CRITICAL`
   o `HIGH`, así que una imagen vulnerable no llega al registro para que este la escanee.
4. **Endurecimiento real del clúster que no se puede comprobar sin una subscription.** Network
   policy, Azure CNI, add-on de Azure Policy, cifrado de discos del host. Son las que más razón
   tendrían en producción y por eso están anotadas como pendiente en
   [`DECISIONS.md`](../DECISIONS.md), no resueltas a ciegas: subirlas sin un `plan` ni un
   `apply` detrás sería declarar un endurecimiento que nadie ha visto funcionar.

#### Un falso positivo que conviene conocer

`CKV_AZURE_249` («Ensure Azure GitHub Actions OIDC trust policy is configured securely») falla
aquí porque lee el `subject` literal del HCL, y el de este módulo se construye en un `locals` y
se aplica con `for_each`: lo que Checkov ve es `${each.value.subject}`, una cadena sin dos
puntos, y falla por formato. Evaluados a mano contra la lógica de la propia comprobación, los
dos subjects que el módulo genera la pasan.

Lo que importa más: su regex de repositorio es
`(\$\{)?[a-zA-Z0-9_-]+(\.[a-zA-Z0-9_-]+)*(\})?/[^/]+`, de modo que
`repo:org/*:ref:refs/heads/main` —un comodín sobre **todos** los repositorios de la
organización— la **pasa**. No detecta el caso peligroso que dice prevenir. El control real son
los dos subjects explícitos del módulo y la salida `consumer_federated_subjects`, no esa comprobación.

## Qué NO crea, a propósito

Queda fuera todo lo que no hace falta para demostrar el pipeline:

- **Red propia.** El AKS usa la red que AKS crea por defecto. Nada de VNet, subredes ni NSG.
- **Private link y firewall del ACR.** Requieren SKU Premium y una red propia.
- **Log Analytics, Container Insights, alertas.** Observabilidad es otro trabajo.
- **Key Vault.** No hay ningún secreto que guardar: ese es el punto de OIDC.
- **Los namespaces de Kubernetes.** Los crea la segunda raíz,
  [`terraform/tenancy/`](tenancy/README.md), no esta (D-058). **No los crea el pipeline**,
  aunque este documento lo afirmó hasta D-056: no puede, porque *RBAC Writer* está acotado a un
  namespace que ya existe y crear namespaces es permiso de ámbito de clúster. Dárselo sería
  ampliar privilegio justo donde D-042 se niega. Y no caben aquí porque configurar el proveedor
  de Kubernetes con credenciales del clúster que este mismo código está creando deja un `plan`
  que no se puede resolver antes del primer `apply`.
- **Cualquier cosa que viva dentro del clúster.** Namespaces, operadores, exposición pública:
  todo eso es [`terraform/tenancy/`](tenancy/README.md). Esta raíz llega hasta el borde del
  clúster y no entra.
- **Estado remoto.** Está comentado en [`versions.tf`](versions.tf). Para un operador, el
  estado local es una pieza menos; en cuanto sean dos, hace falta bloqueo.
- **Pool de nodos de usuario.** Un solo pool `system` sostiene la carga del reto.

## Límites de lo verificado

`fmt`, `validate`, TFLint, Checkov y Trivy pasan contra los esquemas reales de `azurerm 5.16.0`
y `azuread 3.10.0`, y se ejecutan en `framework-checks.yml`.

**No se ha ejecutado `plan` ni `apply` contra una subscription real**, porque hacerlo exige
credenciales de Azure que este repositorio no tiene y que no se deben inventar. Ninguna de las
cinco herramientas ve cuotas, nombres globales ya tomados, disponibilidad de la SKU en la región
ni políticas del tenant: eso solo aparece en un `plan` de verdad. Es el pendiente P-007.

`azurerm 5.x` introdujo el bloque obligatorio `node_provisioning_profile`, que no existía en
`4.x`. Si alguna vez subes el major, espera roturas de este tipo y vuelve a validar.

## Después del apply

Queda fuera de Terraform, porque es configuración de GitHub y no de Azure:

- **P-003**: crear el Environment protegido con revisores obligatorios. El nombre debe coincidir
  exactamente con el `deploy_environment` de su entrada en `consumers`, o la segunda credencial
  federada no sirve de nada.
