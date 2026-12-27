# Casos de prueba del framework

Catálogo de qué se prueba, en qué nivel, y qué hacer cuando falla.

El framework es código que no se ejecuta aquí: lo ejecuta el runner de otro repositorio, sobre una
infraestructura que este repositorio no ve. Eso parte las pruebas en niveles con un límite muy claro
entre ellos, y el límite es **qué clase de fallo puede ver cada uno**. Un fallo de sintaxis se ve
leyendo ficheros. Un fallo de contrato se ve comparando ficheros entre sí. Un fallo de integración solo
se ve invocando el workflow desde un consumidor de verdad. Y hay fallos —cuota agotada, política del
tenant, nombre global tomado— que no los ve nadie hasta que hay una suscripción detrás.

Por eso el catálogo no está ordenado por importancia sino por **lo último que cada nivel todavía puede
descubrir**. Subir un caso de nivel no lo hace más fiable: lo hace más caro y más lento.

Dos reglas que gobiernan todo lo de abajo:

- **Un control sin reporte se trata como no ejecutado.** El gate falla si falta el informe de un control
  obligatorio, en vez de dar el control por pasado. Ya salvó un fallo real (D-030).
- **Una prueba que no se ha visto fallar no prueba nada.** Cada caso de este catálogo lleva su escenario
  de error precisamente para eso: si no sabes cómo se pone en rojo, no sabes qué significa su verde.

## Cómo leer las tablas

| Marca | Significado |
| --- | --- |
| ✅ | Implementado y ejecutándose hoy en CI |
| ⬜ | Propuesto: el hueco existe y está descrito, nadie lo cubre todavía |

La columna **Si falla** es lo que hay que mirar primero cuando algo se pone rojo: causa probable y
arreglo, no el mensaje del runner.

---

## N0 — Estático

Responde: *¿esto está bien escrito?* Lee ficheros, no ejecuta nada. Es el nivel más barato y el único
que corre entero en menos de un minuto.

| ID | Qué comprueba | Cómo se ejecuta | Si falla |
| --- | --- | --- | --- |
| ✅ EST-01 | Todo el YAML del repositorio parsea, **incluidos los `action.yml` de las composite actions** | `python scripts/validate-yaml.py` | El error nombra fichero y línea. Suele ser indentación dentro de un bloque `run:` o un `:` sin comillas dentro de una cadena. Importa porque actionlint **no mira** `.github/actions/*/action.yml`: antes de D-022, un manifiesto que no parseaba pasaba los dos controles y solo reventaba en el runner del consumidor |
| ✅ EST-02 | Sintaxis de workflows: expresiones `${{ }}`, `needs` inexistentes, shellcheck de los `run` | actionlint, en el job `actionlint + contratos` | Si señala un `needs` desconocido, suele ser un job renombrado sin actualizar a quien depende de él. Si es shellcheck, casi siempre falta comillas en una variable |
| ✅ EST-03 | Formato del Terraform | `terraform fmt -check -diff -recursive` | `terraform fmt -recursive` lo arregla. No se arregla a mano |
| ✅ EST-04 | El Terraform es válido sin backend ni credenciales | `terraform init -backend=false` + `terraform validate` | Atributo que el proveedor no conoce: casi siempre un salto de versión mayor del provider. Contrastar con el CHANGELOG, no adivinar el nombre nuevo |
| ✅ EST-05 | El lock de proveedores no cambia al validar | Comparación del `.terraform.lock.hcl` tras el `init` | Alguien ejecutó `init -upgrade` y no commiteó el lock, o lo commiteó para una sola plataforma. Regenerarlo con los hashes de todas |
| ✅ EST-06 | TFLint: convenciones y atributos obsoletos | TFLint 0.66.0 en el job `Terraform` | Normalmente nombre de recurso o variable sin `type`. Es el nivel que atrapa lo que `validate` da por bueno |
| ✅ EST-07 | Checkov sobre el Terraform | Checkov 3.4.15, esperado `Passed 7, Failed 0` | Una exclusión nueva en `.checkov.yml` **exige motivo escrito**. Una exclusión sin motivo es el fallo, no la comprobación |
| ✅ EST-08 | Trivy `config` sobre el Terraform | Trivy en el job `Terraform` | Igual que EST-07: se corrige el código o se documenta en `.trivyignore.yaml` con motivo |
| ⬜ EST-09 | Las tablas de `DECISIONS.md` renderizan como tablas | Un script que falle si hay línea en blanco entre dos filas `\| X-NNN \|` | **Este hueco ya costó tres veces.** Una línea en blanco entre filas parte la tabla en dos y las filas siguientes se muestran como texto suelto con barras. Nadie lo nota porque el fichero sigue siendo Markdown válido |

