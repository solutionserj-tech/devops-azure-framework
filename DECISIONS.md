# Decisiones, supuestos, riesgos y pendientes

Documento vivo exigido por la regla de trabajo 10 del plan de implementación.

## Decisiones

| ID | Decisión | Motivo | Fase |
| --- | --- | --- | --- |
| D-001 | Los reusable workflows viven en el nivel superior de `.github/workflows/` con prefijo por dominio, no en subcarpetas. | GitHub rechaza referencias a workflows en subdirectorios (`workflows must be defined at the top level of the .github/workflows/ directory`). La estructura de §4.1 del plan no es ejecutable tal cual. | 1 |
| D-002 | Repositorio consumidor `mibanco-challenge-api` como repo git independiente, hermano del framework. | Es la única forma de ejercitar realmente el consumo cross-repo vía `workflow_call` con tag `@v1`, que es lo evaluado. | 1 |
| D-003 | Stack Node 22 + TypeScript + Express + Vitest. | Coherente con los ejemplos del plan (`node-version: '22'`) y con el resto del workspace; CodeQL soporta `javascript-typescript` sin build dedicado. | 1 |
| D-004 | Se añaden tres composite actions no previstas en §4.1: `security-gate`, `smoke-test` y `setup-trivy`. | Las tres se consumen desde más de un workflow (PR y release; deploy y rollback; SCA e imagen). Duplicarlas contradiría el principio de no duplicar YAML. | 1 / 4 |
| D-005 | El `environment` protegido se declara **dentro** de `reusable-aks-deploy.yml`. | GitHub no permite `environment:` en un job que usa `uses:`. Las reglas de protección se resuelven igualmente contra el repo consumidor. | 1 |
| D-006 | La imagen se construye una sola vez y viaja entre jobs como tar OCI (artefacto). | Cumple "no reconstruyas la imagen después del escaneo" manteniendo la separación build / publish en jobs distintos. | 5 |
| D-007 | El despliegue usa `registry/repo@sha256:<digest>`, nunca el tag. | Garantiza que se despliega exactamente el artefacto escaneado y aprobado. | 6 |
| D-008 | El gate de seguridad lee los SARIF/JSON del propio run, no la API de Code Scanning. | El bloqueo debe funcionar aunque GitHub Advanced Security no esté habilitado en el repo privado. | 4 |
| D-009 | Gitleaks se ejecuta como contenedor fijado por versión, no vía `gitleaks-action`. | `gitleaks-action` exige `GITLEAKS_LICENSE` en repos de organización. | 4 |
| D-010 | En PR, el escaneo de secretos cubre solo el rango de commits del PR. | Convierte "hallazgo nuevo" en algo determinista sin mantener un baseline de secretos. | 4 |
| D-011 | Smoke test vía `kubectl port-forward` + `curl` desde el runner. | No requiere egress del clúster hacia Docker Hub ni Ingress público; valida el Service real. | 6 |
| D-012 | Todos los datos de Azure se parametrizan con `vars.*` y `secrets.*` del repo consumidor. | Regla 6 del plan: no inventar nombres de recursos ni IDs. | 1 |
| D-013 | Los escáneres corren con `--exit-code 0`: no deciden el bloqueo. | Un único componente (el gate) aplica política y excepciones, de modo que el porqué de cada bloqueo es siempre auditable en el mismo sitio. | 4 |
| D-014 | La demostración de bloqueo genera un valor aleatorio, no la clave de ejemplo de AWS. | Gitleaks tiene `AKIAIOSFODNN7EXAMPLE` en su allowlist por defecto; usarla haría que el PR saliera limpio y la demostración sería falsa. Verificado contra gitleaks v8.21.2. | 4 |
| D-015 | Trivy se instala desde la release oficial verificando el checksum SHA-256, en vez de `curl \| sh`. | Un instalador remoto ejecutado sin verificar es el riesgo de cadena de suministro que el framework debe controlar. | 4 |
| D-016 | Los reusable workflows referencian las composite actions con `@v1` literal. | `uses:` no admite expresiones, así que la referencia no puede parametrizarse. Un cambio de major obliga a actualizar estas referencias dentro del framework. | 4 |
| D-017 | El motor de gates admite acotar los controles evaluados (`CONTROLS`). | El gate de imagen en `main` no vuelve a ejecutar SAST ni SCA del código fuente; sin acotar, `required_controls` exigiría reportes que no corresponden a esa etapa. | 5 |
| D-018 | El runtime de la imagen elimina `npm`, `npx` y `yarn` y aplica `apk upgrade`. | El escaneo reportaba 6 CRITICAL y 106 HIGH, casi todas de dependencias de npm que el runtime no usa. Corregir el hallazgo es preferible a exceptuarlo: tras el cambio el escaneo da 0. | 5 |
| D-019 | Ingress y HPA viven en `k8s/optional/`. | `kubectl apply -f k8s/` no entra en subdirectorios: así no se aplican por defecto y no rompen el despliegue en clústeres sin controlador de Ingress ni `metrics-server`. | 6 |
| D-020 | El rollback automático deja el job en rojo aunque la reversión tenga éxito. | Un release revertido no es un release correcto; marcarlo en verde ocultaría el fallo y permitiría promocionar. | 6 |
| D-021 | Se registran dos credenciales federadas: una de rama y otra de environment. | Un job con `environment:` emite el token OIDC con el subject `…:environment:<nombre>`, no con el de la rama. Con una sola, la mitad del pipeline no puede autenticarse. | 8 |
| D-022 | `framework-checks.yml` parsea todo el YAML del repositorio con `scripts/validate-yaml.py`, no solo lo que revisa actionlint. | actionlint analiza `.github/workflows/` pero no los manifiestos `.github/actions/*/action.yml`, y `validate-contracts.mjs` solo comprobaba que existieran. Un manifiesto que no parsea pasaba las dos comprobaciones y solo fallaba al resolverse via `@v1`, en el runner del consumidor. Detectado en la primera ejecucion real del CD. | 8 |
| D-023 | Los manifiestos de Kubernetes son propiedad del framework. `reusable-aks-deploy.yml` los renderiza con `actions/k8s-manifests` desde plantillas versionadas aquí, y el consumidor solo pasa nombre, puerto y recursos. | El plan (§4.2) situaba los manifiestos en el repositorio de la aplicación. Con ellos allí, el endurecimiento (`runAsNonRoot`, `seccomp`, `drop: [ALL]`, `readOnlyRootFilesystem`) es editable por cada equipo y la política del gate pasa a dar por supuesto algo que no controla. Moviéndolos, el consumidor no mantiene YAML de Kubernetes y el endurecimiento deja de ser negociable. Desviación del plan pedida expresamente. | 9 |
| D-024 | `manifests-source` conserva `repo` como valor por defecto, y la vía nueva se activa con `framework`. | Cambiar el valor por defecto bajo el alias móvil `@v1` haría que un consumidor con su propio `k8s/` pasara a desplegar la plantilla del framework sin tocar nada: exactamente el riesgo R-005. Añadir un valor es compatible; cambiar un comportamiento por defecto no lo es. | 9 |
| D-025 | La plantilla convive con una vía de escape en lugar de pretender cubrir todos los casos. | Parametrizar un Deployment hasta admitir volúmenes, sidecars o ConfigMaps acabaría reproduciendo el YAML como inputs, sin ganar nada. Lo que no cubre la plantilla se resuelve con `manifests-source: repo`, que es el mismo camino de antes. | 9 |
| D-026 | `reusable-docker-build.yml` arranca la imagen recien construida y comprueba `/health`, `/` y que no corre como root, con el flag `smoke-image`. | Nada verificaba que la imagen levantase. El gate mira vulnerabilidades, las pruebas de integracion corren el codigo en proceso y no el contenedor, y el smoke de AKS llega demasiado tarde, cuando ya hay un cluster de por medio. Una imagen que no arranca pasaba todos los controles. | 9 |
| D-027 | El smoke de imagen va ANTES del escaneo de Trivy, no despues. | Una imagen que no arranca es un fallo mas basico que una CVE, y detectarlo primero ahorra el escaneo completo. | 9 |
| D-028 | El smoke comprueba tambien `Config.User` del contenedor. | El Dockerfile declara `USER node`, pero ningun control lo verificaba: un cambio que lo quitase habria pasado el gate de imagen y el despliegue, porque el `securityContext` de Kubernetes exige `runAsNonRoot` pero el pod simplemente no arrancaria, y el fallo aparece en el cluster y no en el build. | 9 |
| D-029 | Los pines de herramientas se revisan solos: Dependabot para las acciones y un job semanal que compara cada versión fijada contra la última release de su repositorio. | Dependabot no ve una versión que vive dentro de una cadena de un `run:`, que es justo donde están Trivy, Gitleaks, yq y kubectl. El job los lee del fichero y pregunta a la API de GitHub, así que el pin no se queda viejo en silencio. Avisa abriendo un issue; no actualiza nada por su cuenta, porque subir un escáner cambia lo que bloquea. La consulta reintenta ante 403, 429 y 5xx y el mensaje de error incluye el motivo que da la propia API, que fue lo que permitió diagnosticar el primer fallo real: la organización `aquasecurity` tiene una lista de IPs permitidas y rechaza con 403 la petición **autenticada** que sale de un runner de GitHub Actions. No era un límite transitorio. Ante ese 403 concreto se reintenta **sin** token, porque leer las releases de un repositorio público no necesita credenciales. | 9 |
| D-030 | El nombre del artefacto del SAST pasa de `sast-sarif` a `sast-report`, y `validate-contracts.mjs` comprueba que cada nombre case —o no case— con el patrón que consolida el gate. | El gate descarga los reportes por patrón (`*report*`), no por nombre. `sast-sarif` no casaba, así que el SARIF de CodeQL nunca le llegaba y el gate marcaba el SAST como control no ejecutado. El fallo no se vio antes porque hasta el PR de demostración el SAST nunca se había ejecutado en CI real. La comprobación va en las dos direcciones: los cuatro reportes tienen que casar, y `container-image` y `ci-coverage` no, porque el gate se descargaría la imagen entera en cada ejecución. | 9 |
| D-031 | El Terraform opcional vive en `terraform/`, en un solo directorio plano, sin módulos y con estado local. | El requisito era no complicarlo. Un módulo por recurso, estado remoto y una capa de red propia serían más "correctos" en producción, pero aquí solo añaden piezas que explicar sin demostrar nada que el pipeline no demuestre ya. Lo que queda fuera está enumerado en `terraform/README.md`, que es la parte que importa: la simplicidad es una decisión, no un olvido. | 9 |
| D-032 | `framework-checks.yml` ejecuta `terraform fmt -check`, `init -backend=false` y `validate`, y comprueba que `.terraform.lock.hcl` no cambia al inicializar. | `validate` contra el esquema real de los proveedores es lo único que se puede comprobar sin credenciales, y no es poco: `azurerm 5.x` exige un bloque `node_provisioning_profile` que no existía en `4.x`, y la configuración escrita de memoria no validaba. El check del lock evita que se versione a medias: generado solo en Windows, `init` en Linux lo reescribe. | 9 |
| D-033 | Terraform **no** crea el namespace de Kubernetes ni el Environment de GitHub. | El namespace obligaría a configurar el proveedor de Kubernetes con credenciales del clúster que este mismo código crea, un orden de arranque innecesario cuando el pipeline ya lo crea. El Environment es configuración de GitHub, no de Azure. | 9 |

