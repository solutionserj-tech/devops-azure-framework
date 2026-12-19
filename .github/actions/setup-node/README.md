# `setup-node`

Composite action que instala Node.js con cache de npm y ejecuta la instalación de dependencias.

```yaml
- uses: solutionserj-tech/devops-azure-framework/.github/actions/setup-node@v1
  with:
    node-version: '22'
    working-directory: '.'
    install-command: 'npm ci'
```

| Input | Default | Descripción |
| --- | --- | --- |
| `node-version` | `22` | Versión de Node.js. |
| `working-directory` | `.` | Raíz del proyecto. |
| `install-command` | `npm ci` | Vacío omite la instalación. |
| `cache` | `npm` | Gestor para la cache de `actions/setup-node`; vacío la desactiva. |
| `cache-dependency-path` | `''` | Lockfile alternativo como clave de cache. |

| Output | Descripción |
| --- | --- |
| `cache-hit` | `true` si la cache se restauró completa. |
| `node-version` | Versión instalada. |

**Evidencia**: el paso `Instalar dependencias` aparece agrupado en el log del job con el comando exacto ejecutado.
