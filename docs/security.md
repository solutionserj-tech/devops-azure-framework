# Estrategia DevSecOps

## 1. Controles y herramientas

| Control | Herramienta | Qué analiza | Productor |
| --- | --- | --- | --- |
| SAST | CodeQL (`security-extended`) | Código fuente | `reusable-sast.yml` |
| SCA | Trivy `fs` | Dependencias declaradas en el lockfile | `reusable-sca.yml` |
| Secret scanning | Gitleaks | Commits introducidos por el PR | `reusable-secrets.yml` |
| Image scanning | Trivy `image` | Paquetes de SO y app dentro de la imagen | `reusable-docker-build.yml` |
| Gate | Motor propio (`actions/security-gate`) | Todos los reportes anteriores | `reusable-security-gates.yml` |

**Principio clave**: los escáneres *no deciden*. Todos se ejecutan con `--exit-code 0` o equivalente
y publican su reporte; la decisión de bloqueo la toma un único componente, el gate, que aplica una
política versionada y excepciones auditables. Así la política se cambia en un sitio y la evidencia
del porqué de cada bloqueo es siempre la misma.

## 2. Política de bloqueo

Definida en [`policies/security-policy.yml`](../policies/security-policy.yml):

| Control | Umbral | Efecto |
| --- | --- | --- |
| Lint / build / tests | cualquier error | Bloquea el PR (`reusable-ci.yml`). |
| Secret scanning | `any` | Cualquier secreto detectado bloquea el PR. |
| SAST | `high` | Hallazgos `security-severity ≥ 7.0` (High/Critical) bloquean. |
| SCA | `high` | Vulnerabilidades `HIGH`/`CRITICAL` bloquean. |
| Image scan | `high` | `HIGH`/`CRITICAL` bloquean publicación y despliegue. |

Además, un control listado en `required_controls` **sin reporte en el run falla el gate**: un control
que no se ejecutó no es un control que pasó. Esto evita que deshabilitar un job silencie el gate.

## 3. Qué significa "hallazgo nuevo"

El reto exige bloquear hallazgos *nuevos*. Cada control resuelve el baseline de forma distinta y
explícita, en vez de usar una única heurística frágil:

| Control | Estrategia de baseline |
| --- | --- |
| Secretos | En `pull_request` se escanea solo el rango `base..head` del PR. Todo lo detectado es nuevo por construcción; no hace falta baseline almacenado. |
| SCA | Trivy con `--ignore-unfixed`: solo vulnerabilidades accionables. Lo preexistente y no corregible se gestiona con excepciones con caducidad, no con una exclusión silenciosa. |
| SAST | CodeQL analiza el árbol del PR. Lo preexistente que no se quiera corregir ahora requiere una excepción con identificador, responsable y fecha de expiración. |
| Imagen | Se escanea cada imagen construida; una imagen nueva nunca hereda una aprobación anterior. |

## 4. Excepciones

Viven en el **repositorio que asume el riesgo** (`.security/exceptions.yml`), nunca en el framework.
Formato:

```yaml
version: 1
exceptions:
  - id: EXC-2026-001
    control: sca                     # sast | sca | secrets | image
    identifier: CVE-0000-00000       # CVE, regla CodeQL o regla Gitleaks
    scope: "ejemplo@1.0.0"           # opcional; limita el alcance
    justification: "Sin fix publicado; el código vulnerable no es alcanzable desde la API."
    owner: "@responsable"
    expires: "2027-03-31"
```

Reglas que el gate **verifica y hace cumplir**:

- Faltar cualquiera de `id`, `control`, `identifier`, `justification`, `owner`, `expires` es un error
  de configuración y **falla el gate**. No se degrada a aviso.
- `expires` superior a `max_age_days` (90) se rechaza: no existen excepciones permanentes.
- Una excepción vencida deja de suprimir y se lista explícitamente en el resumen del job.

Esto es lo que separa una excepción de un bypass: tiene dueño, motivo y fecha de muerte.

