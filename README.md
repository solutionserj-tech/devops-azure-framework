# devops-azure-framework

Framework DevSecOps **mínimo, modular y reutilizable** para GitHub Actions, Azure Container Registry
y Azure Kubernetes Service. Es el repositorio **productor**: publica reusable workflows y composite
actions que los repositorios de aplicación consumen vía `workflow_call`. No contiene código de
aplicación ni ningún dato de un entorno Azure concreto.

Consumidor de referencia: **[`mibanco-challenge-api`](../mibanco-challenge-api)**.

```
PR   ─► ci.yml ─► reusable-ci ┐
                  reusable-sast ├─► reusable-security-gates ─► merge permitido / bloqueado
                  reusable-sca  │
                  reusable-secrets ┘

main ─► cd.yml ─► reusable-release
                   ├─ reusable-ci
                   ├─ reusable-docker-build   build 1 vez + Trivy + gate de imagen
                   ├─ reusable-acr-publish    OIDC → ACR → digest
                   └─ reusable-aks-deploy     ⏸ APROBACIÓN ─► deploy por digest
                                              ─► rollout ─► smoke ─► rollback si falla
```

## Capacidades

| Capacidad | Workflow | Herramienta |
| --- | --- | --- |
| Lint, typecheck, build, pruebas unitarias e integración, cobertura | `reusable-ci.yml` | npm / Vitest |
| SAST | `reusable-sast.yml` | CodeQL `security-extended` |
| SCA (dependencias) | `reusable-sca.yml` | Trivy `fs` |
| Detección de secretos | `reusable-secrets.yml` | Gitleaks |
| Quality / Security Gates | `reusable-security-gates.yml` | Motor propio sobre SARIF/JSON |
| Build de imagen + escaneo | `reusable-docker-build.yml` | Buildx + Trivy `image` |
| Publicación en ACR | `reusable-acr-publish.yml` | OIDC + `az acr` |
| Despliegue en AKS con aprobación | `reusable-aks-deploy.yml` | OIDC + kubectl |
| Rollback | `reusable-aks-rollback.yml` | `rollout undo` / `set image` |
| Orquestador de release | `reusable-release.yml` | — |

Composite actions: `setup-node`, `setup-trivy`, `docker-build`, `kubectl-setup`, `security-gate`,
`smoke-test`. Cada una tiene su `README.md` junto al `action.yml`.

## Cuatro decisiones que definen este framework

1. **Los escáneres no deciden.** Todos corren con `--exit-code 0` y publican su reporte. El bloqueo
   lo decide un único motor que aplica una política versionada y excepciones auditables, de modo que
   el porqué de cada bloqueo está siempre en el mismo sitio.
2. **La imagen se construye una sola vez.** Viaja entre jobs como tar OCI y se despliega
   **por digest**, nunca por tag. Lo que se despliega es bit a bit lo que se escaneó y se aprobó.
3. **Un control sin reporte no es un control que pasó.** Si falta el reporte de un control
   obligatorio, el gate falla. Deshabilitar un job no silencia el gate.
4. **Las excepciones caducan.** Sin `justification`, `owner` y `expires` el gate falla; con una
   vigencia superior a 90 días, también. Una lista de exclusiones permanente sería un bypass.

## Uso

```yaml
# .github/workflows/ci.yml en el repositorio consumidor
jobs:
  ci:
    uses: solutionserj-tech/devops-azure-framework/.github/workflows/reusable-ci.yml@v1
    with:
      runtime-version: '22'
      min-coverage: 80
```

Contrato completo de inputs, outputs, secrets y permisos: **[`docs/workflows.md`](docs/workflows.md)**.
Ejemplo completo de consumidor (CI, CD y rollback): [`mibanco-challenge-api/.github/workflows/`](../mibanco-challenge-api/.github/workflows).

## Documentación

