# Estrategia de ramas y protección

## 1. Modelo

Trunk-based con ramas cortas. `main` es la única rama de larga duración y es siempre desplegable.

| Rama | Origen | Destino | Uso |
| --- | --- | --- | --- |
| `main` | — | — | Rama protegida. Cada merge dispara el release. |
| `feat/<slug>` | `main` | PR → `main` | Nueva funcionalidad. |
| `fix/<slug>` | `main` | PR → `main` | Corrección. |
| `chore/<slug>` | `main` | PR → `main` | Mantenimiento, docs, CI. |
| `demo/<slug>` | `main` | PR → `main` (no se mergea) | Demostraciones controladas, p.ej. el bloqueo intencional del gate. |

Commits en formato Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `ci:`).

## 2. Versionado del framework

- Tags semánticos `v1.0.0`, `v1.1.0`, …
- Tag móvil `v1` que se reapunta al último `v1.x.y` estable. Los consumidores usan `@v1`.
- Cambios incompatibles de contrato (quitar un input, cambiar su semántica) ⇒ `v2`, nunca un `v1.x`.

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
| Require review from Code Owners | Sí |
| Require status checks to pass | Sí, con *branches up to date* |
| Require conversation resolution | Sí |
| Require linear history | Sí (merge por squash) |
| Allow force pushes / deletions | No |
| Enforce for administrators | Sí |

Checks requeridos en `mibanco-challenge-api`: `ci`, `sast`, `sca`, `secrets`, `gates`.
Checks requeridos en `devops-azure-framework`: `framework-checks` (actionlint + validación de contratos).

### Aplicación vía CLI

```bash
gh api -X PUT repos/solutionserj-tech/mibanco-challenge-api/branches/main/protection \
  --input .github/branch-protection.json
```

El JSON de referencia está en `docs/examples/branch-protection.json`.

## 4. Flujo de trabajo

1. `git switch -c feat/<slug>` desde `main` actualizado.
2. Commits pequeños; `ci.yml` corre en cada push al PR.
3. Los cinco checks deben estar en verde; `gates` es el que consolida la decisión de seguridad.
4. Revisión de un Code Owner.
5. Squash merge a `main` ⇒ `cd.yml` construye, publica y queda a la espera de la aprobación del Environment.