---

## N1 — Unitario

Responde: *¿la lógica decide bien?* Ejecuta código real contra entradas fijas, sin red y sin runner.
Aquí vive el motor de gates, que es donde se decide si un PR se bloquea.

### Lo que ya está: 41 pruebas, 18 sobre `gate.mjs` y 23 sobre `resolve.mjs`

`node --test "tests/**/*.test.mjs"` — fixtures del gate en
`tests/fixtures/{clean,dirty,image-only,dast,dast-high,dast-roto}/`. La fixture `dast/` es el
informe que ZAP escribió de verdad contra la imagen del consumidor de Python, no uno inventado.
Las del perfil declarativo no necesitan fixtures: el perfil se pasa como JSON por entorno.

| ID | Qué comprueba | Si falla |
| --- | --- | --- |
| ✅ UNI-01 | Un run limpio pasa y sale con código 0 | Si falla con fixtures limpias, el fallo está en el parser, no en la política |
| ✅ UNI-02 | Un secreto detectado bloquea con umbral `any` | Comprobar que `fail_on.secrets` sigue en `any`: cualquier otro valor es una decisión, no un ajuste |
| ✅ UNI-03 | SAST: bloquea `security-severity` 9.8 y no bloquea 3.1 | Los cortes son 9 / 7 / 4. Un cambio aquí reclasifica hallazgos en silencio |
| ✅ UNI-04 | SCA: bloquea CRITICAL y deja pasar MEDIUM con umbral `high` | Revisar `severity_order`: el orden define qué significa «a partir de» |
| ✅ UNI-05 | Una excepción vigente suprime su hallazgo | |
| ✅ UNI-06 | Una excepción vencida deja de suprimir y se reporta | Si no falla, las excepciones serían eternas: es el caso que impide eso |
| ✅ UNI-07 | Una excepción sin justificación es error de configuración | |
| ✅ UNI-08 | Una excepción más allá de `max_age_days` se rechaza | |
| ✅ UNI-09 | **Falta el reporte de un control obligatorio: el gate falla** | El caso más importante del conjunto. Si deja de fallar, un escáner caído pasa por control superado |
| ✅ UNI-10 | El informe expone totales y umbral por control | |
| ✅ UNI-11 | `CONTROLS` acota el alcance: solo se evalúa imagen | Es lo que permite que el gate de imagen no exija reportes de SAST en `main` (D-017) |
| ✅ UNI-12 | `CONTROLS` ignora hallazgos fuera de alcance | |
| ✅ UNI-13 | `CONTROLS` con un valor desconocido es error de configuración | |
| ✅ UNI-19 | DAST: con umbral `low` bloquean los `riskcode` 1 y el 0 informativo no | Es el umbral real de la política. Si deja de bloquear, el control volvió a ser decorativo |
| ✅ UNI-20 | DAST: con umbral `medium` ese mismo informe habría pasado | **El caso que justifica el umbral.** No prueba el código: prueba que `low` no es un capricho. Es R-022 reproducido a propósito, para verlo fallar |
| ✅ UNI-21 | DAST: `riskcode` 3 se normaliza a `high` y bloquea con cualquier umbral útil | ZAP no tiene Critical. Si esta correspondencia se rompe, los hallazgos graves se reclasifican hacia abajo en silencio |
| ✅ UNI-22 | DAST: una excepción vigente por `pluginid` suprime su alerta y deja las demás | El identificador de ZAP es el `pluginid`: si no casa, las excepciones del consumidor no suprimen nada o lo suprimen todo |
| ✅ UNI-23 | **DAST: un informe con otra forma es error de configuración, no cero hallazgos** | Es UNI-14 resuelto para este parser. Si deja de fallar, un cambio de formato de ZAP pasa a verde sin que nadie lo note |

