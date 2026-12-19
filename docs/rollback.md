# Estrategia de rollback

## 1. Alcance

El rollback recupera una revisión anterior del `Deployment` de Kubernetes. Hay dos caminos, ambos
soportados por `reusable-aks-rollback.yml`:

| Camino | Cuándo usarlo | Comando subyacente |
| --- | --- | --- |
| Revisión anterior (por defecto) | Incidente inmediato tras un despliegue. | `kubectl rollout undo` |
| Revisión concreta (`target-revision`) | Hay que saltar varias revisiones. | `kubectl rollout undo --to-revision=N` |
| **Digest concreto** (`target-image-ref`) | Se quiere volver a una imagen aprobada identificada sin ambigüedad. | `kubectl set image …@sha256:…` |

`target-image-ref` tiene prioridad y **debe venir por digest**: el workflow rechaza una referencia
por tag, porque un tag es mutable y podría no ser la imagen que se cree estar recuperando.

> **Límite explícito**: el rollback revierte la carga de trabajo, no los datos. No deshace
> migraciones de esquema ni cambios de datos. Si en el futuro se añade PostgreSQL, un rollback
> seguro exigirá migraciones compatibles hacia atrás; eso queda fuera de la v1.

## 2. Dos disparadores, uno automático y otro manual

### Automático — dentro del despliegue

`reusable-aks-deploy.yml` revierte solo si el rollout no converge o el smoke test no pasa
(`rollback-on-failure: true`, por defecto). Tras revertir **vuelve a ejecutar el smoke test** y, pase
lo que pase, **el job termina en rojo**: un release revertido no es un release correcto, y la
promoción queda detenida.

No se reintenta el despliegue. Los reintentos se reservan para operaciones idempotentes y fallos
transitorios conocidos — en este framework, solo el establecimiento del túnel del smoke test.

### Manual — `rollback.yml` en el consumidor

Ejecución explícita desde la pestaña Actions, con:

- `reason` **obligatorio**, que queda en la evidencia y como anotación del `Deployment`;
- `target-revision` o `target-image-ref` opcionales;
- el mismo **Environment protegido** que el despliegue, de modo que el rollback también se aprueba.

```bash
gh workflow run rollback.yml \
  -f reason="El smoke test de producción falla tras el release X" \
  -f target-revision=7
```

## 3. Controles

| Control | Implementación |
| --- | --- |
| Solo ejecución manual y explícita | `on: workflow_dispatch` únicamente. |
| Permiso acotado | `id-token: write` solo en este job; la identidad federada tiene permiso sobre el namespace, no sobre el clúster. |
| El Deployment debe existir | Se verifica antes de tocar nada; si no existe, falla con un mensaje claro. |
| La revisión objetivo debe existir | Se valida contra `kubectl rollout history` antes de revertir. |
| Registro de quién, cuándo, desde dónde y hacia dónde | Anotaciones `kubernetes.io/change-cause`, `rollback-reason`, `rollback-by` + tabla en el *job summary*. |
| Verificación posterior | `kubectl rollout status` con timeout y smoke test de `/health` y `/`. |

## 4. Comandos operativos equivalentes

Para diagnóstico manual desde un contexto ya autenticado y autorizado:

```bash
# Historial de revisiones
kubectl rollout history deployment/mibanco-api -n challenge

# Detalle de una revisión concreta
kubectl rollout history deployment/mibanco-api -n challenge --revision=7

# Qué imagen (por digest) está corriendo ahora
kubectl get deployment/mibanco-api -n challenge \
  -o jsonpath='{.spec.template.spec.containers[0].image}{"\n"}'

# Rollback a la revisión anterior
kubectl rollout undo deployment/mibanco-api -n challenge

# Verificación
kubectl rollout status deployment/mibanco-api -n challenge --timeout=180s
```

**Prefiere el workflow a estos comandos.** El workflow deja evidencia, exige justificación, pasa por
la aprobación del Environment y verifica el resultado; `kubectl` a mano no hace nada de eso.

## 5. Procedimiento de demostración

Sin tocar producción, usando un despliegue de prueba en el namespace del reto:

1. Desplegar la versión A (`cd.yml` sobre un commit).
2. Anotar `digest` y revisión desde el *job summary* del release.
3. Desplegar la versión B.
4. Lanzar `rollback.yml` con `reason` y, opcionalmente, el `target-image-ref` de A.
5. Comprobar en el resumen la transición `revisión B → revisión A`, el motivo, el actor y el smoke
   test posterior en verde.
6. Confirmar desde el clúster:
   ```bash
   kubectl get deployment/mibanco-api -n challenge \
     -o jsonpath='{.spec.template.spec.containers[0].image}{"\n"}'
   ```
   debe mostrar el digest de la versión A.

Evidencia a guardar: enlace a los dos runs de `cd.yml`, al run de `rollback.yml` y la salida del
comando anterior.

## 6. Límites conocidos

- **Rollback automático en el primer despliegue**: si el `Deployment` no existía, no hay revisión
  anterior a la que volver. El job lo detecta y termina en rojo sin intentar revertir.
- **`maxUnavailable: 0`** hace que un rollout fallido no retire capacidad: los pods viejos siguen
  sirviendo mientras los nuevos no pasan las probes. El impacto de un despliegue fallido se limita a
  no promocionar.
- **HPA**: si se aplica `k8s/optional/hpa.yaml`, el número de réplicas lo gobierna el HPA y un
  rollback no lo restaura; revierte la plantilla del pod, no la escala.
