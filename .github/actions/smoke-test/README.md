# `smoke-test`

Valida un servicio desplegado en Kubernetes a través de un `kubectl port-forward`: `GET /health`
debe devolver 200 y `GET /` debe contener el texto esperado.

```yaml
- uses: solutionserj-tech/devops-azure-framework/.github/actions/smoke-test@v1
  with:
    namespace: challenge
    target: service/mibanco-api
    port: '80'
    expected-body: Hola Mibanco Challenge
```

| Input | Default | Descripción |
| --- | --- | --- |
| `namespace` / `target` | — (requeridos) | `service/<nombre>` o `deployment/<nombre>`. |
| `port` / `local-port` | `80` / `18080` | Puerto remoto y local del túnel. |
| `health-path` / `root-path` | `/health` / `/` | Rutas verificadas. |
| `expected-body` | `Hola Mibanco Challenge` | Texto que debe aparecer en `root-path`. |
| `retries` / `retry-delay` | `5` / `6` | Reintentos y espera entre ellos. |
| `fail-build` | `true` | Fallar el paso si el smoke test no pasa. |

| Output | Descripción |
| --- | --- |
| `smoke-status` | `pass` \| `fail`. |
| `attempts` | Intentos consumidos. |

## Decisiones

- **Por qué port-forward y no Ingress**: no exige controlador de Ingress, DNS ni IP pública, y no
  depende de que el clúster tenga salida a internet (que sí haría falta para lanzar un pod `curl`
  desde una imagen de Docker Hub). Valida el `Service` real, no solo el pod.
- **Sobre los reintentos**: cubren el fallo transitorio de establecer el túnel, que es una operación
  idempotente de solo lectura. Un `404` o un cuerpo que no coincide se reporta como fallo del
  despliegue; no se reintenta indefinidamente para enmascararlo.
- El túnel se cierra siempre mediante `trap cleanup EXIT`, incluso si el paso falla.