### El perfil declarativo: 23 pruebas sobre `resolve.mjs`

Lo que se prueba no es que el resolvedor sepa copiar valores. Es que **falle** ante lo que hoy pasa
la resolución del `uses:` y revienta después (R-025), y que un consumidor sin perfil siga ejecutando
exactamente lo de antes.

| ID | Qué comprueba | Si falla |
| --- | --- | --- |
| ✅ UNI-24 | **Sin perfil, la configuración es idéntica a los inputs, y no se valida nada** | Es lo que permite mover `v1` sin romper a quien no ha migrado (D-024, R-005). Si se rompe, el siguiente movimiento del tag tumba al consumidor que no haya migrado |
| ✅ UNI-25 | El perfil manda clave a clave; lo que no declara sigue viniendo del input | La precedencia es lo que hace migrable el cambio por partes. Si deja de ser clave a clave, migrar pasa a ser todo o nada |
| ✅ UNI-26 | Los booleanos y números del perfil llegan como tales, no como texto | Las etapas declaran `type: boolean` y `type: number`. Un `'true'` en vez de `true` hace fallar la invocación del reusable, no la aplicación |
| ✅ UNI-27 | **Una errata en una clave es un error, no un valor ignorado en silencio** | La comprobación que más trabajo ahorra: hoy un `relicas: 5` se descubre viendo dos réplicas en el clúster |
| ✅ UNI-28 a UNI-33 | Rangos y formatos: `replicas` en 0, puerto fuera de rango, ruta sin barra inicial, cantidad de Kubernetes mal escrita, enumerado fuera de lista, severidad inventada | Los seis pasan hoy la resolución del `uses:`. Si dejan de fallar aquí, vuelven a fallar en el clúster |
| ✅ UNI-34 a UNI-36 | **Coherencias entre valores**: `manifests-source: framework` sin `app.name`, `cpu-request` mayor que `cpu-limit`, DAST encendido con el smoke apagado | Es lo que `workflow_call` no puede hacer ni en principio: mira un input cada vez. Si se pierden, se pierde el motivo entero del perfil |
| ✅ UNI-37 | Se informa de **todos** los problemas a la vez, no del primero | Un validador que para en el primer error convierte una migración en una partida de adivinanzas, un run por errata |
| ✅ UNI-38 | El puerto del smoke se deriva del puerto del servicio | Dos inputs que describen la misma cosa y podían discrepar: el ejemplo literal de R-025 |
| ✅ UNI-39 | Un puerto de smoke declarado a propósito gana a la derivación | Una derivación que no se puede desactivar deja de ser una comodidad y pasa a ser una limitación |
| ✅ UNI-40 a UNI-42 | Mapas de entorno: se serializan a `CLAVE=valor` por línea, un nombre inválido se rechaza, una cadena donde va un mapa se rechaza | El formato que viaja a las etapas no cambió; lo que cambió es que ahora se puede comprobar antes de enviarlo |
| ✅ UNI-43 a UNI-46 | Forma del perfil: `version` desconocida, sin nombre de imagen por ningún camino, nombre de imagen solo desde el perfil | `image-name` dejó de ser `required` al existir dos caminos; estas tres son lo que sustituye a esa garantía |

### Lo que falta, y por qué importa

