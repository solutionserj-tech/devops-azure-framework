# Decisiones, supuestos, riesgos y pendientes

Documento vivo exigido por la regla de trabajo 10 del plan de implementación.

## Decisiones

| ID | Decisión | Motivo | Fase |
| --- | --- | --- | --- |
| D-001 | Los reusable workflows viven en el nivel superior de `.github/workflows/` con prefijo por dominio, no en subcarpetas. | GitHub rechaza referencias a workflows en subdirectorios (`workflows must be defined at the top level of the .github/workflows/ directory`). La estructura de §4.1 del plan no es ejecutable tal cual. | 1 |
| D-002 | Repositorio consumidor `mibanco-challenge-api` como repo git independiente, hermano del framework. | Es la única forma de ejercitar realmente el consumo cross-repo vía `workflow_call` con tag `@v1`, que es lo evaluado. | 1 |
| D-003 | Stack Node 22 + TypeScript + Express + Vitest. | Coherente con los ejemplos del plan (`node-version: '22'`) y con el resto del workspace; CodeQL soporta `javascript-typescript` sin build dedicado. | 1 |
| D-004 | Se añaden dos composite actions no previstas en §4.1: `security-gate` y `smoke-test`. | Ambas se consumen desde más de un workflow (PR y release; deploy y rollback). Duplicarlas contradiría el principio de no duplicar YAML. | 1 |
| D-005 | El `environment` protegido se declara **dentro** de `reusable-aks-deploy.yml`. | GitHub no permite `environment:` en un job que usa `uses:`. Las reglas de protección se resuelven igualmente contra el repo consumidor. | 1 |
| D-006 | La imagen se construye una sola vez y viaja entre jobs como tar OCI (artefacto). | Cumple "no reconstruyas la imagen después del escaneo" manteniendo la separación build / publish en jobs distintos. | 5 |
| D-007 | El despliegue usa `registry/repo@sha256:<digest>`, nunca el tag. | Garantiza que se despliega exactamente el artefacto escaneado y aprobado. | 6 |
| D-008 | El gate de seguridad lee los SARIF/JSON del propio run, no la API de Code Scanning. | El bloqueo debe funcionar aunque GitHub Advanced Security no esté habilitado en el repo privado. | 4 |
| D-009 | Gitleaks se ejecuta como contenedor fijado por versión, no vía `gitleaks-action`. | `gitleaks-action` exige `GITLEAKS_LICENSE` en repos de organización. | 4 |
| D-010 | En PR, el escaneo de secretos cubre solo el rango de commits del PR. | Convierte "hallazgo nuevo" en algo determinista sin mantener un baseline de secretos. | 4 |
| D-011 | Smoke test vía `kubectl port-forward` + `curl` desde el runner. | No requiere egress del clúster hacia Docker Hub ni Ingress público; valida el Service real. | 6 |
| D-012 | Todos los datos de Azure se parametrizan con `vars.*` y `secrets.*` del repo consumidor. | Regla 6 del plan: no inventar nombres de recursos ni IDs. | 1 |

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

## Pendientes

| ID | Pendiente | Responsable |
| --- | --- | --- |
| P-001 | Rellenar `vars.ACR_NAME`, `vars.AKS_CLUSTER`, `vars.AKS_RESOURCE_GROUP`, `vars.AKS_NAMESPACE` en el repo consumidor. | Usuario |
| P-002 | Crear la App Registration, la federated credential y asignar roles. | Usuario |
| P-003 | Crear el Environment `production` con required reviewers. | Usuario |
| P-004 | Aplicar la protección de `main` en ambos repos. | Usuario |
| P-005 | Terraform opcional (+5 pts) para ACR/AKS/identidad. | Fase 9 opcional |
