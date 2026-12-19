# `setup-trivy`

Instala una versión fijada de Trivy desde su release oficial y **verifica el checksum SHA-256 antes
de descomprimir**. La usan `reusable-sca.yml` (escaneo de dependencias) y `reusable-docker-build.yml`
(escaneo de imagen), de ahí que sea una composite action y no código duplicado.

```yaml
- uses: solutionserj-tech/devops-azure-framework/.github/actions/setup-trivy@v1
  with:
    version: '0.58.1'
```

| Input | Default | Descripción |
| --- | --- | --- |
| `version` | `0.58.1` | Versión de Trivy sin prefijo `v`. |
| `install-dir` | `/usr/local/bin` | Destino del binario. |

| Output | Descripción |
| --- | --- |
| `version` | Versión instalada. |

**Por qué no `curl \| sh`**: un instalador remoto ejecutado sin verificar es exactamente el riesgo de
cadena de suministro que este framework debe controlar. Si el checksum no cuadra, el paso falla.