| ID | Qué comprueba | Si falla / por qué no está cubierto |
| --- | --- | --- |
| ⬜ UNI-47 | **Nadie comprueba el perfil de un consumidor hasta que su CD se ejecuta** | `validate-contracts.mjs` corre en el framework y no ve los repositorios consumidores, así que CON-13 protege la especificación, no los perfiles reales. Un `profile-check` invocable desde el CI del consumidor —el mismo `resolve.mjs`, sin construir nada— adelantaría el fallo del push a `main` al pull request. Registrado como R-026 |
| ⬜ UNI-14 | **Un reporte presente pero con esquema desconocido no puede dar verde** —en `fromTrivy`, `fromGitleaks` y `fromSarif` | El hueco más serio del catálogo, hoy reducido a tres de los cuatro parsers. `controlsSeen` registra el control **por nombre de fichero**, y esos tres devuelven `[]` ante una forma que no entienden: `fromTrivy` lee `doc.Results[].Vulnerabilities[]`, `fromGitleaks` exige un array, `fromSarif` lee `doc.runs`. Si una herramienta cambia su JSON, el gate ve cero hallazgos, da el control por ejecutado y **pasa**. El diseño *fail-closed* cubre el reporte ausente, no el ilegible. `fromZap` ya no lo hereda: registra el error de configuración y está cubierto por UNI-23, que es exactamente la forma que les falta a los otros tres. El caso: una fixture con `{}` y otra con claves renombradas deben terminar en error de configuración, no en cero hallazgos |
| ⬜ UNI-15 | `validate-contracts.mjs` no tiene pruebas | Es quien decide si el framework es coherente consigo mismo —quince invariantes— y nadie comprueba que **detecte** las violaciones. Hoy solo sabemos que no se queja del repositorio actual |
| ⬜ UNI-16 | `verify-rendered-manifests.py` no tiene pruebas | Se le pasa la salida real de la action y pasa. Nadie comprueba que **rechace** un manifiesto relajado. Mientras no exista, su verde significa «el script corrió», no «el endurecimiento está» |
| ⬜ UNI-17 | `check-tool-pins.py` no tiene pruebas | Compara versiones fijadas con las últimas releases. Un error de comparación semántica deja pines viejos pasando por actuales |
| ⬜ UNI-18 | `validate-yaml.py` no tiene pruebas | El más barato de cubrir: un fichero roto a propósito debe hacerlo salir con código distinto de 0 |

---

## N2 — Contrato

Responde: *¿las piezas encajan entre sí?* No ejecuta los workflows: los lee y comprueba invariantes que
cruzan ficheros. Es el nivel que atrapa lo que ningún linter ve porque cada fichero, por separado, está
bien.

`node scripts/validate-contracts.mjs` — quince invariantes sobre 10 workflows reusables y 9 composites, nombradas con el ID de este catálogo.

