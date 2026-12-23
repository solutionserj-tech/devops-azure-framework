# `setup-python`

Composite action que instala Python con caché de pip y ejecuta la instalación de dependencias.

Es la gemela de [`setup-node`](../setup-node/README.md): mismo contrato, mismos nombres de input,
mismos outputs. Existe para que `reusable-ci.yml` pueda elegir runtime sin que el resto del workflow
sepa cuál se eligió.

```yaml
- uses: solutionserj-tech/devops-azure-framework/.github/actions/setup-python@v1
  with:
    python-version: '3.12'
    working-directory: '.'
    install-command: 'pip install -r requirements.txt -r requirements-dev.txt'
```

| Input | Default | Descripción |
| --- | --- | --- |
| `python-version` | `3.12` | Versión de Python. |
| `working-directory` | `.` | Raíz del proyecto. |
| `install-command` | `pip install -r requirements.txt` | Vacío omite la instalación. |
| `cache` | `pip` | Gestor para la caché de `actions/setup-python`; vacío la desactiva. |
| `cache-dependency-path` | `''` | Fichero de dependencias alternativo como clave de caché. |

| Output | Descripción |
| --- | --- |
| `cache-hit` | `true` si la caché se restauró completa. |
| `python-version` | Versión instalada. |

## Dos cosas que conviene saber

**No crea un entorno virtual.** Instala en el Python del runner. El job es efímero y un `venv` solo
añadiría una capa que hay que activar en cada `run:` posterior. Lo que sí importa —que las versiones
estén fijadas— es responsabilidad del fichero de dependencias del consumidor, no de esta action.

**`cache: pip` necesita encontrar el fichero de dependencias.** Si el proyecto no tiene
`requirements.txt` en la raíz del repositorio, hay que pasar `cache-dependency-path`; en caso
contrario `actions/setup-python` falla al calcular la clave de caché, y el fallo habla de la caché,
no de las dependencias.

**Evidencia**: el paso `Instalar dependencias` aparece agrupado en el log del job con el comando
exacto ejecutado.
