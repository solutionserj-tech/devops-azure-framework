# Configuración de Azure, OIDC y GitHub

Todos los valores entre `<…>` son tuyos. **Este documento no inventa ningún nombre de recurso ni ID.**
Define las variables una vez y copia los bloques tal cual.

> **Hay una alternativa automatizada.** [`terraform/`](../terraform/) crea exactamente lo mismo y
> además imprime los comandos de `gh` que configuran el repositorio consumidor. Usa un camino o el
> otro, no los dos sobre los mismos recursos. Este documento sigue siendo la referencia: es el que
> explica *por qué* cada permiso es el que es.

```bash
# ---- Rellena esto ----
export SUBSCRIPTION_ID="<tu-subscription-id>"
export TENANT_ID="<tu-tenant-id>"
export RESOURCE_GROUP="<tu-resource-group>"
export ACR_NAME="<tu-acr-sin-sufijo>"          # p.ej. miacr, no miacr.azurecr.io
export AKS_CLUSTER="<tu-cluster-aks>"
export AKS_NAMESPACE="<tu-namespace>"
export GH_ORG="solutionserj-tech"
export GH_REPO="mibanco-challenge-api"
export APP_NAME="gh-${GH_REPO}-oidc"
export DEPLOY_ENVIRONMENT="production"

az account set --subscription "$SUBSCRIPTION_ID"
```

## 0. Registrar los proveedores de recursos

Una suscripción nueva no tiene habilitados los namespaces de API que hacen falta, y el error no
aparece hasta que ya se están creando recursos: `MissingSubscriptionRegistration ... 409 Conflict`.
Es una operación de una sola vez por suscripción, no crea nada y no cuesta nada.

```bash
# Los cuatro que necesita este despliegue. AKS crea VMSS y red en su propio
# grupo de nodos, asi que Compute y Network tambien hacen falta, aunque el
# error solo nombre el primero que fallo.
for ns in Microsoft.ContainerRegistry Microsoft.ContainerService Microsoft.Compute Microsoft.Network; do
  az provider register --namespace "$ns"
done

# El registro es asincrono: espera a que los cuatro digan Registered antes de seguir.
for ns in Microsoft.ContainerRegistry Microsoft.ContainerService Microsoft.Compute Microsoft.Network; do
  printf '%-34s %s\n' "$ns" "$(az provider show --namespace "$ns" --query registrationState -o tsv)"
done
```

> **Por qué esto no lo hace Terraform.** El proveedor `azurerm` sabe registrar namespaces, pero
> registrar exige `*/register/action` sobre la suscripción y la identidad del pipeline no lo tiene a
> propósito: sus cuatro roles son `AcrPush`, `AcrPull`, *Cluster User* y *RBAC Writer* sobre un
> namespace, y ninguno llega al plano de la suscripción. Darle ese permiso para ahorrar un paso
> manual que se hace una vez sería cambiar el modelo de mínimo privilegio por comodidad.

## 1. Identidad federada (sin client secret)

```bash
# App registration + service principal
APP_ID=$(az ad app create --display-name "$APP_NAME" --query appId -o tsv)
az ad sp create --id "$APP_ID"
OBJECT_ID=$(az ad app show --id "$APP_ID" --query id -o tsv)
echo "AZURE_CLIENT_ID = $APP_ID"
```

Una credencial federada por cada contexto que necesite autenticarse. El `subject` debe coincidir
**exactamente** con el contexto del run; si no, `azure/login` falla con `AADSTS700213`.

**Antes de componer ningún `subject`, pregúntale el prefijo a GitHub.** Hay dos formatos: el clásico
lleva los nombres, y el *inmutable* lleva además los IDs numéricos de la organización y del
repositorio (`repo:<org>@<id>/<repo>@<id>`). El inmutable es **el valor por defecto en los
repositorios creados desde el 15 de julio de 2026**, y los IDs no se pueden quitar. Componer el
clásico a mano sobre un repositorio inmutable falla con `AADSTS700213`, y el error no dice qué
formato esperaba.

```bash
# Esto devuelve el prefijo exacto, sea cual sea el formato. No lo construyas tu.
SUBJECT_PREFIX=$(gh api "repos/${GH_ORG}/${GH_REPO}/actions/oidc/customization/sub" \
  --jq .sub_claim_prefix)
echo "Prefijo: $SUBJECT_PREFIX"
```