| ID | Qué comprueba | Si falla |
| --- | --- | --- |
| ✅ CON-01 | Ningún reusable vive en un subdirectorio de `.github/workflows/` | GitHub los rechaza, y el error sale **en el consumidor**, no aquí |
| ✅ CON-02 | **Cada nombre de artefacto casa con el patrón que consolida el gate** | Ya pasó: el SAST subía su SARIF como `sast-sarif`, que no casa con `*report*`, así que el gate nunca lo recibía y marcaba el control como no ejecutado (D-030). La comprobación va en las dos direcciones: `container-image` **no** debe casar, o el gate se descargaría la imagen entera en cada ejecución |
| ✅ CON-03 | Cada reusable se dispara solo por `workflow_call` | Un `push` añadido por descuido haría que el framework se ejecute a sí mismo |
| ✅ CON-04 | Cada reusable está documentado en `docs/workflows.md` | Añadir un workflow sin documentarlo rompe el build a propósito |
| ✅ CON-05 | Cada job tiene `timeout-minutes` y bloque `permissions` | Un job sin timeout puede colgarse seis horas; uno sin `permissions` hereda los del llamante |
| ✅ CON-06 | Cada composite action tiene README | |
| ✅ CON-07 | Las plantillas de referencia no usan variables que el despliegue no sustituya | Un `${VARIABLE}` sin sustituir llega al clúster como texto literal |
| ✅ CON-08 | Los checks requeridos por la protección de rama existen y corren en `pull_request` | Un check requerido que no existe deja el PR **bloqueado para siempre**, esperando algo que nunca llegará |
| ✅ CON-09 | Toda action de terceros usada por una composite está vigilada por `dependabot.yml` | Hace falta **una entrada por directorio**: `directory: /` no cubre `.github/actions/*` |
| ✅ CON-10 | Una misma action de terceros no convive en dos versiones mayores | Dos mayores conviviendo significa que un bump se aplicó a medias |
| ✅ CON-13 | **La especificación del perfil y lo que el orquestador reenvía no se separan** | Una clave de `SPEC` que nadie reenvía es una promesa del README que no llega a ninguna parte; un valor de forma reenviado sin clave de perfil no se puede expresar, y el consumidor migrado no tiene cómo darlo. Se comprueba en las dos direcciones (D-048) |
| ✅ CON-14 | **El número de referencias `@v1` a composites que la documentación declara es el real** | Ese número es la medida de R-015: cuántas referencias **no** se congelan al fijar un SHA. Cada composite nueva lo incrementa y nadie actualiza los cinco sitios que lo citan, así que se queda corto solo y el riesgo parece menor. Ya pasó: tres documentos decían «trece» y dos «catorce» cuando eran quince |
| ✅ CON-15 | **El catálogo y `validate-contracts.mjs` declaran las mismas comprobaciones** | Es la comprobación que sostiene a las otras dieciséis. Llegó a haber tres formas de contarlas conviviendo —nueve bloques numerados en el código, doce condiciones en su cabecera y doce filas aquí— y ninguna coincidía: CON-13 entró en el código sin llegar al catálogo. Un catálogo que promete una garantía inexistente es peor que no tenerlo, porque se lee como garantía. Se compara en las dos direcciones (D-050) |
| ✅ CON-16 | **Toda clave de configuración que un reusable lee existe en `SPEC`** | Desde D-051 hay tres workflows que resuelven el perfil, y cada lectura es una cadena dentro de una expresión: `['instal-command']` no lo rechaza nadie, ni el YAML ni `workflow_call`. Se resuelve a vacío, y el propio reusable documenta que vacío **omite el paso**: la errata no falla, apaga el lint o las pruebas sin que nada se queje. Comprueba también que un fichero que lee la configuración la resuelva, porque si no es un `fromJSON('')` seguro |
| ✅ CON-17 | **Ninguna `description:` contiene una expresión `${{ ... }}`** | La escribió un fallo real. El manifiesto de `resolve-profile` documentaba su input `inputs-json` con el ejemplo literal de la expresión **dentro de la descripción**, y el runner evalúa las expresiones del manifiesto al cargarlo sin distinguir entre una que hace algo y una que solo se enseña: intentó resolver `inputs` donde ese contexto no existe, el manifiesto no cargó, y con él murió en «Set up job» toda etapa que invoca la composite. Estuvo así desde v1.11.0 y nadie lo vio en cinco días: el YAML es válido, actionlint no entra en las descripciones y las pruebas del motor no cargan manifiestos (D-052) |
| ⬜ CON-11 | Los `inputs` que un reusable declara son los que el consumidor de ejemplo pasa | Hoy un input renombrado se descubre en el run del consumidor. Comparar las claves declaradas con las usadas en `docs/examples/` lo adelantaría a este nivel |
| ⬜ CON-12 | Todo `secrets:` declarado como `required: true` aparece en la documentación | Un secreto obligatorio no documentado da un fallo de autenticación que no dice que falta un secreto |

---

## N3 — Componente

Responde: *¿la pieza hace lo que dice, ejecutándola?* Corre composite actions en un runner de GitHub,
sin Azure y sin clúster.