## 5. Demostración de bloqueo intencional

> **No se usan credenciales reales, tokens válidos ni secretos de Azure.** El script genera al azar,
> en el momento, un identificador con la forma sintáctica de un AWS Access Key ID (`AKIA` + 16
> caracteres). Nunca fue emitido, no lleva *secret key* asociada y no da acceso a nada.
>
> **Por qué no se usa la clave de ejemplo de la documentación de AWS** (`AKIAIOSFODNN7EXAMPLE`):
> Gitleaks la tiene en su *allowlist* por defecto. Verificado contra `gitleaks v8.21.2`, un PR con esa
> cadena sale **limpio** y la demostración daría una falsa confianza — justo el error que una
> demostración de bloqueo no puede cometer.

1. Crear la rama de demostración en el repositorio consumidor:
   ```bash
   git switch -c demo/security-gate-block
   ./scripts/demo-security-gate.sh add     # inyecta la cadena de prueba
   git commit -am "demo: secreto ficticio para demostrar el bloqueo del gate"
   git push -u origin demo/security-gate-block
   gh pr create --fill --base main
   ```
2. Verificar en el PR que:
   - el job `secrets` reporta 1 hallazgo (`scan-status=findings`);
   - el job `gates` termina en **rojo** con `::error::[secrets] CRITICAL ...`;
   - el merge queda bloqueado porque `gates` es un *required status check*;
   - **no** se dispara ninguna publicación: `cd.yml` solo corre en `push` a `main`.
3. Limpiar y demostrar la ejecución correcta sobre el mismo PR:
   ```bash
   ./scripts/demo-security-gate.sh remove
   git commit -am "demo: retirar el secreto ficticio"
   git push
   ```
4. Comprobar que `gates` pasa a verde con `blocking-count=0`.
5. Guardar como evidencia el enlace al PR y a **ambas** ejecuciones del gate, y el artefacto
   `security-gate-report` de cada una.

El punto que demuestra el procedimiento no es que Gitleaks encuentre la cadena, sino que **el gate
convierte el hallazgo en un merge bloqueado** y que el mismo PR vuelve a verde al corregirlo.

### Verificación local del procedimiento

El flujo completo se reproduce sin GitHub, lo que permite validar el gate antes de abrir el PR:

```bash
# En mibanco-challenge-api
./scripts/demo-security-gate.sh add
docker run --rm -v "$PWD:/repo" zricethezav/gitleaks:v8.21.2 \
  detect --source /repo --no-git --redact --exit-code 0 --no-banner \
  --report-format json --report-path /repo/.artifacts/reports/secrets-report/gitleaks-report.json
# …y ejecutar gate.mjs con POLICY_JSON/EXCEPTIONS_JSON sobre .artifacts/reports
```

Resultado comprobado con el secreto presente: `### Security gate — FAIL`, una anotación
`::error::[secrets] CRITICAL aws-access-token …` y **código de salida 1**.
Tras `remove`: `### Security gate — PASS` y código de salida 0.

## 6. Identidad y secretos

- Autenticación a Azure por **OIDC** (`azure/login` con `client-id`/`tenant-id`/`subscription-id`);
  no se almacenan client secrets de larga duración.
- `id-token: write` se concede **solo** en los jobs que federan contra Azure
  (`reusable-acr-publish.yml`, `reusable-aks-deploy.yml`, `reusable-aks-rollback.yml`).
  Todos los demás jobs se quedan en `contents: read`.
- Los `secrets` se declaran job a job en el `workflow_call`; nunca se usa `secrets: inherit`.
- `persist-credentials: false` en cada `actions/checkout`, para que el token no quede en `.git/config`.
- Ningún script usa `set -x`, y los comandos configurables por el consumidor se ejecutan vía variable
  de entorno (`bash -c "$CMD"`) en lugar de interpolarse en el YAML, lo que evita inyección de shell
  desde un input.
- Gitleaks corre con `--redact`: el valor del secreto nunca llega al log ni al artefacto.