```bash
# Pushes a main -> publicacion en ACR
az ad app federated-credential create --id "$OBJECT_ID" --parameters "{
  \"name\": \"${GH_REPO}-main\",
  \"issuer\": \"https://token.actions.githubusercontent.com\",
  \"subject\": \"${SUBJECT_PREFIX}:ref:refs/heads/main\",
  \"audiences\": [\"api://AzureADTokenExchange\"]
}"

# Jobs asociados al Environment protegido -> despliegue y rollback.
# Un job con `environment:` emite el token con ESTE subject, no con el de la rama.
az ad app federated-credential create --id "$OBJECT_ID" --parameters "{
  \"name\": \"${GH_REPO}-env-${DEPLOY_ENVIRONMENT}\",
  \"issuer\": \"https://token.actions.githubusercontent.com\",
  \"subject\": \"${SUBJECT_PREFIX}:environment:${DEPLOY_ENVIRONMENT}\",
  \"audiences\": [\"api://AzureADTokenExchange\"]
}"
```

> **Las dos son necesarias.** `reusable-acr-publish.yml` corre sin environment (subject de rama) y
> `reusable-aks-deploy.yml` corre con environment (subject de environment). Registrar solo una deja
> la mitad del pipeline sin poder autenticarse.

## 2. Permisos mínimos

```bash
SP_OBJECT_ID=$(az ad sp show --id "$APP_ID" --query id -o tsv)

# Push al ACR: AcrPush, no Contributor.
ACR_ID=$(az acr show -n "$ACR_NAME" -g "$RESOURCE_GROUP" --query id -o tsv)
az role assignment create --assignee-object-id "$SP_OBJECT_ID" \
  --assignee-principal-type ServicePrincipal \
  --role "AcrPush" --scope "$ACR_ID"

# Acceso al API server del AKS SIN credenciales de administrador.
AKS_ID=$(az aks show -n "$AKS_CLUSTER" -g "$RESOURCE_GROUP" --query id -o tsv)
az role assignment create --assignee-object-id "$SP_OBJECT_ID" \
  --assignee-principal-type ServicePrincipal \
  --role "Azure Kubernetes Service Cluster User Role" --scope "$AKS_ID"

# Permiso de escritura ACOTADO AL NAMESPACE, no a todo el cluster.
az role assignment create --assignee-object-id "$SP_OBJECT_ID" \
  --assignee-principal-type ServicePrincipal \
  --role "Azure Kubernetes Service RBAC Writer" \
  --scope "${AKS_ID}/namespaces/${AKS_NAMESPACE}"
```

> El último comando requiere que el clúster tenga **Azure RBAC for Kubernetes** habilitado. Si usa
> RBAC nativo de Kubernetes, sustitúyelo por un `Role` + `RoleBinding` sobre el namespace para el
> objeto del service principal. Lo que **no** se debe hacer es conceder
> `Azure Kubernetes Service Cluster Admin Role`: el framework no lo necesita.

El ACR debe permitir que el AKS descargue la imagen:

```bash
az aks update -n "$AKS_CLUSTER" -g "$RESOURCE_GROUP" --attach-acr "$ACR_NAME"
```

## 3. Namespace

Uno **por consumidor**, y no uno compartido: es el único sitio del clúster donde su pipeline
puede escribir, así que compartirlo deja que el CD de un repositorio borre lo que despliega el
de al lado (D-056).

Con Terraform esto ya **no se hace a mano**. Lo crea la segunda raíz, que lee los nombres de la
primera:

```bash
cd terraform/tenancy
terraform init
terraform apply
```

Si el namespace ya existía —porque se creó a mano antes—, se adopta en vez de recrearse:
`adopt_existing_namespaces = ["<namespace>"]` en el primer `apply` y vacía después. Los detalles
están en [`terraform/tenancy/README.md`](../terraform/tenancy/README.md).

A mano, sin Terraform:

```bash
az aks get-credentials -n "$AKS_CLUSTER" -g "$RESOURCE_GROUP" --overwrite-existing
kubectl create namespace "$AKS_NAMESPACE" --dry-run=client -o yaml | kubectl apply -f -
```

En ambos casos el paso es del operador y no del pipeline. No es una preferencia: `RBAC Writer`
está acotado a un namespace que ya existe, y crear namespaces es permiso de ámbito de clúster.
Con `terraform/`, los nombres salen de `terraform output consumer_namespaces`.

## 4. Variables y secretos del repositorio consumidor