| ID | Qué comprueba | Cómo se ejecuta | Si falla |
| --- | --- | --- | --- |
| ✅ COM-01 | `k8s-manifests` renderiza con los valores por defecto | Job `Plantillas de Kubernetes` | |
| ✅ COM-02 | `k8s-manifests` renderiza con valores propios y `extra-env` | Mismo job, segunda invocación | Dos invocaciones y no una porque los defaults y la parametrización fallan de formas distintas: un `envsubst` que no sustituye se ve solo con valores propios |
| ✅ COM-03 | **El resultado conserva el endurecimiento**: `runAsNonRoot`, `readOnlyRootFilesystem`, `drop: ["ALL"]`, seccomp y las sondas | `scripts/verify-rendered-manifests.py` sobre la salida real | Es la única definición del Deployment para quien usa `manifests-source: framework` (D-023). Si alguien relaja la plantilla, ningún otro control lo nota: actionlint no mira manifiestos y el gate mira vulnerabilidades |
| ✅ COM-04 | La imagen recién construida **arranca** y no corre como root | `smoke-image: true` en `reusable-docker-build.yml`; comprueba `/health`, `/` y `Config.User` | Va **antes** del escaneo a propósito: una imagen que no arranca es un fallo, no un hallazgo. Antes de D-026 pasaba todos los controles |
| ⬜ COM-05 | `smoke-test` **falla** cuando el servicio está roto | Desplegar a propósito una imagen que no responde y comprobar que el smoke se pone rojo | Nunca se ha visto fallar contra un despliegue roto, que es justo cuando importa. Hoy solo se le ha visto pasar |
| ⬜ COM-06 | `setup-trivy` rechaza un binario con checksum que no cuadra | Fijar un SHA-256 incorrecto y comprobar que aborta | El control existe (D-015) pero nadie ha comprobado que se dispare |
| ⬜ COM-07 | `kubectl-setup` falla con mensaje claro si el namespace no existe | | Hoy el error llega como un fallo de `kubectl` crudo |
| ⬜ COM-08 | `docker-build` rechaza más de una plataforma | El guard existe en el manifiesto; nadie lo ejercita | |

---

## N4 — Integración productor–consumidor

Responde: *¿el consumidor puede invocar esto?* Es el primer nivel donde el framework se ejecuta **como
lo usa otro repositorio**, resolviendo `@v1` o un SHA.

El patrón ya está en uso y está documentado en [`branching.md`](branching.md): rama en el consumidor que
fija su `ci.yml` al SHA del framework, se ejecuta, y la rama **se borra sin mergear** — su contenido es
justo lo que no debe llegar a `main`.

| ID | Qué comprueba | Cómo se ejecuta | Si falla |
| --- | --- | --- | --- |
| ✅ INT-01 | Un bump de action se valida **ejecutándolo**, no leyéndolo | Rama de prueba en el consumidor fijada al SHA del framework (D-038) | Así se validaron `checkout@v7`, `setup-node@v7`, `upload-artifact@v7`, `codeql-action@v4` y `download-artifact@v8` |
| ✅ INT-02 | El gate bloquea de verdad un PR | PR de demostración con un secreto inyectado (P-006) | Resultaron cuatro runs y no dos: borrar el fichero en un commit posterior deja el PR en rojo igual, porque el escaneo lee el rango `base..head` y el secreto sigue en el historial |
| ⚠️ INT-03 | **Fijar el framework a un SHA congela las composite actions** | — | **No se cumple, y está registrado**: las composites se referencian con `@v1` fijo —diecisiete referencias— y `uses:` no admite expresiones (R-015, P-011). Un consumidor que fije un SHA congela los workflows pero no las composites |
| ⬜ INT-04 | Un input renombrado en el productor rompe al consumidor de forma legible | Renombrar un input en una rama y lanzar el consumidor contra ese SHA | Hoy el error es `Invalid workflow file`, sin decir qué input sobra |
| ⬜ INT-05 | Mover el tag `v1` entrega los cambios, y no moverlo no entrega nada | Comprobar que el consumidor recibe lo esperado antes y después de mover el alias | Es la causa de confusión más repetida del repositorio: **mergear a `main` no entrega nada** (R-005, R-010, D-024) |

---

## N5 — Sistema (extremo a extremo)

Responde: *¿la cadena completa funciona contra infraestructura real?* Requiere suscripción, ACR, AKS e
identidad federada. Es el único nivel que ve los fallos que no están en ningún fichero.

