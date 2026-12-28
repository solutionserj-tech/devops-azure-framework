# Contratos de workflows y acciones

## 0. Convención de nombres y ubicación

GitHub Actions exige que **todo reusable workflow viva en el nivel superior de `.github/workflows/`**;
los subdirectorios producen `invalid value workflow reference: workflows must be defined at the top
level of the .github/workflows/ directory`. La agrupación por dominio que plantea el plan se conserva
mediante el prefijo del nombre de archivo:

| Dominio del plan | Archivo real |
| --- | --- |
| `ci/` | `reusable-ci.yml` |
| `security/` | `reusable-sast.yml`, `reusable-sca.yml`, `reusable-secrets.yml`, `reusable-security-gates.yml` |
| `build/` | `reusable-docker-build.yml` |
| `registry/` | `reusable-acr-publish.yml` |
| `deployment/` | `reusable-aks-deploy.yml` |
| `rollback/` | `reusable-aks-rollback.yml` |
| `cd/` | `reusable-release.yml` |

Referencia de consumo:
`solutionserj-tech/devops-azure-framework/.github/workflows/<archivo>@v1`

Reglas transversales de todo productor:

- `on: workflow_call` exclusivamente (ningún productor se dispara solo).
- `permissions` declarados por job, con el mínimo necesario; `id-token: write` solo donde hay OIDC.
- `timeout-minutes` explícito en cada job.
- `runs-on` parametrizable (`inputs.runs-on`, por defecto `ubuntu-latest`).
- Ningún secreto se imprime; los comandos que los usan no corren con `set -x`.
- Cada job escribe un bloque en `$GITHUB_STEP_SUMMARY` como evidencia.

---

## 1. `reusable-ci.yml`

Checkout, setup del runtime, instalación, lint, build, pruebas unitarias e integración, cobertura.

| Input | Tipo | Req. | Default | Descripción |
| --- | --- | --- | --- | --- |
| `profile` | string | no | `''` | Ruta del perfil declarativo del consumidor. Vacío conserva el comportamiento anterior y todo sale de los inputs de abajo. Declarado, el perfil manda clave a clave. |
| `runtime` | string | no | `node` | Runtime del proyecto: `node` o `python`. Decide el composite de setup y el formato de cobertura esperado. |
| `runtime-version` | string | no | `22` | Versión del runtime. Con `python`, algo como `3.12`. |
| `working-directory` | string | no | `.` | Raíz del proyecto dentro del repo. |
| `cache-dependency-path` | string | no | `''` | Fichero de dependencias usado como clave de caché. Necesario con `python` si `requirements.txt` no está en la raíz. |
| `install-command` | string | no | `npm ci` | Instalación determinista de dependencias. |
| `lint-command` | string | no | `npm run lint` | Lint/estilo. Vacío = omitir. |
| `build-command` | string | no | `npm run build` | Compilación. Vacío = omitir. |
| `test-unit-command` | string | no | `npm run test:unit` | Pruebas unitarias. |
| `test-integration-command` | string | no | `npm run test:integration` | Pruebas de integración. |
| `typecheck-command` | string | no | `""` | Verificación de tipos. Vacío = omitir. |
| `coverage-command` | string | no | `npm run test:coverage` | Genera el reporte de cobertura; solo corre si `min-coverage > 0`. |
| `upload-coverage` | boolean | no | `true` | Publicar `coverage/` como artefacto. |
| `min-coverage` | number | no | `0` | Umbral de líneas %. `0` desactiva la verificación. |
| `coverage-path` | string | no | `coverage/coverage-summary.json` | Resumen de cobertura relativo a `working-directory`. Se aceptan dos formatos: `total.lines.pct` (Istanbul) y `totals.percent_covered` (coverage.py). Cualquier otro para el job con un mensaje que lo dice. |
| `runs-on` | string | no | `ubuntu-latest` | Runner. |
| `timeout-minutes` | number | no | `15` | Timeout del job. |

| Output | Descripción |
| --- | --- |
| `build-status` | `success` \| `failure`. |
| `test-summary` | Línea legible con resultado de unit/integration. |
| `coverage-pct` | Porcentaje de líneas cubiertas. |

Secrets: ninguno. Permissions: `contents: read`.

