# Arquitectura — DevOps Azure Framework

## 1. Propósito y límites

`devops-azure-framework` es el repositorio **productor**: concentra *cómo* se ejecuta cada capacidad
DevSecOps y *qué* controles aplica. No contiene código de aplicación ni datos de ningún entorno Azure.

`mibanco-challenge-api` es el repositorio **consumidor**: contiene el microservicio, sus pruebas, el
Dockerfile, los manifiestos de Kubernetes y workflows pequeños que únicamente invocan a los productores.

| Decide el framework (productor) | Decide la aplicación (consumidor) |
| --- | --- |
| Herramientas de SAST/SCA/secretos y su invocación | Runtime y versión (`node` 22) |
| Umbrales de bloqueo y formato de evidencia | Rutas (`working-directory`, `dockerfile`, `context`) |
| Orden de etapas y fronteras de aprobación | Nombre de imagen, namespace, Deployment |
| Permisos mínimos por job y uso de OIDC | Valores de `vars.*` y `secrets.*` de Azure |
| Contrato de inputs/outputs | Qué versión del framework consume (`@v1`) |

Fuera de alcance de la v1: frontend React, PostgreSQL, aprovisionamiento de AKS/ACR, service mesh,
multi-región, Application Gateway, Front Door y observabilidad avanzada.

## 2. Componentes

| Componente | Responsabilidad |
| --- | --- |
| `devops-azure-framework` | Reusable workflows, composite actions, políticas, plantillas y documentación. |
| `mibanco-challenge-api` | Aplicación, pruebas, Dockerfile, manifiestos y workflows invocadores. |
| GitHub Actions | Motor de ejecución de CI/CD y seguridad. |
| Azure Container Registry (ACR) | Registro de la imagen aprobada. |
| Azure Kubernetes Service (AKS) | Plataforma destino del despliegue. |
| Microsoft Entra ID / OIDC | Federación de identidad GitHub Actions → Azure, sin secretos de larga duración. |
| GitHub Environments | Frontera de aprobación previa al despliegue. |

Cómo se relacionan esos componentes entre sí —las siete asignaciones de rol, los dos
namespaces y qué queda fuera del alcance de cualquier pipeline— está dibujado en
**[`docs/arquitectura-cluster.pdf`](arquitectura-cluster.pdf)**. Los valores que lleva dentro
están verificados contra Azure, no copiados del informe de Terraform, y el fuente que lo
genera vive en [`docs/diagramas/`](diagramas/) para que corregir el dibujo cueste lo mismo
que corregir un párrafo.

## 3. Flujo de Pull Request

```
Developer
   |
   v
Pull Request -> main
   |
   v
Consumidor: .github/workflows/ci.yml
   |
   +--> Productor: reusable-ci.yml            (lint, build, unit + integration tests, coverage)
   +--> Productor: reusable-sast.yml          (CodeQL -> SARIF)
   +--> Productor: reusable-sca.yml           (Trivy fs -> JSON/SARIF)
   +--> Productor: reusable-secrets.yml       (Gitleaks sobre el diff del PR)
   |
   v
Productor: reusable-security-gates.yml
   |            (lee policies/security-policy.yml + exceptions.yml del consumidor)
   +-- PASS --> PR apto para merge
   +-- FAIL --> check requerido en rojo, merge bloqueado, no hay publicación
```

## 4. Flujo de main / release

```
Merge a main
   |
   v
Consumidor: .github/workflows/cd.yml
   |
   v
Productor: reusable-release.yml   (orquestador)
   |
   +--> reusable-ci.yml            build + pruebas sobre el commit de main
   +--> reusable-docker-build.yml  build multistage, tag = <sha>, export a OCI tar
   |                               + Trivy image scan + gate de imagen
   +--> reusable-acr-publish.yml   OIDC -> az acr login -> docker load -> push
   |                               output: image-digest (sha256:...)
   |
   v
   reusable-aks-deploy.yml con `environment: <input>`
   |
   +--> GitHub Environment protegido: APROBACIÓN MANUAL (pausa aquí)
   |
   +--> azure/login OIDC -> az aks get-credentials
   +--> kubectl set image ... <repo>@<digest>   (se despliega el digest exacto aprobado)
   +--> kubectl rollout status --timeout
   +--> smoke test: GET /health (200) y GET / ("Hola Mibanco Challenge")
   |
   +-- éxito --> job summary con trazabilidad commit/run/digest/revisión
   +-- fallo  --> rollback automático a la revisión anterior + re-verificación
```

## 5. Frontera de aprobación

GitHub **no permite** `environment:` en un job que usa `uses:` para llamar a un reusable workflow.
Por eso el environment se declara **dentro** de `reusable-aks-deploy.yml`
(`environment: ${{ inputs.environment }}`), y las reglas de protección se resuelven contra el
**repositorio consumidor**. Consecuencia práctica: la aprobación es real (GitHub Environments con
*required reviewers*), no una variable de YAML, y la publicación en ACR ocurre **antes** de la
aprobación, de modo que el revisor aprueba un digest ya construido y escaneado.

## 6. Inmutabilidad y trazabilidad

1. La imagen se construye **una sola vez** por release y se exporta a un tar que viaja como artefacto.
2. El escaneo de imagen se hace sobre ese mismo tar; no se reconstruye nada después del gate.
3. El push devuelve el `digest`; el despliegue usa `<registry>/<repo>@<digest>`, nunca un tag móvil.
4. El Deployment recibe anotaciones con `commit`, `run-id`, `run-url`, `image-digest` y `deployed-at`.

Cadena verificable: `commit SHA → run de Actions → tag de imagen → digest → aprobación → revisión de Deployment`.

## 7. Versionado del framework

Los consumidores referencian `@v1` (tag móvil mayor) en el flujo normal y pueden fijar un SHA
(`@<sha-de-commit>`) cuando se requiera control estricto de supply chain, con la limitación de que un
SHA no alcanza a las composite actions (R-015, detalle en `docs/branching.md`). Las acciones de terceros
dentro del framework se fijan por versión mayor documentada en `docs/security.md`.