## 7. Versiones fijadas

| Componente | Versión | Verificación |
| --- | --- | --- |
| Trivy | `0.77.0` | Checksum SHA-256 de la release oficial antes de descomprimir. |
| Gitleaks | `v8.21.2` | Imagen de contenedor fijada por tag de versión. **Retenida**, ver abajo. |
| CodeQL | `github/codeql-action@v4` | Acción oficial de GitHub. |
| `yq` | `v4.55.1` | Solo si no viene preinstalado en el runner. |
| kubectl | `v1.31.3` | **Retenida**, ver abajo. |
| TFLint | `0.66.0` | Checksum SHA-256 de la release oficial antes de descomprimir. Solo en la CI propia. |
| Checkov | `3.4.15` | `pip install checkov==<versión>`. Solo en la CI propia. |
| Acciones oficiales | `checkout@v7`, `setup-node@v7`, `upload-artifact@v7`, `download-artifact@v8` | Tag mayor. No comparten número: cada una va por el suyo. |

Dependabot no ve estos números: no están en un `uses:`, sino dentro de cadenas de texto. Por eso
`tool-pins-check.yml` los compara cada lunes con la última release, con `scripts/check-tool-pins.py`.

> Dependabot tampoco ve las **composite actions** con un solo `directory: /`: su manifiesto vive en
> `.github/actions/<nombre>/action.yml`, fuera de `.github/workflows/`, y hace falta una entrada por
> directorio. `dependabot.yml` las lleva todas, y `validate-contracts.mjs` falla si se añade una
> composite con una action de terceros y se olvida su entrada (D-036).

> **Checkov se vigila por `minor`, no por parche.** Publica una release cada cuatro o cinco días
> —medido sobre sus diez últimas: 41 días—, así que compararla por parche pondría el aviso semanal
> en rojo de forma permanente, y un check que está siempre rojo deja de significar nada. Lo que se
> acepta a cambio es que el pin de parche se quede atrás unas semanas y se pierdan comprobaciones
> nuevas; no rompe nada, porque `pip` falla alto y claro si la versión no existe. La `minor` sí se
> vigila, que es cuando cambian las comprobaciones (`PRECISION` en `scripts/check-tool-pins.py`).

### Pines retenidos a propósito

Dos no están al día, y no es un descuido. El chequeo los trata aparte: no cuentan como problema
mientras el motivo siga vigente, pero vuelven a avisar en cuanto upstream publique algo posterior a
lo que se revisó, o venza la fecha. Es el mismo diseño que las excepciones de
`.security/exceptions.yml`: motivo explícito y caducidad, para que una decisión razonada no se
convierta en permanente por inercia ni deje el aviso semanal en rojo hasta que nadie lo lea.

| Herramienta | Fijada | Última | Por qué se retiene | Revisar antes de |
| --- | --- | --- | --- | --- |
| Gitleaks | `8.21.2` | `8.30.1` | No es un bump, es una migración de CLI: el subcomando `detect` ya no existe, y la detección de claves `AKIA…` cambia (R-014). | 2027-03-31 |
| kubectl | `1.31.3` | `1.38.0` | Tiene que quedar dentro de una versión menor del servidor de AKS, que todavía no se conoce (P-007). | 2027-03-31 |

Subirlos no es editar el número: hay que reescribir la invocación —`gitleaks git <ruta>` en lugar de
`gitleaks detect --source <ruta>`— y comprobar qué reglas cambiaron. El esquema del informe JSON sí
es idéntico entre ambas versiones, así que esa parte no afecta al gate.

Para control estricto de cadena de suministro, los consumidores pueden fijar el framework a un SHA
de commit en lugar de `@v1`. **Eso fija los workflows reusables, pero no las composite actions**, que
dentro de los workflows se referencian con `@v1` y seguirían llegando desde el tag móvil. El alcance
exacto, con la comprobación que lo demuestra, está en
[`branching.md`](branching.md#qué-fija-realmente-un-sha-y-qué-no) (R-015).