### Elegir runtime

`runtime` solo decide **dos** cosas: qué composite de setup se ejecuta y qué formato de cobertura se
espera. Las seis etapas —lint, typecheck, build, unit, integration, coverage— son comandos que aporta
el consumidor, así que no dependen de esa elección.

Un proyecto Python con pip se configura así:

```yaml
runtime: python
runtime-version: '3.12'
install-command: 'pip install -r requirements.txt -r requirements-dev.txt'
lint-command: 'ruff check . && ruff format --check .'
typecheck-command: 'mypy src'
build-command: 'python -m compileall -q src'
test-unit-command: 'pytest tests/unit -q'
test-integration-command: 'pytest tests/integration -q'
coverage-command: 'pytest --cov=src --cov-report=json:coverage/coverage.json tests'
coverage-path: 'coverage/coverage.json'
```

Python no tiene etapa de compilación, pero `compileall` no es relleno: recorre todos los módulos y
falla ante un error de sintaxis en uno que ninguna prueba importe. Dejar `build-command` vacío también
es válido y omite el paso.

---

## 2. `reusable-sast.yml`

Análisis estático con CodeQL. Produce SARIF como artefacto **siempre**, y lo sube a Code Scanning solo
si el plan lo permite (`upload-sarif`). El gate no depende de la API de Code Scanning: lee el SARIF.

| Input | Tipo | Req. | Default | Descripción |
| --- | --- | --- | --- | --- |
| `language` | string | no | `javascript-typescript` | Lenguaje CodeQL. |
| `source-path` | string | no | `.` | Raíz del análisis. |
| `build-mode` | string | no | `none` | `none` \| `autobuild` \| `manual`. |
| `runtime-version` | string | no | `22` | Node para `autobuild`/`manual`. |
| `queries` | string | no | `security-extended` | Suite de consultas. |
| `config-file` | string | no | `""` | Ruta a config CodeQL opcional. |
| `upload-sarif` | boolean | no | `true` | Subir a Code Scanning (requiere GHAS en repos privados). |
| `artifact-name` | string | no | `sast-report` | Nombre del artefacto. Tiene que casar con `artifacts-pattern` del gate (`*report*`), o el gate no lo ve y trata el SAST como control no ejecutado. |
| `runs-on` / `timeout-minutes` | string/number | no | `ubuntu-latest` / `20` | |

| Output | Descripción |
| --- | --- |
| `sarif-artifact` | Nombre del artefacto con el SARIF. |
| `findings-count` | Total de hallazgos del SARIF. |

Secrets: ninguno. Permissions: `contents: read`, `security-events: write`, `actions: read`.

---

## 3. `reusable-sca.yml`

Análisis de dependencias con Trivy en modo `fs`. Emite JSON (para el gate) y SARIF (para Code Scanning).

| Input | Tipo | Req. | Default | Descripción |
| --- | --- | --- | --- | --- |
| `scan-path` | string | no | `.` | Ruta a escanear. |
| `severity-threshold` | string | no | `CRITICAL,HIGH,MEDIUM` | Severidades reportadas. El bloqueo lo decide el gate, no este umbral. |
| `ignore-unfixed` | boolean | no | `true` | Omitir vulnerabilidades sin fix disponible. |
| `include-dev-dependencies` | boolean | no | `false` | Incluir dependencias de desarrollo. |
| `trivy-version` | string | no | `0.77.0` | Versión fijada de Trivy (checksum verificado). |
| `smoke-image` | boolean | no | `false` | Arranca la imagen y comprueba `/health`, `/` y que no corre como root, **antes** del escaneo. |
| `smoke-container-port` | string | no | `3000` | Puerto del contenedor durante el smoke. |
| `smoke-host-port` | string | no | `3080` | Puerto local al que se publica. |
| `smoke-health-path` / `smoke-root-path` | string | no | `/health` / `/` | Rutas comprobadas. |
| `smoke-expected-body` | string | no | vacío | Texto que debe contener la raíz. Vacío omite la comprobación. |
| `smoke-retries` | number | no | `15` | Intentos de arranque. |
| `smoke-env` | string | no | vacío | Variables de entorno del contenedor, `CLAVE=valor` por línea. |
| `upload-sarif` | boolean | no | `true` | Subir SARIF a Code Scanning. |
| `artifact-name` | string | no | `sca-report` | Nombre del artefacto. |
| `runs-on` / `timeout-minutes` | string/number | no | `ubuntu-latest` / `15` | |

