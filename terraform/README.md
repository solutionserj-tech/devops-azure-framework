# Terraform — infraestructura mínima del pipeline

Crea lo justo para que el pipeline del framework funcione de punta a punta: un ACR donde
publicar, un AKS donde desplegar y una identidad federada que permita a GitHub Actions hablar
con ambos **sin guardar ningún secreto**.

Resuelve los pendientes P-001 y P-002. Es la alternativa automatizada a
[`docs/azure-setup.md`](../docs/azure-setup.md), que hace lo mismo a mano con `az`. Los dos
caminos producen el mismo resultado; usa uno u otro, no los dos sobre los mismos recursos.

## Uso

```bash
cd terraform
cp terraform.tfvars.example terraform.tfvars   # y rellénalo
terraform init
terraform plan
terraform apply
```

Al terminar, `terraform output -raw gh_cli_commands` imprime los comandos de `gh` que dejan el
repositorio consumidor configurado. **Léelos antes de ejecutarlos**: escriben variables y
secretos en un repositorio.

## Qué crea

| Recurso | Por qué |
| --- | --- |
| Grupo de recursos | Contenedor de todo lo demás. |
| Container Registry | Destino de la imagen. `admin_enabled = false`: el usuario administrador del ACR es exactamente la credencial eterna que el reto pide evitar. |
| Cluster de AKS | Identidad asignada por el sistema y Azure RBAC activado. |
| `AcrPull` para el kubelet | Equivale a `az aks update --attach-acr`. Los nodos descargan la imagen con su propia identidad, sin `imagePullSecrets`. |
| App registration + service principal | La identidad de GitHub Actions. Sin client secret: no existe ninguno. |
| **Dos** credenciales federadas | Una por cada contexto que se autentica. Ver abajo. |
| `AcrPush` sobre el ACR | Publicar. No `Contributor`: el pipeline no necesita borrar el registro. |
| `Cluster User Role` sobre el AKS | Obtener kubeconfig de usuario. **No** es el rol de administrador. |
| `RBAC Writer` acotado al namespace | Escribir, pero solo en un namespace, no en todo el clúster. |

### Las dos credenciales federadas no son redundancia

`reusable-acr-publish.yml` corre **sin** `environment:` y su token lleva el subject de la rama.
`reusable-aks-deploy.yml` corre **con** `environment:` y su token lleva otro subject distinto.
Registrar solo una deja media tubería sin poder autenticarse, con `AADSTS700213`.

```
repo:<org>/<repo>:ref:refs/heads/main
repo:<org>/<repo>:environment:<entorno>
```

## Qué NO crea, a propósito

Mantenerlo simple era el requisito, así que queda fuera todo lo que no hace falta para
demostrar el pipeline:

- **Red propia.** El AKS usa la red que AKS crea por defecto. Nada de VNet, subredes ni NSG.
- **Private link y firewall del ACR.** Requieren SKU Premium y una red propia.
- **Log Analytics, Container Insights, alertas.** Observabilidad es otro trabajo.
- **Key Vault.** No hay ningún secreto que guardar: ese es el punto de OIDC.
- **El namespace de Kubernetes.** Lo crea el pipeline. Traerlo aquí obligaría a configurar el
  proveedor de Kubernetes con credenciales del clúster que este mismo código está creando.
- **Estado remoto.** Está comentado en [`versions.tf`](versions.tf). Para un operador, el
  estado local es una pieza menos; en cuanto sean dos, hace falta bloqueo.
- **Pool de nodos de usuario.** Un solo pool `system` sostiene la carga del reto.

## Límites de lo verificado

`terraform fmt -check` y `terraform validate` pasan contra los esquemas reales de
`azurerm 5.16.0` y `azuread 3.10.0`, y se ejecutan en `framework-checks.yml`.

**No se ha ejecutado `plan` ni `apply` contra una subscription real**, porque hacerlo exige
credenciales de Azure que este repositorio no tiene y que no se deben inventar. `validate`
comprueba la forma de la configuración, no que Azure acepte cada valor: cuotas, nombres ya
tomados, disponibilidad de la SKU en la región y la política del tenant solo aparecen en un
`plan` de verdad. Eso es el pendiente P-007.

## Versiones

Los proveedores van fijados a major en `versions.tf` y con hashes en `.terraform.lock.hcl`, que
**sí se versiona**: es control de cadena de suministro, igual que los pines de Trivy o yq.

`azurerm 5.x` introdujo el bloque obligatorio `node_provisioning_profile`, que no existía en
`4.x`. Si alguna vez subes el major, espera roturas de este tipo y vuelve a validar.

## Después del apply

Queda fuera de Terraform, porque es configuración de GitHub y no de Azure:

- **P-003**: crear el Environment protegido con revisores obligatorios. El nombre debe coincidir
  exactamente con `deploy_environment`, o la segunda credencial federada no sirve de nada.
- **P-004**: proteger `main` en ambos repositorios.
