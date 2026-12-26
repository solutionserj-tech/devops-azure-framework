# Estrategia de ramas y protección

## 1. Modelo

Trunk-based con ramas cortas. `main` es la única rama de larga duración y es siempre desplegable.

| Rama | Origen | Destino | Uso |
| --- | --- | --- | --- |
| `main` | — | — | Rama protegida. Cada merge dispara el release. |
| `feat/<slug>` | `main` | PR → `main` | Nueva funcionalidad. |
| `fix/<slug>` | `main` | PR → `main` | Corrección. |
| `chore/<slug>` | `main` | PR → `main` | Mantenimiento, docs, CI. |
| `demo/<slug>` | `main` | PR → `main` | Demostraciones controladas, p.ej. el bloqueo intencional del gate. Su PR arranca en rojo a propósito. |

Una rama `demo/<slug>` es la excepción deliberada al modelo: su pull request empieza en rojo, porque
el fallo es justamente lo que se quiere enseñar. **Sí puede mergearse** —el [PR #1](https://github.com/solutionserj-tech/mibanco-challenge-api/pull/1) del consumidor lo hizo, y es lo
que llevó la evidencia a `main`—, pero solo cuando el gate está en verde.

Y para ponerlo en verde no basta con borrar el fichero infractor en un commit posterior: el escaneo
de secretos lee el rango `base..head`, así que mientras el secreto siga en el historial del PR el
gate sigue bloqueando, con razón. La vía honesta es rotar el secreto y reescribir el historial de la
rama. Los cuatro estados por los que pasó están documentados en `docs/demostracion-bloqueo.md` del
consumidor.

Commits en formato Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `ci:`).

## 2. Versionado del framework

- Tags semánticos `v1.0.0`, `v1.1.0`, …
- Tag móvil `v1` que se reapunta al último `v1.x.y` estable. Los consumidores usan `@v1`.
- Cambios incompatibles de contrato (quitar un input, cambiar su semántica) ⇒ `v2`, nunca un `v1.x`.