| Output | Descripción |
| --- | --- |
| `report-artifact` | Nombre del artefacto (`trivy-sca.json` + `trivy-sca.sarif`). |
| `findings-count` | Vulnerabilidades por encima del umbral. |

Secrets: ninguno. Permissions: `contents: read`, `security-events: write`.

---

## 4. `reusable-secrets.yml`

Detección de secretos con Gitleaks ejecutado como contenedor fijado por versión (sin dependencia de
licencia organizacional). En PR escanea **solo el rango de commits del PR**, de modo que todo hallazgo
es por definición nuevo.

| Input | Tipo | Req. | Default | Descripción |
| --- | --- | --- | --- | --- |
| `scan-mode` | string | no | `auto` | `auto` (diff en PR, full en push) \| `diff` \| `full`. |
| `scan-path` | string | no | `.` | Ruta base. |
| `config-path` | string | no | `""` | `.gitleaks.toml` del consumidor; vacío usa la config por defecto. |
| `gitleaks-version` | string | no | `8.21.2` | Versión fijada. |
| `redact` | boolean | no | `true` | Redacta el valor del secreto en el log y el reporte. |
| `artifact-name` | string | no | `secrets-report` | Nombre del artefacto. |
| `runs-on` / `timeout-minutes` | string/number | no | `ubuntu-latest` / `10` | |

| Output | Descripción |
| --- | --- |
| `scan-status` | `clean` \| `findings`. |
| `findings-count` | Nº de secretos detectados. |
| `report-artifact` | Artefacto con `gitleaks-report.json` (redactado). |

Secrets: ninguno. Permissions: `contents: read`.

---

## 5. `reusable-security-gates.yml`

Consolida los reportes del run, aplica `policies/security-policy.yml` del framework, resta las
excepciones vigentes del consumidor y decide bloqueo. Es el único check que debe exigirse como
*required status check* en la protección de `main`.

| Input | Tipo | Req. | Default | Descripción |
| --- | --- | --- | --- | --- |
| `profile` | string | no | `""` | Ruta del perfil declarativo. Declarado, `exceptions-path` sale de él. |
| `policy-path` | string | no | `""` | Política alternativa en el consumidor. Vacío = política del framework. |
| `exceptions-path` | string | no | `.security/exceptions.yml` | Excepciones del consumidor (opcional si no existe). |
| `fail-on` | string | no | `""` | Sobreescribe la severidad mínima de bloqueo de la política. |
| `artifacts-pattern` | string | no | `*report*` | Patrón de artefactos del run a consolidar. |
| `fail-build` | boolean | no | `true` | Hacer fallar el job ante hallazgos bloqueantes. |
| `artifact-name` | string | no | `security-gate-report` | Artefacto con `gate-report.json` y `gate-summary.md`. |
| `ci-status` / `sast-status` / `sca-status` / `secrets-status` | string | no | `""` | Resultado de los jobs previos, para reflejarlo en el resumen. |
| `runs-on` / `timeout-minutes` | string/number | no | `ubuntu-latest` / `10` | |

| Output | Descripción |
| --- | --- |
| `gate-status` | `pass` \| `fail`. |
| `blocking-count` | Hallazgos bloqueantes tras aplicar excepciones. |
| `summary` | Resumen de una línea por control. |

Secrets: ninguno. Permissions: `contents: read`, `actions: read`.

---

## 6. `reusable-docker-build.yml`

Construye la imagen **una sola vez**, la exporta a tar OCI, la escanea con Trivy y aplica el gate de
imagen. No publica nada. El tar viaja como artefacto para que la publicación no reconstruya.