| Documento | Contenido |
| --- | --- |
| [`docs/architecture.md`](docs/architecture.md) | Componentes, flujos, frontera de aprobación, trazabilidad. |
| [`docs/workflows.md`](docs/workflows.md) | Contrato de cada productor y composite action. |
| [`docs/security.md`](docs/security.md) | Política de bloqueo, baseline, excepciones, OIDC, versiones fijadas, demostración de bloqueo. |
| [`docs/rollback.md`](docs/rollback.md) | Estrategia, disparadores, controles y procedimiento de demostración. |
| [`docs/azure-setup.md`](docs/azure-setup.md) | OIDC, roles mínimos, variables, Environment protegido y errores frecuentes. |
| [`docs/branching.md`](docs/branching.md) | Ramas, versionado `@v1` y protección de `main`. |
| [`docs/pruebas.md`](docs/pruebas.md) | Casos de prueba por nivel, con escenario de error y arreglo; y qué no cubre ninguno. |
| [`docs/arquitectura-cluster.pdf`](docs/arquitectura-cluster.pdf) | El clúster en dos páginas: quién se autentica contra qué, y qué puede hacer cada rol y dónde. |
| [`DECISIONS.md`](DECISIONS.md) | Decisiones, supuestos, riesgos y pendientes. |

## Estructura

```
.github/
  workflows/          10 reusable-*.yml + framework-checks.yml y tool-pins-check.yml (CI propia)
  actions/            8 composite actions, cada una con su README
  dependabot.yml      actualización semanal de las acciones de terceros
policies/
  security-policy.yml umbrales de bloqueo y reglas de las excepciones
  exceptions.yml      plantilla; vacía a propósito
templates/kubernetes/ manifiestos de referencia para el consumidor
tests/                pruebas del motor de gates (node --test, sin dependencias)
                      catalogo completo por nivel en docs/pruebas.md
scripts/              validate-contracts.mjs, validate-yaml.py,
                      verify-rendered-manifests.py, check-tool-pins.py
terraform/            ACR, AKS e identidad federada (opcional; raiz + 4 modulos, ver su README)
  tenancy/            lo que vive DENTRO del cluster: namespaces y exposicion publica (segunda raiz)
docs/
```

> **Por qué los workflows no están en subcarpetas**: GitHub Actions exige que todo reusable workflow
> esté en el nivel superior de `.github/workflows/`; un subdirectorio produce
> `invalid value workflow reference: workflows must be defined at the top level of the
> .github/workflows/ directory`. La agrupación por dominio se conserva en el prefijo del nombre.

## Desarrollo del framework

```bash
# Lint de los workflows
docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest -color

# Contratos: workflow_call exclusivo, timeout-minutes, permissions, documentación
node scripts/validate-contracts.mjs

# Pruebas del motor de gates
node --test "tests/**/*.test.mjs"

# Sintaxis YAML, incluidos los action.yml que actionlint no parsea
python scripts/validate-yaml.py

# Pines de herramientas contra la última release de cada una
python scripts/check-tool-pins.py

# Terraform: forma de la configuración contra el esquema real de los proveedores
cd terraform && terraform fmt -check -recursive && terraform init -backend=false && terraform validate
```

Las cuatro primeras se ejecutan en `framework-checks.yml`, el check requerido de `main` en este
repositorio. `check-tool-pins.py` corre aparte, en `tool-pins-check.yml`, los lunes a las 07:00 UTC:
si algún pin se queda atrás abre —o comenta— un issue en vez de actualizarlo por su cuenta, porque
subir un escáner cambia lo que bloquea y `kubectl` tiene que seguir dentro de una versión menor del
servidor de AKS.

## Versionado

Los consumidores referencian `@v1`, un tag móvil que apunta al último `v1.x.y` estable. Para control
estricto de cadena de suministro se puede fijar un SHA de commit, que fija los workflows reusables
pero **no** las composite actions.
Ver [`docs/branching.md`](docs/branching.md#2-versionado-del-framework).

## Alcance

**Incluido**: CI, SAST, SCA, secretos, gates, build y escaneo de imagen, publicación en ACR,
despliegue en AKS con aprobación, smoke tests, trazabilidad y rollback.

**No incluido en la v1**: aprovisionamiento de AKS/ACR (Terraform), frontend, base de datos,
observabilidad avanzada, service mesh, multi-región, Application Gateway y Front Door. No es una
plataforma Azure genérica: es el conjunto mínimo que el reto necesita.
