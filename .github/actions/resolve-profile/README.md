# `resolve-profile`

Lee el **perfil declarativo** del repositorio consumidor, lo valida entero y
devuelve la configuración resuelta.

La invocan tres workflows, y conviene saber dónde para leer bien lo de abajo:

| Quién | Dónde | Qué toma del perfil |
| --- | --- | --- |
| `reusable-release.yml` | job `prepare` | Las 49 claves, que reenvía a sus cuatro etapas |
| `reusable-ci.yml` | job `resolve` | Las 13 de runtime, cobertura y umbral |
| `reusable-security-gates.yml` | paso del job `gates` | `checks.exceptions-path` |

Los dos últimos entraron con D-051, para que el `ci.yml` del consumidor dejara
de repetir a mano lo que su perfil ya dice. Lo que el perfil **no** cubre son
los inputs propios de SAST, SCA y escaneo de secretos: no pueden entrar en
`SPEC` sin romper CON-13, porque el orquestador no encadena esos controles y no
hay nada que reenvíe sus claves. Queda abierto en P-021.

Quién invoca importa también para lo que la action **exige**. `image-name` es el
único valor que no tiene default posible —sin él, el build no sabe cómo
etiquetar la imagen—, y se exige solo a quien declara ese input en su propio
contrato. El orquestador lo declara y se le exige; `reusable-ci.yml` no, porque
un CI no construye imágenes, y pedírselo paraba el CI anidado dentro del
release, donde `profile` llega vacío a propósito: `prepare` ya resolvió el
perfil y le pasa los trece valores ya resueltos como inputs (D-053). La
condición se deriva del contrato del llamante y no de una lista de excepciones,
que habría que mantener al día.

## Por qué existe

Medido sobre `v1.10.0`: el consumidor de Python rellenaba a mano **44 de los 58
inputs** del orquestador, y `workflow_call` solo comprueba tipo y
obligatoriedad, nunca coherencia. Un `replicas: 0`, un `health-path` sin barra
inicial, un `cpu-request` mayor que el `cpu-limit` o un puerto de smoke que no
es el que expone el contenedor **pasan la resolución del `uses:`** y fallan
mucho después: dentro del job, o ya en el clúster. Eso está registrado como
R-025, y esta action es P-018.

Un fichero con forma propia sí se puede comprobar entero, y de una vez, antes
de construir nada.

## Precedencia

Deliberadamente simple: **el perfil manda**.

| Situación | De dónde sale el valor |
| --- | --- |
| El perfil declara la clave | Del perfil |
| El perfil no la declara | Del input del `with:` |
| No hay perfil | De los inputs, **sin validar nada** |

La tercera fila es lo que permite que `v1` siga siendo un alias móvil sin
romper a nadie (D-024, R-005): un consumidor que todavía no ha migrado ejecuta
bit a bit lo de antes. Y como la precedencia es clave a clave, una migración
puede hacerse por partes.

«Declara la clave» significa que la clave está escrita, no que tenga valor.
`image.name: ''` no quiere decir «que lo ponga el `with:`», quiere decir «sin
nombre», y el framework lo rechaza. Para que un valor venga del `with:`, la
clave no se escribe. La alternativa —tratar el vacío como ausencia— haría que
no se pudiera vaciar a propósito un valor con defecto no vacío, como
`runtime.commands.lint`.

## Uso

El perfil vive en el repositorio consumidor, así que el job tiene que haber
hecho `checkout` antes. El orquestador ya lo hace; esto es para quien monte
otra cosa.

```yaml
- uses: actions/checkout@v7
- id: profile
  uses: solutionserj-tech/devops-azure-framework/.github/actions/resolve-profile@v1
  with:
    profile-path: .github/framework.yml
    inputs-json: ${{ toJSON(inputs) }}
```

| Input | Obligatorio | Qué es |
| --- | --- | --- |
| `profile-path` | no | Ruta del perfil. Vacío desactiva el perfil |
| `inputs-json` | sí | `${{ toJSON(inputs) }}` del workflow llamante |

| Output | Qué es |
| --- | --- |
| `config` | JSON con una clave por input de forma, ya resuelta |
| `used-profile` | `true` si había perfil y se aplicó |

Una ruta declarada cuyo fichero no existe **falla**, no vuelve en silencio a
los inputs: una ruta mal escrita se vería como «el perfil no hace nada», que es
justo el fallo que esto existe para evitar.

## Qué cubre el perfil, y qué no

Las **49 claves de forma** de la aplicación: cómo se construye, qué expone, qué
recursos pide, qué comprobaciones pasa. La especificación completa es la tabla
`SPEC` de [`resolve.mjs`](resolve.mjs), y `scripts/validate-contracts.mjs`
comprueba en cada PR que esa tabla y lo que el orquestador reenvía no se
separen (CON-13).

Lo que **no** cubre, y sigue viniendo del `with:`, son las coordenadas de
invocación: `acr-name`, `environment`, `aks-cluster`, `resource-group`,
`namespace`, `deployment-name`, `additional-tags`, `image-tag`, `skip-ci` y
`runs-on`. Cambian por entorno, no por aplicación —casi todas salen de `vars`
del repositorio—, y meterlas en un fichero versionado junto al código sería
mover al repositorio algo que pertenece al despliegue.

## Qué comprueba

Por valor: enteros y rangos (`replicas` ≥ 1, puertos 1–65535, cobertura 0–100),
rutas que empiezan por `/`, cantidades de Kubernetes (`500m`, `256Mi`),
duraciones (`180s`), severidades de Trivy, enumerados (`runtime.kind`,
`deployment.manifests-source`) y nombres válidos de variable de entorno.

Entre valores, que es lo que ningún input puede hacer por su cuenta:

- `manifests-source: framework` sin `app.name` → el manifiesto saldría sin
  nombre y `kubectl apply` lo rechazaría.
- `cpu-request` mayor que `cpu-limit` → el pod no programa.
- `checks.dast.enabled` con `checks.smoke.enabled` en `false` → el baseline de
  ZAP necesita el mismo arranque de contenedor que el smoke.
- `service.public-path` declarado, con `service.health-path` o
  `service.root-path` que **no cuelgan de él** → el público recibe un 404
  mientras la sonda de Kubernetes acierta. Nadie reescribe la ruta entre el
  cliente y el contenedor: lo que se pide es lo que llega. La comparación es por
  segmento, así que `/py` no es prefijo de `/python/health`.

Y **cualquier clave que la especificación no conozca es un error**. Es la
comprobación que más trabajo ahorra: hoy un `relicas: 5` se descubre viendo dos
réplicas en el clúster.

### Una derivación, no una comprobación

Si el perfil fija `service.container-port` y no fija
`checks.smoke.container-port`, el segundo **se deriva** del primero. El smoke
levanta esa misma imagen: que sean dos inputs independientes que pueden diferir
es el ejemplo exacto de R-025.

## Los mapas de entorno

`deployment.env` y `checks.smoke.env` son mapas de verdad, no la cadena
`CLAVE=valor` por línea que esperan las etapas:

```yaml
deployment:
  env:
    SERVICE_NAME: mibanco-challenge-api
    NODE_ENV: production
```

La action las serializa al formato que viaja. Un mapa no puede tener una línea
mal formada; una cadena sí.

## Pruebas

`tests/resolve-profile.test.mjs`, con el runner nativo de Node y sin
dependencias, igual que el motor de gates:

```bash
node --test "tests/**/*.test.mjs"
```