| ID | Qué comprueba | Estado | Si falla |
| --- | --- | --- | --- |
| ✅ SIS-01 | Los seis jobs del release, de `prepare` a trazabilidad | Verificado 2026-12-22 y 2026-12-23 | |
| ✅ SIS-02 | La autenticación es solo OIDC, sin credenciales de larga duración | Verificado | Un `AADSTS700213` **no** significa configuración mal puesta: puede ser que GitHub haya cambiado el formato del `subject` (R-021). El prefijo se consulta a `GET /repos/{owner}/{repo}/actions/oidc/customization/sub`, no se deduce |
| ✅ SIS-03 | Se despliega **por digest**, exactamente la imagen escaneada y aprobada | Verificado leyendo el clúster | |
| ✅ SIS-04 | El Environment protegido detiene el run hasta que una persona aprueba | Verificado | Solo funciona en repositorios **públicos** con plan Free/Team |
| ✅ SIS-05 | El smoke remoto responde 200 en `/health` y `/` tras el rollout | Verificado | |
| ✅ SIS-06 | El `apply` de Terraform crea los 11 recursos | Verificado consultando Azure, no el informe de Terraform | Los tres fallos reales: `MissingSubscriptionRegistration` en cuatro namespaces —el error **solo nombra el primero**—, un `CURL_CA_BUNDLE` del entorno local que rompe el TLS del provider, y `upgrade_settings` que Azure rellena y el `plan` propone quitar en bucle (R-012, R-018, D-044) |
| ⚠️ SIS-07 | Reejecutar el CD sobre el mismo commit **no** mueve el tag inmutable | **No se cumple** | `BUILD_DATE` se genera en cada build, así que el mismo commit da otro digest, y el `publish` no comprueba si el tag existe. Además `skip-ci` no omite la reconstrucción pese a decir que sí (R-023, P-015) |
| ⬜ SIS-08 | El despliegue **se revierte solo** cuando el rollout falla | `rollback-on-failure: true` existe y nadie lo ha ejercitado | Es el caso que importa de verdad: rollback automático ante fallo, no el manual |
| ⬜ SIS-09 | Un gate en rojo **impide** la publicación en ACR | Nunca se ha ejercitado en `main` | La demostración de bloqueo (INT-02) fue en PR, no en la ruta de publicación |

---

## N6 — Aceptación

Responde: *¿cumple lo que se pidió?* No prueba código: contrasta cada requisito con su evidencia.

| ID | Requisito | Evidencia | Si falla |
| --- | --- | --- | --- |
| ✅ ACE-01 | `GET /health` devuelve 200 | Pruebas unitarias + smoke de imagen + smoke remoto | |
| ✅ ACE-02 | `GET /` devuelve exactamente `Hola Mibanco Challenge` | Comparación literal en `text/plain`, en tres niveles | Se compara el texto, no el código: un 200 con otro cuerpo es un fallo |
| ✅ ACE-03 | Pruebas unitarias y de integración | 13 + 4 en el consumidor | |
| ✅ ACE-04 | Dockerfile multistage, no root, reproducible | 4 etapas, `USER node`, base fijada por versión | «Reproducible» es cierto para la base y las dependencias, **no para el digest**: `BUILD_DATE` lo cambia (SIS-07) |
| ✅ ACE-05 | CI en PR con lint, build, pruebas, SAST, SCA y secretos | Cinco checks requeridos | |
| ✅ ACE-06 | Gates bloqueantes | `policies/security-policy.yml` + 13 pruebas | |
| ✅ ACE-07 | Demostración de bloqueo intencionado | PR #1 del consumidor, cuatro runs | |
| ✅ ACE-08 | `main` publica imagen inmutable en ACR | Publicación por digest | Con la salvedad de SIS-07 sobre el tag |
| ✅ ACE-09 | OIDC sin credenciales de larga duración | Dos credenciales federadas, cero secretos de cliente | |
| ✅ ACE-10 | Aprobación antes de desplegar | Environment protegido, ejercitado | |
| ✅ ACE-11 | Despliegue en AKS por digest | 2/2 pods leídos del clúster | |
| ✅ ACE-12 | Smoke automático tras el despliegue | | |
| ✅ ACE-13 | Trazabilidad | Anotaciones `mibanco.challenge/*` + job de trazabilidad | `kubectl describe deployment` responde quién desplegó y desde qué run |
| ✅ ACE-14 | Rollback documentado y verificable | Run de rollback del 2026-12-23, revisión 3 → 2 | |
| ⚠️ ACE-15 | Cobertura de controles de seguridad | SAST, SCA, secretos e imagen | **No hay control dinámico.** El smoke responde «¿funciona?», no «¿se puede atacar?» (R-022, P-014) |

