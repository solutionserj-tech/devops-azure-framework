# `k8s-manifests`

Renderiza el `Deployment` y el `Service` desde las plantillas que **versiona este framework**, para
que el repositorio de la aplicación no tenga que mantener YAML de Kubernetes. La usa
`reusable-aks-deploy.yml` cuando se le pasa `manifests-source: framework`.

Las plantillas viajan dentro del directorio de la action (`templates/`) y se leen con
`${{ github.action_path }}`. Es el mismo mecanismo con el que `security-gate` lee su `gate.mjs`:
GitHub descarga el directorio de la action junto a sus archivos, así que no hace falta que el
consumidor haga checkout de este repositorio.

```yaml
- uses: solutionserj-tech/devops-azure-framework/.github/actions/k8s-manifests@v1
  with:
    app-name: mibanco-api
    image-ref: miacr.azurecr.io/mibanco-api@sha256:abc...
    container-port: '3000'
    extra-env: |
      SERVICE_NAME=mibanco-challenge-api
      NODE_ENV=production
```

## Qué es configurable y qué no

Lo que el consumidor **no** puede cambiar, porque es el endurecimiento que la política del gate da
por supuesto: `runAsNonRoot` con uid/gid 1000, `seccompProfile: RuntimeDefault`,
`readOnlyRootFilesystem`, `allowPrivilegeEscalation: false`, `capabilities.drop: [ALL]`,
`automountServiceAccountToken: false`, `maxUnavailable: 0`, las tres sondas y el volumen efímero
en `/tmp`. Vive en este repositorio precisamente para que un consumidor no pueda relajarlo.

Si una aplicación necesita algo que la plantilla no expone (un volumen, un sidecar, un `ConfigMap`),
no se fuerza la plantilla: entrega sus propios manifiestos con `manifests-source: repo`.

| Input | Default | Descripción |
| --- | --- | --- |
| `app-name` | — (requerido) | Nombre del Deployment, del contenedor y del selector. |
| `image-ref` | — (requerido) | Imagen **por digest**. Si no trae `@sha256:`, la action falla. |
| `app-version` | sha corto | Etiqueta `app.kubernetes.io/version` y variable `APP_VERSION`. |
| `container-port` | `3000` | Puerto del contenedor; también fija `PORT`. |
| `service-name` | `app-name` | Nombre del Service. |
| `service-port` | `80` | Puerto que publica el Service. |
| `replicas` | `2` | Réplicas del Deployment. |
| `cpu-request` | `50m` | Petición de CPU. |
| `memory-request` | `96Mi` | Petición de memoria. |
| `cpu-limit` | `500m` | Límite de CPU. |
| `memory-limit` | `256Mi` | Límite de memoria. |
| `health-path` | `/health` | Ruta de las tres sondas. |
| `grace-period` | `30` | Segundos de apagado ordenado. |
| `component` | `api` | Etiqueta `app.kubernetes.io/component`. |
| `part-of` | `app-name` | Etiqueta `app.kubernetes.io/part-of`. |
| `extra-env` | vacío | Variables propias, una por línea, `CLAVE=valor`. |
| `output-dir` | temporal | Dónde escribir los manifiestos. |

| Output | Descripción |
| --- | --- |
| `manifests-dir` | Directorio con los manifiestos listos para `kubectl apply`. |
| `image-digest` | Digest extraído de `image-ref`. |

## Detalles de implementación

**`extra-env` se inserta con `yq` y `strenv()`**, no concatenando texto: así un valor con comillas,
dos puntos o saltos de línea no puede romper el YAML ni introducir claves nuevas en el manifiesto.
No es un sitio para secretos; para eso se usan Secrets de Kubernetes.

**El resultado se parsea antes de devolverse.** Si una plantilla o `yq` dejaran YAML inválido, el
paso falla ahí y no a mitad de un `kubectl apply` ya empezado.