| Input | Tipo | Req. | Default | Descripción |
| --- | --- | --- | --- | --- |
| `context` | string | no | `.` | Contexto de build. |
| `dockerfile` | string | no | `Dockerfile` | Ruta del Dockerfile. |
| `image-name` | string | **sí** | — | Repositorio de la imagen, p.ej. `mibanco-api`. |
| `image-tag` | string | **sí** | — | Tag inmutable; se espera el commit SHA. |
| `build-args` | string | no | `""` | `KEY=VALUE` multilínea. |
| `platforms` | string | no | `linux/amd64` | Plataformas de build. |
| `scan-severity` | string | no | `CRITICAL,HIGH` | Severidades que evalúa el gate de imagen. |
| `ignore-unfixed` | boolean | no | `true` | Omitir sin fix. |
| `fail-on-findings` | boolean | no | `true` | Bloquear publicación ante hallazgos. |
| `dast` | boolean | no | `false` | Escaneo dinámico con el baseline pasivo de OWASP ZAP contra la imagen, **antes** de publicarla. |
| `zap-version` | string | no | `2.17.1` | Versión fijada de la imagen de ZAP; vigilada por `check-tool-pins.py`. |
| `dast-spider-minutes` | string | no | `1` | Minutos que ZAP dedica a recorrer la aplicación antes de evaluar. |
| `artifact-name` | string | no | `container-image` | Artefacto con el tar + metadatos. |
| `artifact-retention-days` | number | no | `5` | Retención del artefacto. |
| `runs-on` / `timeout-minutes` | string/number | no | `ubuntu-latest` / `25` | |

| Output | Descripción |
| --- | --- |
| `image-ref` | `<image-name>:<image-tag>` local. |
| `image-artifact` | Nombre del artefacto con `image.tar`. |
| `local-digest` | Digest del manifiesto local (`sha256:…`). |
| `scan-status` | `pass` \| `fail`. |
| `findings-count` | Hallazgos por encima del umbral. |

Secrets: ninguno. Permissions: `contents: read`.

### DAST

Con `dast: true` se levanta la imagen en una red de Docker propia y se ejecuta el **baseline pasivo**
de OWASP ZAP contra ella. Reutiliza `smoke-container-port`, `smoke-health-path`, `smoke-retries` y
`smoke-env` para arrancarla: no hay inputs nuevos de arranque.

```yaml
dast: true
smoke-container-port: '8080'
smoke-health-path: /health
```

Tres decisiones que conviene conocer antes de activarlo:

**Corre aquí y no después del despliegue.** En este punto la imagen todavía no se ha publicado, así
que un hallazgo puede impedir que salga. Un escaneo contra el servicio ya desplegado solo avisaría de
algo que ya está vivo.

**ZAP no decide.** Se ejecuta con `-I`, así que sale con 0 pase lo que pase; el umbral lo aplica el
gate, igual que con Trivy, CodeQL y Gitleaks. El informe se escribe en `reports/image-scan/` para que
lo recojan el gate y el artefacto que ya existen — ni gate ni artefacto nuevos.

**El umbral de `dast` es `low`, y el número sale de medirlo.** ZAP clasifica por `riskcode` —3 High,
2 Medium, 1 Low, 0 Informational— y **no tiene Critical**. Ejecutado el baseline contra la imagen real
del consumidor de Python (ZAP 2.17.1, 2026-12-23), los tres hallazgos fueron riskcode **1, 1 y 0**:
`X-Content-Type-Options` ausente, `Cross-Origin-Resource-Policy` ausente y contenido cacheable. **Ni
un solo Medium.** Con el umbral en `medium` el gate habría pasado con los tres delante. A cambio, en
una aplicación más grande `low` será ruidoso: para eso están las excepciones con caducidad.

Está **desactivado por defecto** justamente por eso: activarlo en un consumidor que ya existe lo hace
fallar de golpe, porque lo primero que ZAP encuentra en cualquier servicio sin endurecer son las
cabeceras de seguridad que le faltan. Eso no es un falso positivo; es trabajo pendiente.

Lo que este control **no** hace: no prueba autenticación, inyección, lógica de negocio ni límites de
tasa, porque el baseline es pasivo. No es un pentest.

---

## 7. `reusable-acr-publish.yml`

Autentica con OIDC, carga el tar producido en el paso anterior y publica en ACR. Devuelve el digest
real del registro, que es la referencia que se despliega.