## Supuestos

| ID | Supuesto | Impacto si no se cumple |
| --- | --- | --- |
| S-001 | Existen un AKS y un ACR ya aprovisionados y accesibles. | El reto permite clúster existente; si no lo hay, el plus de Terraform (§2.2) cubre el aprovisionamiento. |
| S-002 | Se puede crear una App Registration en Entra ID con federated credentials para el repo. | Sin OIDC habría que usar client secret de larga duración, lo que contradice el checklist. |
| S-003 | La identidad federada tiene `AcrPush` sobre el ACR y permisos de despliegue sobre el namespace del AKS. | Fallarían `reusable-acr-publish.yml` y `reusable-aks-deploy.yml`. |
| S-004 | El API server del AKS es alcanzable desde runners hosted de GitHub. | Con API server privado haría falta un self-hosted runner o `az aks command invoke`. |
| S-005 | El plan de GitHub permite Environments con *required reviewers* en el repo consumidor. | Environments protegidos requieren repo público o GitHub Team/Enterprise. |

## Riesgos

| ID | Riesgo | Mitigación |
| --- | --- | --- |
| R-001 | Code Scanning (`upload-sarif`) falla sin GHAS. | `upload-sarif` es un input desactivable; el gate no depende de esa subida (D-008). |
| R-002 | Vulnerabilidades CRITICAL/HIGH en la imagen base bloquean el release legítimamente. | Base `node:22-alpine` minimizada + `--ignore-unfixed` + excepciones con caducidad en `.security/exceptions.yml`. |
| R-003 | El tar de imagen como artefacto encarece el run en imágenes grandes. | Imagen multistage con solo `dist/` y dependencias de producción; retención de 5 días. |
| R-004 | La aprobación del Environment deja el run colgado y consume minutos. | Timeout del job y wait timer configurado en el Environment. |
| R-005 | `@v1` es un tag móvil: un cambio del framework afecta a todos los consumidores. | Checks propios del framework + posibilidad de fijar SHA en consumidores críticos. |
| R-006 | Un escáner que falla por causas de infraestructura dejaría el control sin reporte. | `required_controls` hace fallar el gate cuando falta el reporte de un control obligatorio. |
| R-007 | Nuevas CVE en la imagen base pueden bloquear un release legítimo en cualquier momento. | `apk upgrade` en el build, superficie mínima (sin npm/yarn), `--ignore-unfixed` y excepciones con caducidad para lo que no tenga fix. |
| R-008 | El despliegue, la aprobación y el rollback no se han ejecutado contra un AKS real. | Todo lo demás está verificado en local y los workflows pasan `actionlint`. Registrado como limitación explícita en el README del consumidor (P-007). |
| R-009 | Fijar la versión de Trivy obliga a mantenerla: una versión inexistente o retirada rompe el SCA y el escaneo de imagen a la vez. | La descarga distingue el 404 y emite un `::error::` que nombra la causa en vez de un `curl 22` mudo. La revisión periódica está automatizada (D-029). |
| R-010 | Al ser el framework el dueño de los manifiestos, un cambio en la plantilla alcanza a todos los consumidores al mover `v1`. | El render valida el YAML resultante antes de devolverlo, `framework-checks.yml` parsea las plantillas en cada push y el despliegue conserva el rollback automático. Un consumidor que necesite aislarse fija un tag exacto en lugar de `@v1`. |
| R-011 | Un control puede quedarse sin ejecutar y el fallo no se ve hasta que alguien mira el detalle del gate. | Es exactamente lo que pasó con el SAST (D-030), y el diseño *fail-closed* hizo su trabajo: el gate falló y dijo por qué, en vez de dar por bueno un control ausente. La tabla del resumen marca `Ejecutado: NO` y el error nombra el control que falta. |
| R-012 | El Terraform está validado en su forma, no ejecutado. `validate` no ve cuotas, nombres globales ya tomados, disponibilidad de la SKU en la región ni políticas del tenant. | Declarado sin rodeos en `terraform/README.md` y en P-005. La primera ejecución real es parte de P-007, y lo primero que conviene mirar ahí es el `plan`, no el `apply`. |