---

## N7 — Operación

Responde: *¿se puede operar esto cuando algo va mal?*

| ID | Qué comprueba | Estado | Si falla |
| --- | --- | --- | --- |
| ✅ OPE-01 | El rollback manual revierte a la revisión anterior | Ejercitado 2026-12-23 | Si no hay revisión previa, `kubectl rollout undo` no tiene a dónde ir. Comprobar primero con `kubectl rollout history` |
| ✅ OPE-02 | El rollback pasa por la misma aprobación que el despliegue | Verificado | Volver atrás rompe producción igual que ir hacia delante |
| ✅ OPE-03 | El rollback anota motivo y autor en el Deployment | Verificado | El motivo es obligatorio a propósito: un rollback sin justificación es indistinguible de un accidente seis meses después |
| ✅ OPE-04 | Volver a una revisión concreta con `target-revision` | Usado para restaurar 1.0.1 | Es también la forma correcta de **redesplegar sin reconstruir**, mientras P-015 siga abierto |
| ⬜ OPE-05 | El rollback **falla** si el smoke posterior no pasa | El código existe (`exit 1` tras el smoke) y nadie lo ha ejercitado | Un rollback que deja el servicio roto no es un éxito, y hoy solo se ha visto el camino feliz |
| ⬜ OPE-06 | `target-image-ref` rechaza una referencia por tag | El guard existe; nadie lo ejercita | |
| ⬜ OPE-07 | Deriva de infraestructura: el `plan` sale limpio sobre lo aplicado | | Un `plan` que nunca sale limpio deja de servir para detectar deriva: el ruido permanente entrena a ignorar la señal (D-044) |

---

## Lo que ningún nivel cubre

Decirlo es parte del catálogo. Un hueco escrito es un hueco gestionable; uno implícito se lee como
cobertura.

| Hueco | Por qué no está | Dónde está registrado |
| --- | --- | --- |
| **Control dinámico (DAST): lo que el baseline pasivo no alcanza** | El control existe desde el 2026-12-23 (D-046) y mira la aplicación en ejecución, pero es **pasivo**: observa el tráfico que genera al navegar y no ataca. Siguen sin probarse inyección, autenticación, lógica de negocio y límites de tasa. No es un pentest. Y está **apagado por defecto**: un consumidor que no lo active no tiene control dinámico ninguno | R-022, D-046 |
| **Carga y rendimiento** | No se ha medido nada. `replicas: 2` y los límites de CPU/memoria son valores elegidos, no medidos | — |
| **Resiliencia de nodo** | Con un solo nodo no hay nada que probar: si cae, caen todas las réplicas | R-017 |
| **Comportamiento bajo fallo** | Casi todo lo verificado es el camino feliz. COM-05, SIS-08, SIS-09 y OPE-05 son el mismo hueco visto desde cuatro sitios: **lo que se ha visto pasar no se ha visto fallar** | Anexo A del informe técnico |
| **Recuperación del estado de Terraform** | No hay backend remoto ni prueba de recuperación | — |

## Por dónde empezar si hay que priorizar

1. **UNI-14** — un reporte ilegible dando verde es un fallo de seguridad silencioso, y es el único hueco
   de este catálogo que puede hacer pasar un PR que debía bloquearse. Ya no es trabajo en blanco:
   `fromZap` y UNI-23 son la forma exacta que hay que repetir en los otros tres parsers.
2. **COM-05 / OPE-05** — ver fallar el smoke, en despliegue y en rollback. Son dos fixtures y una imagen
   rota a propósito.
3. **UNI-16** — comprobar que el verificador de manifiestos rechaza un manifiesto relajado; hoy su verde
   solo dice que el script corrió.
4. **EST-09** — barato, y ya ha fallado tres veces.
5. El resto, cuando toque la decisión que lo desbloquee.