| Input | Tipo | Req. | Default | Descripción |
| --- | --- | --- | --- | --- |
| `acr-name` | string | **sí** | — | Nombre corto del ACR (sin `.azurecr.io`). |
| `image-name` | string | **sí** | — | Repositorio destino. |
| `image-tag` | string | **sí** | — | Tag inmutable (commit SHA). |
| `additional-tags` | string | no | `""` | Tags extra separados por coma (nunca sustituyen al SHA). |
| `image-artifact` | string | no | `container-image` | Artefacto con `image.tar`. |
| `runs-on` / `timeout-minutes` | string/number | no | `ubuntu-latest` / `20` | |

| Secret | Req. | Descripción |
| --- | --- | --- |
| `AZURE_CLIENT_ID` | sí | App registration federada con el repo. |
| `AZURE_TENANT_ID` | sí | Tenant de Entra ID. |
| `AZURE_SUBSCRIPTION_ID` | sí | Suscripción del ACR. |

| Output | Descripción |
| --- | --- |
| `registry-image` | `<acr>.azurecr.io/<image-name>:<tag>`. |
| `image-digest` | `sha256:…` devuelto por el registro. |
| `image-ref` | `<acr>.azurecr.io/<image-name>@sha256:…` ← **lo que se despliega**. |

Permissions: `contents: read`, `id-token: write`, `actions: read`.

---

## 8. `reusable-aks-deploy.yml`

Declara el `environment` protegido (frontera de aprobación), despliega **por digest**, espera el
rollout, ejecuta smoke tests y, ante fallo, hace rollback automático y re-verifica.

| Input | Tipo | Req. | Default | Descripción |
| --- | --- | --- | --- | --- |
| `environment` | string | **sí** | — | GitHub Environment del consumidor con *required reviewers*. |
| `aks-cluster` | string | **sí** | — | Nombre del clúster. |
| `resource-group` | string | **sí** | — | Resource group del clúster. |
| `namespace` | string | **sí** | — | Namespace destino. |
| `deployment-name` | string | **sí** | — | Deployment a actualizar. |
| `container-name` | string | no | `""` | Contenedor dentro del pod; vacío = mismo nombre que el Deployment. |
| `image-ref` | string | **sí** | — | Referencia por digest `registry/repo@sha256:…`. |
| `manifests-source` | string | no | `repo` | De dónde salen los manifiestos: `repo`, `framework` o `none`. |
| `manifests-path` | string | no | `k8s` | Manifiestos del consumidor, solo con `manifests-source: repo`. |
| `app-name` | string | no | `deployment-name` | Nombre de la aplicación, solo con `manifests-source: framework`. |
| `container-port` | string | no | `3000` | Puerto del contenedor (`framework`). |
| `replicas` | string | no | `2` | Réplicas del Deployment (`framework`). |
| `cpu-request` / `memory-request` | string | no | `50m` / `96Mi` | Peticiones de recursos (`framework`). |
| `cpu-limit` / `memory-limit` | string | no | `500m` / `256Mi` | Límites de recursos (`framework`). |
| `grace-period` | string | no | `30` | Segundos de apagado ordenado (`framework`). |
| `component` / `part-of` | string | no | `api` / `app-name` | Etiquetas estándar (`framework`). |
| `extra-env` | string | no | vacío | Variables propias, `CLAVE=valor` por línea (`framework`). |
| `health-path` | string | no | `/health` | Ruta de readiness para el smoke test. |
| `root-path` | string | no | `/` | Ruta raíz para el smoke test. |
| `expected-root-body` | string | no | `Hola Mibanco Challenge` | Texto esperado en `GET /`. |
| `service-name` | string | no | `""` | Service para el port-forward; vacío = `deployment/<deployment-name>`. |
| `service-port` | number | no | `80` | Puerto del Service. |
| `public-path` | string | no | `''` | Path por el que la aplicación responde cuando se publica, p.ej. `/node`. Lo declara el **perfil**: es forma. Vacío no publica nada. Si se declara, `health-path` y `root-path` tienen que colgar de él. |
| `public-host` | string | no | `''` | Host público. Es **coordenada**: sale de `vars` del repositorio, no del perfil. Vacío no publica nada. |
| `ingress-class` | string | no | `''` | `ingressClassName` del controlador que publica el host. |

