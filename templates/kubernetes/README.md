# Plantillas de Kubernetes

Punto de partida para el repositorio consumidor. **No se aplican desde el framework**: se copian al
consumidor, que las adapta y las versiona como propias (los manifiestos son configuración de la
aplicación, no del framework).

| Archivo | Uso |
| --- | --- |
| `deployment.yaml` | Deployment con probes, recursos y `securityContext` endurecido. |
| `service.yaml` | Service `ClusterIP`. |
| `ingress.yaml` | **Opcional**: solo si el clúster tiene controlador de Ingress. |
| `hpa.yaml` | **Opcional**: solo si hay `metrics-server`. Si se aplica, el HPA gobierna `replicas`. |

## Variables sustituidas en el despliegue

`reusable-aks-deploy.yml` expande estas variables con `envsubst`, limitando la expansión a la lista
explícita para no tocar nada más del manifiesto:

| Variable | Contenido |
| --- | --- |
| `${IMAGE_REF}` | **Siempre por digest**: `registro/repo@sha256:…`. |
| `${IMAGE_DIGEST}` | Digest publicado. |
| `${APP_VERSION}` | Versión de la aplicación. |
| `${COMMIT_SHA}` | Commit desplegado. |
| `${RUN_URL}` | Run de Actions que originó el despliegue. |
| `${DEPLOYED_AT}` / `${DEPLOYED_BY}` | Momento y actor del despliegue. |

### Lo que renombras tú

Lo anterior lo rellena la tubería. Lo que sigue **no**, y por eso no se escribe como `${…}`: si se
escribiera igual, copiar la plantilla y no tocarla acabaría en un `kubectl apply` fallido con
`name: ${APP_NAME}` literal.

| Marca | Cámbiala por |
| --- | --- |
| `tu-app` | El nombre de tu aplicación. |
| `tu-proyecto` | El valor de `app.kubernetes.io/part-of`. |
| `tu-dominio.ejemplo` | El prefijo de tus anotaciones de trazabilidad. |

`validate-contracts.mjs` comprueba que estas plantillas no usen ninguna variable `${…}` fuera de la
lista de arriba, para que la confusión no vuelva.

> **Antes de copiar nada**, mira si te sirve `manifests-source: framework`: la composite action
> [`k8s-manifests`](../../.github/actions/k8s-manifests/) renderiza un Deployment y un Service
> equivalentes sin que tengas YAML en tu repositorio. Estas plantillas son para cuando necesitas
> algo que la action no expone, o un HPA o un Ingress.

## Decisiones de seguridad del pod

- `runAsNonRoot` + `runAsUser: 1000`, coherente con el usuario `node` de la imagen.
- `readOnlyRootFilesystem: true`, con `/tmp` montado como `emptyDir`.
- `allowPrivilegeEscalation: false`, `capabilities.drop: [ALL]`, `seccompProfile: RuntimeDefault`.
- `automountServiceAccountToken: false`: la aplicación no habla con la API de Kubernetes.
- `maxUnavailable: 0` en el rolling update: no se pierde capacidad durante el despliegue.
- `startupProbe` separada, para no relajar los umbrales de `livenessProbe` durante toda la vida del pod.