## Pendientes

| ID | Pendiente | Responsable |
| --- | --- | --- |
| P-001 | Rellenar `vars.ACR_NAME`, `vars.AKS_CLUSTER`, `vars.AKS_RESOURCE_GROUP`, `vars.AKS_NAMESPACE` en el repo consumidor. Con `terraform/`, `terraform output -raw gh_cli_commands` imprime los comandos que lo hacen. | Usuario |
| P-002 | Crear la App Registration, **las dos** credenciales federadas y asignar los roles mínimos. Automatizado en `terraform/`; a mano, en `docs/azure-setup.md`. | Usuario |
| P-003 | Crear el Environment `production` con required reviewers. | Usuario |
| P-004 | Aplicar la protección de `main` en ambos repos. | Usuario |
| P-005 | ~~Terraform opcional (+5 pts) para ACR/AKS/identidad.~~ **Resuelto** en `terraform/`: `fmt` y `validate` pasan contra `azurerm 5.16.0` y `azuread 3.10.0`, y se ejecutan en CI. **No se ha ejecutado `plan` ni `apply` contra una subscription real** (P-007). | Framework |
| P-006 | ~~Ejecutar el PR de demostración del bloqueo y guardar el enlace a ambos runs.~~ **Resuelto**: [PR #1](https://github.com/solutionserj-tech/mibanco-challenge-api/pull/1), cuatro runs enlazados en `docs/demostracion-bloqueo.md` del consumidor. Resultaron cuatro y no dos: borrar el fichero en un commit posterior deja el PR en rojo igual, porque el escaneo lee el rango `base..head` y el secreto sigue en el historial. | Framework |
| P-007 | Validar el despliegue, la aprobación y el rollback contra el AKS real. Incluye el primer `terraform plan` de verdad, que es donde salen cuotas, nombres ya tomados y políticas del tenant (R-012). | Usuario |
| P-008 | ~~Automatizar la revisión de los pines de herramientas.~~ **Resuelto** en D-029: `.github/dependabot.yml` + `tool-pins-check.yml` + `scripts/check-tool-pins.py`. | Framework |
| P-009 | Decidir si se suben los pines que el chequeo marca desfasados: Gitleaks `8.21.2` → `8.30.1` y yq `4.44.6` → `4.55.1` son seguros; kubectl `1.31.3` → `1.38.0` **no** debe subirse a ciegas, porque tiene que quedar dentro de una versión menor del servidor de AKS, que todavía no se conoce. | Usuario |

Los pendientes P-001 a P-005 están cubiertos paso a paso en
[`docs/azure-setup.md`](docs/azure-setup.md).