```bash
R="${GH_ORG}/${GH_REPO}"

# Variables (no son sensibles; se ven en los logs)
gh variable set ACR_NAME           --repo "$R" --body "$ACR_NAME"
gh variable set AKS_CLUSTER        --repo "$R" --body "$AKS_CLUSTER"
gh variable set AKS_RESOURCE_GROUP --repo "$R" --body "$RESOURCE_GROUP"
gh variable set AKS_NAMESPACE      --repo "$R" --body "$AKS_NAMESPACE"
gh variable set DEPLOY_ENVIRONMENT --repo "$R" --body "$DEPLOY_ENVIRONMENT"

# Secretos. No son credenciales: son identificadores. El acceso lo da la
# federacion OIDC, no estos valores. Aun asi se tratan como secretos para no
# exponer la topologia del tenant en los logs.
gh secret set AZURE_CLIENT_ID       --repo "$R" --body "$APP_ID"
gh secret set AZURE_TENANT_ID       --repo "$R" --body "$TENANT_ID"
gh secret set AZURE_SUBSCRIPTION_ID --repo "$R" --body "$SUBSCRIPTION_ID"
```

## 5. Environment protegido — la aprobación

```bash
gh api -X PUT "repos/${GH_ORG}/${GH_REPO}/environments/${DEPLOY_ENVIRONMENT}" \
  -f "wait_timer=0" \
  -F "reviewers[][type]=User" \
  -F "reviewers[][id]=<id-numerico-del-revisor>"
```

El id numérico se obtiene con `gh api users/<login> --jq .id`. También puede configurarse en
**Settings → Environments → New environment → Required reviewers**.

> La aprobación **no se simula con una variable de YAML**. Es una regla de protección del Environment:
> el run se detiene en el job de despliegue hasta que un revisor autorizado aprueba.

## 6. Acceso del consumidor al framework

Si ambos repositorios son privados o internos, el repositorio productor debe permitir su uso:

**`devops-azure-framework` → Settings → Actions → General → Access →
*Accessible from repositories in the organization***.

Sin esto, el consumidor falla al resolver `…/reusable-ci.yml@v1`.

## 7. Verificación

```bash
# 1. Las credenciales federadas registradas
az ad app federated-credential list --id "$OBJECT_ID" -o table

# 2. Las asignaciones de rol
az role assignment list --assignee "$APP_ID" -o table

# 3. Abrir un PR de prueba: deben aparecer los checks ci, sast, sca, secrets, gates
# 4. Mergear: cd.yml debe publicar en ACR y DETENERSE esperando aprobacion
# 5. Tras aprobar: rollout + smoke test en verde
az acr repository show-tags -n "$ACR_NAME" --repository mibanco-api -o table
```

## 8. Errores frecuentes

| Síntoma | Causa | Solución |
| --- | --- | --- |
| `AADSTS700213: No matching federated identity record` | El `subject` no coincide con el contexto del run. | Comparar con el `sub` del token: el job con `environment:` usa `…:environment:<nombre>`, no `…:ref:refs/heads/main`. |
| `AADSTS700213` con un subject que lleva `@` y numeros dentro | El repositorio usa **subjects inmutables** y la credencial se creó con el formato clásico. | Punto 1: leer `sub_claim_prefix` de la API y recrear las dos credenciales con él. Con `terraform/`, basta el `github_subject_prefix` de su entrada en `consumers`. |
| `unauthorized: authentication required` al hacer push | Falta `AcrPush` o el rol aún no se ha propagado. | Revisar `az role assignment list`; la propagación puede tardar minutos. |
| `error: You must be logged in to the server (Unauthorized)` | Falta el rol sobre el namespace, o falta `kubelogin`. | Verificar `Azure Kubernetes Service RBAC Writer` sobre el namespace. `kubectl-setup` ya instala y aplica `kubelogin`. |
| `ImagePullBackOff` en el pod | El AKS no puede leer del ACR. | `az aks update --attach-acr`. |
| `MissingSubscriptionRegistration` (409) al crear el ACR o el AKS | La suscripción no tiene registrado el namespace de API. Típico en suscripciones nuevas. | Punto 0 de este documento. Registrar **los cuatro**: el error solo nombra el primero que falló, y detrás vienen los demás. |
| `workflow was not found` al llamar al framework | El repositorio productor no es accesible, o el tag `@v1` no existe. | Punto 6 de este documento y `git push origin v1`. |
| El run no se detiene a esperar aprobación | El Environment existe pero no tiene *required reviewers*. | Punto 5 de este documento. |