> **Las dos mitades hacen falta.** Con host y path se renderiza un `Ingress` estándar y se aplica
> con el resto; con una sola, o con ninguna, no se escribe ningún `Ingress` y el `Service` se queda
> `ClusterIP`. No exponer nada sigue siendo el comportamiento por defecto, y lo comprueba
> `framework-checks.yml` en los dos sentidos (D-057).

> **Nadie reescribe la ruta.** Ni el `Ingress` que renderiza el framework, ni el operador que lo
> traduce en un túnel: lo que el cliente pide es lo que llega al contenedor. Así que declarar
> `public-path: /node` significa que la aplicación **sirve** bajo `/node`, y `health-path` y
> `root-path` tienen que colgar de ahí. Si no cuelgan, `resolve-profile` falla antes de construir
> nada: el caso contrario —sonda verde contra `/health` y 404 en público— no lo detecta ningún otro
> control, porque el `rollout` termina sano (D-059).
| `rollout-timeout` | string | no | `180s` | Timeout de `kubectl rollout status`. |
| `smoke-retries` | number | no | `5` | Reintentos del smoke test (fallo transitorio de port-forward). |
| `rollback-on-failure` | boolean | no | `true` | Rollback automático si el rollout o el smoke test fallan. |
| `kubectl-version` | string | no | `v1.31.3` | Versión de kubectl. |
| `runs-on` / `timeout-minutes` | string/number | no | `ubuntu-latest` / `30` | |

Secrets: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` (requeridos).

| Output | Descripción |
| --- | --- |
| `rollout-status` | `success` \| `rolled-back` \| `failure`. |
| `previous-revision` | Revisión del Deployment antes del cambio. |
| `deployed-revision` | Revisión resultante. |
| `smoke-status` | `pass` \| `fail`. |

Permissions: `contents: read`, `id-token: write`.

---

## 9. `reusable-aks-rollback.yml`

Rollback manual y explícito. Acepta revisión objetivo o digest anterior; valida que el Deployment
existe, registra el origen y destino y re-ejecuta el smoke test.

| Input | Tipo | Req. | Default | Descripción |
| --- | --- | --- | --- | --- |
| `environment` | string | **sí** | — | Environment protegido (el rollback también se aprueba). |
| `aks-cluster` / `resource-group` / `namespace` / `deployment-name` | string | **sí** | — | Identificación del destino. |
| `container-name` | string | no | `""` | Contenedor a revertir cuando se usa `target-image-digest`. |
| `target-revision` | string | no | `""` | Revisión de `kubectl rollout history`. Vacío + sin digest = revisión anterior. |
| `target-image-ref` | string | no | `""` | Imagen anterior por digest; tiene prioridad sobre `target-revision`. |
| `reason` | string | **sí** | — | Justificación registrada en la evidencia. |
| `health-path` / `root-path` / `expected-root-body` / `service-name` / `service-port` | — | no | iguales a deploy | Smoke test posterior. |
| `rollout-timeout` | string | no | `180s` | |
| `kubectl-version` / `runs-on` / `timeout-minutes` | — | no | | |

Secrets: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`.

| Output | Descripción |
| --- | --- |
| `rollback-status` | `success` \| `failure`. |
| `from-revision` / `to-revision` | Trazabilidad del cambio. |

Permissions: `contents: read`, `id-token: write`.

---

## 10. `reusable-release.yml`

Orquestador de `main`: CI → build+scan de imagen → publicación en ACR → aprobación → despliegue.
No duplica lógica; encadena los productores anteriores y propaga outputs.

Inputs: unión de los inputs de `reusable-ci.yml`, `reusable-docker-build.yml`,
`reusable-acr-publish.yml` y `reusable-aks-deploy.yml`, más:

| Input | Tipo | Req. | Default | Descripción |
| --- | --- | --- | --- | --- |
| `profile` | string | no | `''` | Ruta del perfil declarativo del consumidor. Vacío conserva el comportamiento anterior. |
| `skip-ci` | boolean | no | `false` | Omitir la reconstrucción/pruebas (solo para re-despliegues). |

### El perfil declarativo

Los 48 inputs que describen **la forma de la aplicación** —cómo se construye, qué expone, qué
recursos pide, qué comprobaciones pasa— pueden venir de un fichero del repositorio consumidor en
lugar del `with:`:

