# `kubectl-setup`

Instala `kubectl` y `kubelogin` con versión fijada y configura el contexto de un clúster AKS en el
namespace indicado. **No maneja credenciales**: asume que `azure/login` ya estableció la sesión OIDC.

```yaml
- uses: azure/login@v2
  with: { client-id: …, tenant-id: …, subscription-id: … }

- uses: solutionserj-tech/devops-azure-framework/.github/actions/kubectl-setup@v1
  with:
    aks-cluster: ${{ vars.AKS_CLUSTER }}
    resource-group: ${{ vars.AKS_RESOURCE_GROUP }}
    namespace: ${{ vars.AKS_NAMESPACE }}
```

| Input | Default | Descripción |
| --- | --- | --- |
| `kubectl-version` | `v1.31.3` | Versión de kubectl. |
| `kubelogin-version` | `v0.1.4` | Necesaria en clústeres integrados con Entra ID. |
| `aks-cluster` / `resource-group` / `namespace` | — (requeridos) | Destino. |
| `admin-credentials` | `false` | `true` usa `--admin` y emite un *warning*: lo correcto es el rol mínimo sobre el namespace. |

| Output | Descripción |
| --- | --- |
| `context-name` | Contexto de kubectl configurado. |

## Notas

- `kubelogin convert-kubeconfig -l azurecli` solo se ejecuta si el kubeconfig trae un *exec provider*,
  es decir, si el clúster está integrado con Entra ID. En otros clústeres la conversión fallaría.
- Los binarios se instalan con las acciones oficiales `azure/setup-kubectl` y `azure/use-kubelogin`,
  fuente de primera parte para ambos. Trivy, en cambio, se instala con checksum verificado porque su
  método habitual es un `curl | sh` remoto.
- La verificación de acceso usa `kubectl get namespace`; **nunca** se imprime el kubeconfig ni un token.
