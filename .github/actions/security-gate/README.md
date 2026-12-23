# `security-gate`

Evalúa los reportes de seguridad del run contra `policies/security-policy.yml`, resta las excepciones
vigentes del consumidor y decide el bloqueo. Es el componente que convierte "escanear" en "controlar".

```yaml
- uses: solutionserj-tech/devops-azure-framework/.github/actions/security-gate@v1
  with:
    reports-dir: reports
    exceptions-path: .security/exceptions.yml
```

## Reportes que reconoce

| Archivo | Control | Herramienta |
| --- | --- | --- |
| `*.sarif` (excepto `trivy-*.sarif`) | `sast` | CodeQL |
| `trivy-sca.json` | `sca` | Trivy `fs` |
| `trivy-image.json` | `image` | Trivy `image` |
| `gitleaks-report.json` | `secrets` | Gitleaks |

La severidad de SAST se deriva de `properties["security-severity"]` del SARIF
(`≥9` crítico, `≥7` alto, `≥4` medio), con el `level` del resultado como respaldo.

## Reglas

- Un control declarado en `required_controls` sin reporte **falla el gate**: un control que no se
  ejecutó no es un control que pasó.
- Una excepción sin todos los campos obligatorios, con control desconocido, con fecha inválida o con
  vigencia superior a `max_age_days` es un **error de configuración** y falla el gate.
- Una excepción vencida deja de suprimir y se reporta explícitamente en el resumen.

| Input | Default | Descripción |
| --- | --- | --- |
| `reports-dir` | `reports` | Directorio con los artefactos descargados. |
| `policy-path` | `''` | Vacío usa la política del framework. |
| `exceptions-path` | `.security/exceptions.yml` | Excepciones del consumidor; opcional. |
| `controls` | `''` | Controles a evaluar (`sast,sca,secrets,image,dast`). Vacío evalúa todos y acota también `required_controls`. |
| `fail-on` | `''` | Sobreescribe el umbral de todos los controles. |
| `fail-build` | `true` | Salir con código 1 ante bloqueantes. |

| Output | Descripción |
| --- | --- |
| `gate-status` | `pass` \| `fail`. |
| `blocking-count` / `suppressed-count` / `findings-count` | Conteos del run. |
| `report-path` | Reporte consolidado en JSON. |

**Evidencia**: `gate-report.json` como artefacto, tabla por control en el *job summary* y anotaciones
`::error::` por cada hallazgo bloqueante. Pruebas del motor en
[`tests/gate.test.mjs`](../../../tests/gate.test.mjs) (`node --test`).