```yaml
    with:
      profile: .github/framework.yml
      skip-ci: ${{ inputs.skip-ci == true }}
      acr-name: ${{ vars.ACR_NAME }}
      environment: ${{ vars.DEPLOY_ENVIRONMENT }}
      aks-cluster: ${{ vars.AKS_CLUSTER }}
      resource-group: ${{ vars.AKS_RESOURCE_GROUP }}
      namespace: ${{ vars.AKS_NAMESPACE }}
      deployment-name: mibanco-api
```

Medido sobre los dos consumidores, no sobre uno:

| Consumidor | Inputs a mano | `cd.yml` | Claves en el perfil |
| --- | --- | --- | --- |
| `mibanco-challenge-api` (Node) | 36 → **8** | 112 → **59** líneas | 29 |
| `mibanco-challenge-api-py` (Python) | 44 → **8** | 117 → **64** líneas | 37 |

Los dos acaban en 8 porque lo que queda no es un resto arbitrario, sino exactamente las coordenadas
de despliegue. Que el perfil de Python sea más largo tampoco es casualidad: el framework no asume
una cadena de herramientas de Python, así que ese consumidor declara los siete comandos que en Node
salen por defecto. Esa diferencia mide cuánto del runtime de Python es de verdad del framework.

En los dos casos la configuración resultante es **idéntica en las 58 claves**, comprobada
resolviendo las dos vías y comparándolas clave a clave, no por inspección.

#### También en el pull request

El perfil no es solo del CD. `reusable-ci.yml` y `reusable-security-gates.yml` aceptan `profile` y
lo resuelven con la misma composite, así que el `ci.yml` del consumidor queda así:

```yaml
  ci:
    uses: solutionserj-tech/devops-azure-framework/.github/workflows/reusable-ci.yml@v1
    with:
      profile: .github/framework.yml
      timeout-minutes: 15
```

Esto no se hizo por brevedad —en el consumidor de Node el fichero incluso crece una línea— sino
porque **doce valores vivían dos veces en el mismo repositorio**: el runtime, su versión, los siete
comandos, la ruta de cobertura, el umbral y la ruta de excepciones estaban en el perfil *y* en el
`with:` de `ci.yml`, con las cadenas copiadas y nada que las mantuviera en sintonía. Cambiar
`pytest tests/unit` en uno y no en el otro dejaba el PR probando una cosa y el despliegue
construyendo otra, los dos en verde (D-051).

| Consumidor | Inputs a mano en `ci.yml` | `ci.yml` |
| --- | --- | --- |
| `mibanco-challenge-api` (Node) | 40 → **29** | 94 → 95 líneas |
| `mibanco-challenge-api-py` (Python) | 40 → **29** | 105 → 98 líneas |

Los 29 que quedan son los de SAST, SCA y secretos, que **no** estaban duplicados y no pueden entrar
en el perfil sin romper CON-13: el orquestador no encadena esos tres controles, así que no hay nada
que reenvíe sus claves. Queda abierto en P-021.

La resolución vive en un job aparte **dentro** de `reusable-ci.yml`, no en el del consumidor, y el
motivo no es estético. `config = { ...inputs }` solo sobrescribe lo que el perfil declara, de modo
que un `prepare` en el consumidor —cuyo `inputs-json` estaría vacío— resolvería a vacío toda clave
que el perfil no diga, y vacío **omite el paso**. El perfil de Node no declara `install`, `lint`,
`build` ni las pruebas, así que ese camino habría apagado esos pasos en silencio. Resuelto dentro
del reusable, lo que el perfil no diga cae a los defaults del propio workflow y se sigue
ejecutando: degrada hacia lo seguro. La contrapartida, que conviene saber: tras esto el repositorio
del consumidor de Node ya no menciona `npm run lint` en ningún sitio —sale del default documentado
aquí—, igual que ya ocurría en su ruta de CD.

El motivo no es la longitud. `workflow_call` solo comprueba tipo y obligatoriedad, nunca coherencia:
un `replicas: 0`, un `health-path` sin barra inicial o un `cpu-request` mayor que el `cpu-limit`
pasan la resolución del `uses:` y fallan mucho después (R-025). El perfil se valida entero antes de
construir nada. La referencia completa está en
[`.github/actions/resolve-profile/README.md`](../.github/actions/resolve-profile/README.md), y hay
un perfil comentado con las 49 claves en
[`docs/examples/framework.yml`](examples/framework.yml).