> **Qué está publicado ahora** se registra en [`DECISIONS.md`](../DECISIONS.md#versión-publicada), no
> aquí: leer el historial de `main` no lo dice, porque mergear no entrega nada hasta que se mueve `v1`.

**Si hace falta mover el tag no hay que acordarse de mirarlo.** El job `actionlint + contratos` de
`framework-checks.yml` compara `v1` con la rama en lo que un consumidor invoca —`reusable-*.yml`,
`.github/actions/` y `policies/`; no el directorio `workflows/` entero, donde vive también la CI propia—
y deja el resultado en el resumen del run. Avisa,
pero **no falla**: el orden correcto es mergear primero y mover el tag después, así que un rojo ahí
bloquearía el flujo normal en vez de ayudar.

### Qué fija realmente un SHA, y qué no

Fijar `@<sha>` en lugar de `@v1` fija **los workflows reusables, no las composite actions**. Dentro de
cada workflow las composites se referencian con `@v1` —son diecisiete referencias—, y `uses:` no admite
expresiones, así que no hay forma de que hereden el ref del llamante:

```yaml
# en reusable-ci.yml, aunque el consumidor lo invoque por SHA
uses: solutionserj-tech/devops-azure-framework/.github/actions/setup-node@v1
```

Comprobado ejecutándolo: un PR del consumidor fijado a un SHA cuya composite tenía
`actions/setup-node@v7` descargó `actions/setup-node@v4`, que es lo que servía `v1`.

Consecuencia para cadena de suministro: **un SHA congela la lógica de los workflows, pero las
composites siguen llegando desde el `v1` móvil.** Para congelar el framework entero hoy hay que
fijar el SHA *y* aceptar esa parte móvil, o bifurcar el repositorio. No es un detalle menor y está
registrado como R-015.

```bash
git tag -a v1.0.0 -m "Framework v1.0.0"
git tag -f v1 v1.0.0
git push origin v1.0.0
git push origin v1 --force
```

## 3. Protección de `main`

Idéntica en ambos repositorios, salvo los checks requeridos.

| Regla | Valor |
| --- | --- |
| Require a pull request before merging | Sí |
| Required approvals | 1 |
| Dismiss stale approvals on new commits | Sí |
| Require review from Code Owners | No — ver nota abajo |
| Require status checks to pass | Sí, con *branches up to date* |
| Require conversation resolution | Sí |
| Require linear history | Sí (merge por squash) |
| Allow force pushes / deletions | No |
| Enforce for administrators | Sí |

### Checks requeridos

El nombre del check **no** es el id del job ni el nombre del workflow. Para un job que invoca
un workflow reusable, GitHub lo publica como `<job llamante> / <job llamado>`. Esta lista está
verificada contra los `check-runs` que los repositorios publican de verdad, no deducida del YAML:

| Repositorio | Contexto exacto | Origen |
| --- | --- | --- |
| `mibanco-challenge-api` | `CI / CI` | `ci.yml` → `reusable-ci.yml` |
| | `SAST / SAST (CodeQL)` | `ci.yml` → `reusable-sast.yml` |
| | `SCA / SCA (Trivy)` | `ci.yml` → `reusable-sca.yml` |
| | `Secret scanning / Secret scanning (Gitleaks)` | `ci.yml` → `reusable-secrets.yml` |
| | `Security gates / Security gates` | `ci.yml` → `reusable-security-gates.yml` |
| `devops-azure-framework` | `actionlint + contratos` | `framework-checks.yml` |
| | `Plantillas de Kubernetes` | `framework-checks.yml` |
| | `Terraform` | `framework-checks.yml` |

**Un contexto que no reporta en un PR bloquea ese PR para siempre.** Es el modo de fallo más
incómodo de esta configuración, porque deshacerlo exige volver a Settings con permisos de
administración. Dos trampas concretas, las dos reales en este repositorio:

- **Nombres que no existen.** Un contexto mal escrito no da error al aplicarlo: GitHub acepta
  cualquier cadena y se queda esperando un check que nunca llegará.
- **Checks que no corren en PR.** `Versiones fijadas` (de `tool-pins-check.yml`) aparece en los
  `check-runs` del repositorio, pero ese workflow solo tiene `schedule` y `workflow_dispatch`.
  En un pull request no se ejecuta, así que exigirlo bloquea igual que un nombre inventado.
  Por eso no está en la tabla.

Tampoco se exigen `CodeQL` ni `Trivy` a secas. Esos los publica el servicio de code scanning
al subir el SARIF, no los jobs del workflow; la decisión de seguridad ya la consolida
`Security gates`, que es el único check que debe gobernar el merge.

### Nota sobre Code Owners

`require_code_owner_reviews` está en `false` porque ninguno de los dos repositorios tiene un
fichero `CODEOWNERS`. Activarlo sin él no añade ninguna revisión: no hay propietarios que
reclamar. Para habilitarlo, primero crear `.github/CODEOWNERS` con los propietarios reales y
después poner el campo en `true`.

### Aviso: un solo mantenedor no puede mergear nada

Con `required_approving_review_count: 1` y `enforce_admins: true`, un repositorio con un único
administrador queda bloqueado: GitHub no permite aprobar tu propio pull request, y
`enforce_admins` elimina la vía de escape del administrador. El resultado es un `main` al que
nadie puede mergear.

Los payloads de `docs/examples/` traen los valores estrictos, que son los correctos para un
equipo. Si el repositorio lo mantiene una sola persona, la modificación mínima es:

```json
"required_approving_review_count": 0
```

Preferible a bajar `enforce_admins` a `false`: así se conserva todo el control mecánico sobre
el administrador —historia lineal, prohibición de force push y de borrado, y los checks
requeridos— y solo se renuncia a la aprobación humana, que de todas formas no se podía
satisfacer.

### Estado aplicado

La protección está **activa en ambos repositorios** con una única desviación respecto a los
payloads de `docs/examples/`: `required_approving_review_count` está en `0`, por el bloqueo
descrito arriba. Todo lo demás es idéntico, `enforce_admins` incluido.

Esto significa que, a partir de ahora, **ningún cambio llega a `main` por push directo en
ninguno de los dos repositorios**, ni siquiera desde una cuenta de administración: hay que
abrir un pull request, los checks requeridos tienen que estar en verde y la rama tiene que
estar al día. Lo que no se exige es la aprobación de otra persona.

Cuando el repositorio pase a tener más de un mantenedor, el cambio es subir ese campo a `1`,
que es el valor que traen los payloads de ejemplo.

### Aplicación vía CLI

```bash
gh api -X PUT repos/solutionserj-tech/mibanco-challenge-api/branches/main/protection \
  --input docs/examples/branch-protection-consumidor.json

gh api -X PUT repos/solutionserj-tech/devops-azure-framework/branches/main/protection \
  --input docs/examples/branch-protection-framework.json
```

Verificar después de aplicar, que es cuando se detecta un contexto mal escrito:

```bash
gh api repos/solutionserj-tech/mibanco-challenge-api/branches/main/protection \
  --jq '.required_status_checks.contexts'
```

### Manual, Terraform o Rulesets

Esta configuración se aplica una vez y no vuelve a cambiar, así que la vía manual —UI o la
llamada de arriba— es suficiente. El provider `integrations/github` de Terraform también sabe
hacerlo (`github_branch_protection`, o `github_repository_ruleset` para la API de rulesets),
pero exige un PAT o una GitHub App con permiso de administración sobre el repositorio: un
secreto de larga vida, justo lo que el resto del framework evita usando OIDC. Solo compensa si
la directiva tiene que replicarse en muchos repositorios, y en ese caso lo correcto es un
ruleset a nivel de organización, no una regla por repositorio.

GitHub marca `contexts` como *closing down* en favor de los rulesets, que son la dirección a
futuro y permiten superponer reglas. La protección clásica sigue funcionando y es la que
documenta este fichero.

## 4. Flujo de trabajo

1. `git switch -c feat/<slug>` desde `main` actualizado.
2. Commits pequeños; `ci.yml` corre en cada push al PR.
3. Los cinco checks deben estar en verde; `Security gates` es el que consolida la decisión de seguridad.
4. Revisión de un Code Owner.
5. Squash merge a `main` ⇒ `cd.yml` construye, publica y queda a la espera de la aprobación del Environment.
