# `docker-build`

Construye la imagen con Buildx, la carga en el daemon local y la exporta a un tar OCI.

```yaml
- uses: solutionserj-tech/devops-azure-framework/.github/actions/docker-build@v1
  with:
    image-ref: mibanco-api:${{ github.sha }}
    build-args: |
      APP_VERSION=1.0.0
      COMMIT_SHA=${{ github.sha }}
```

| Input | Default | Descripción |
| --- | --- | --- |
| `context` / `dockerfile` | `.` / `Dockerfile` | Contexto y Dockerfile. |
| `image-ref` | — (requerido) | Referencia local `nombre:tag`. |
| `build-args` / `labels` | `''` | `KEY=VALUE`, uno por línea. |
| `platforms` | `linux/amd64` | Una sola plataforma: `load` no admite manifiestos multiplataforma. |
| `output-tar` | `image.tar` | Tar OCI generado. |
| `cache` | `true` | Cache de capas en Actions (`type=gha`). |

| Output | Descripción |
| --- | --- |
| `image-ref` / `tar-path` | Referencia y tar producidos. |
| `image-id` / `size-bytes` | Metadatos del manifiesto local. |

**Por qué un tar**: la imagen se construye una sola vez. El tar viaja como artefacto hasta el job de
publicación, que la carga y la empuja sin reconstruir. Así lo que se publica es bit a bit lo mismo
que se escaneó y se aprobó.