**El perfil manda clave a clave**, así que una migración puede hacerse por partes, y sin perfil todo
sigue exactamente igual: es la única forma de que `v1` siga siendo un alias móvil sin romper a quien
no ha migrado (D-024, R-005). Lo que **no** cubre el perfil son las coordenadas de despliegue —las
ocho de arriba—, que cambian por entorno y no por aplicación.

> **Esto todavía no acorta el orquestador.** Sus 277 líneas de formulario siguen ahí, porque
> quitarlas rompería a cualquier consumidor sin migrar en cuanto se moviera `v1`. Se van en `v2`,
> cuando los inputs de forma dejen de aceptarse. Lo que sí baja hoy, y es lo que se medía, es lo que
> tiene que escribir y mantener el consumidor.

> **Los inputs de CI se reenvían de verdad.** Hasta ahora este workflow solo pasaba cuatro
> (`runtime-version`, `working-directory`, `typecheck-command`, `min-coverage`), así que en `main` la
> etapa de CI ignoraba el runtime y los comandos del consumidor y ejecutaba los defaults de npm. Ahora
> reenvía también `runtime`, `cache-dependency-path` y los seis comandos. Los defaults son idénticos a
> los de `reusable-ci.yml`, de modo que el cambio no altera a quien ya lo invocaba.

Secrets: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`.

| Output | Descripción |
| --- | --- |
| `image-digest` / `registry-image` / `image-ref` | Identidad de lo publicado. |
| `rollout-status` / `deployed-revision` | Resultado del despliegue. |

Permissions del job llamador: `contents: read`, `id-token: write`, `actions: read`.

---

## 11. Composite actions

| Acción | Responsabilidad | Inputs principales | Outputs |
| --- | --- | --- | --- |
| `actions/setup-node` | Setup de Node con caché npm e instalación determinista. | `node-version`, `working-directory`, `install-command`, `cache` | `cache-hit`, `node-version` |
| `actions/setup-python` | Setup de Python con caché pip e instalación de dependencias. Gemela de la anterior: mismo contrato, otro runtime. | `python-version`, `working-directory`, `install-command`, `cache`, `cache-dependency-path` | `cache-hit`, `python-version` |
| `actions/setup-trivy` | Instala una versión fijada de Trivy verificando su checksum SHA-256. | `version`, `install-dir` | `version` |
| `actions/docker-build` | Buildx + build multistage + export a tar OCI + metadatos. | `context`, `dockerfile`, `image-ref`, `build-args`, `platforms`, `output-tar` | `image-ref`, `tar-path`, `local-digest` |
| `actions/kubectl-setup` | Instala kubectl fijado y configura contexto/namespace de AKS. | `kubectl-version`, `aks-cluster`, `resource-group`, `namespace` | `context-name` |
| `actions/security-gate` | Evalúa reportes contra política + excepciones y decide bloqueo. | `reports-dir`, `policy-path`, `exceptions-path`, `fail-on`, `fail-build` | `gate-status`, `blocking-count`, `report-path` |
| `actions/smoke-test` | Port-forward al Service y verificación de `/health` y `/`. | `namespace`, `target`, `port`, `health-path`, `root-path`, `expected-body`, `retries` | `smoke-status` |
| `actions/k8s-manifests` | Renderiza Deployment y Service desde las plantillas del framework, para que el consumidor no mantenga YAML de Kubernetes. | `app-name`, `image-ref`, `container-port`, `replicas`, recursos, `extra-env` | `manifests-dir`, `image-digest` |
| `actions/resolve-profile` | Lee el perfil declarativo del consumidor, lo valida entero y devuelve la configuración de forma que el orquestador reenvía. | `profile-path`, `inputs-json` | `config`, `used-profile` |

> El plan menciona tres composite actions; se añaden `security-gate`, `smoke-test` y `setup-trivy`
> porque las tres se consumen desde más de un workflow (PR y release; deploy y rollback; SCA e imagen)
> y mantenerlas duplicadas contradiría el principio de no duplicar YAML. Registrado en
> `DECISIONS.md` (D-004).
