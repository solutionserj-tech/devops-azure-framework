# devops-azure-framework

Framework DevSecOps **mínimo, modular y reutilizable** para GitHub Actions, Azure Container Registry y
Azure Kubernetes Service. Es el repositorio **productor**: publica reusable workflows y composite
actions que los repositorios de aplicación consumen vía `workflow_call`.

Consumidor de referencia: [`mibanco-challenge-api`](../mibanco-challenge-api).

```
PR  ──► ci.yml  ──► reusable-ci / sast / sca / secrets ──► security-gates ──► merge
main ──► cd.yml ──► reusable-release ──► build+scan ──► ACR (digest) ──► APROBACIÓN ──► AKS ──► smoke
```

## Capacidades

| Capacidad | Workflow | Herramienta |
| --- | --- | --- |
| Lint, build, pruebas unitarias e integración, cobertura | `reusable-ci.yml` | npm / Vitest |
| SAST | `reusable-sast.yml` | CodeQL |
| SCA (dependencias) | `reusable-sca.yml` | Trivy `fs` |
| Detección de secretos | `reusable-secrets.yml` | Gitleaks |
| Quality / Security Gates | `reusable-security-gates.yml` | Política propia sobre SARIF/JSON |
| Build de imagen + escaneo | `reusable-docker-build.yml` | Buildx + Trivy `image` |
| Publicación en ACR | `reusable-acr-publish.yml` | OIDC + `az acr` |
| Despliegue en AKS con aprobación | `reusable-aks-deploy.yml` | OIDC + kubectl |
| Rollback | `reusable-aks-rollback.yml` | `kubectl rollout undo` / `set image` |
| Orquestador de release | `reusable-release.yml` | — |

## Uso rápido

```yaml
# .github/workflows/ci.yml en el repositorio consumidor
jobs:
  ci:
    uses: solutionserj-tech/devops-azure-framework/.github/workflows/reusable-ci.yml@v1
    with:
      runtime-version: '22'
```

Contrato completo de inputs, outputs, secrets y permisos: **[`docs/workflows.md`](docs/workflows.md)**.

## Documentación

| Documento | Contenido |
| --- | --- |
| [`docs/architecture.md`](docs/architecture.md) | Componentes, flujos de PR y release, frontera de aprobación, trazabilidad. |
| [`docs/workflows.md`](docs/workflows.md) | Contratos de cada productor y composite action. |
| [`docs/security.md`](docs/security.md) | Política de bloqueo, baseline, excepciones, OIDC y manejo de secretos. |
| [`docs/rollback.md`](docs/rollback.md) | Estrategia, disparadores y procedimiento verificable de rollback. |
| [`docs/branching.md`](docs/branching.md) | Ramas, versionado `@v1` y protección de `main`. |
| [`DECISIONS.md`](DECISIONS.md) | Decisiones, supuestos, riesgos y pendientes. |

## Estado de implementación

| Fase | Alcance | Estado |
| --- | --- | --- |
| 1 | Preparación: estructura, ramas, contratos | ✅ |
| 2 | Aplicación: API, pruebas, Dockerfile | ⏳ |
| 3 | CI | ⏳ |
| 4 | Security y gates | ⏳ |
| 5 | Imagen y ACR | ⏳ |
| 6 | CD y AKS | ⏳ |
| 7 | Rollback | ⏳ |
| 8 | Entrega: README, evidencias, limitaciones | ⏳ |

## Versionado

Los consumidores referencian `@v1`. Ver [`docs/branching.md`](docs/branching.md#2-versionado-del-framework).
