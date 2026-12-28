"""Genera ../arquitectura-cluster.pdf: el diagrama del cluster y quien puede
que sobre el.

Existe por una razon concreta. Un diagrama que no se puede regenerar envejece en
silencio, y este repositorio ya tuvo esa clase de fallo: el README del Terraform
afirmaba que el namespace lo creaba el pipeline, lo cual nunca fue cierto, y
nadie lo noto hasta que hubo un segundo consumidor (D-056). Con el fuente al
lado del PDF, corregir el dibujo cuesta lo mismo que corregir un parrafo.

Los valores que lleva dentro -appId, subjects, ambitos, nombres- se verificaron
contra Azure con `az`, no se copiaron del informe de Terraform. Cuando cambien,
se cambian aqui.

Dos pasos, sin dependencias de Python:

    python docs/diagramas/arquitectura-cluster.py
    msedge --headless --no-pdf-header-footer \
           --print-to-pdf=docs/arquitectura-cluster.pdf \
           file:///<ruta-absoluta>/docs/diagramas/arquitectura-cluster.html

Cualquier navegador basado en Chromium sirve; `chrome` acepta las mismas
banderas. El tamano de pagina -A3 apaisado- lo fija el `@page` del HTML, asi que
no hace falta pasarlo por linea de comandos.
"""
import io, os

W, H = 1560, 1103

C = {
    "ink":      "#1f2937",
    "muted":    "#6b7280",
    "line":     "#9ca3af",
    "gh":       "#111827",
    "ghbg":     "#f3f4f6",
    "azure":    "#0b6bcb",
    "azurebg":  "#eff6ff",
    "node":     "#1d6f42",
    "nodebg":   "#ecfdf5",
    "py":       "#6d28d9",
    "pybg":     "#f5f3ff",
    "warn":     "#b45309",
    "warnbg":   "#fffbeb",
    "k8s":      "#2563eb",
    "k8sbg":    "#f8fafc",
}

CUR = []


def A(frag):
    CUR.append(frag)


def esc(t):
    return (t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


def box(x, y, w, h, stroke, fill, rx=8, dash=None, sw=1.5):
    d = f' stroke-dasharray="{dash}"' if dash else ""
    A(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" '
      f'fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{d}/>')


def text(x, y, t, size=13, fill=None, weight="400", anchor="start", mono=False, op=1):
    fam = "'Cascadia Mono','Consolas',monospace" if mono else "'Segoe UI',system-ui,sans-serif"
    A(f'<text x="{x}" y="{y}" font-family="{fam}" font-size="{size}" '
      f'font-weight="{weight}" fill="{fill or C["ink"]}" text-anchor="{anchor}" '
      f'opacity="{op}">{esc(t)}</text>')


def chip(x, y, t, stroke, fill, size=11):
    w = 8 + len(t) * 6.3
    box(x, y, w, 19, stroke, fill, rx=9, sw=1)
    text(x + w / 2, y + 13.5, t, size=size, fill=stroke, anchor="middle", mono=True)
    return w


def arrow(points, color, label=None, lx=None, ly=None, dash=None, lsize=11):
    pts = " ".join(f"{p[0]},{p[1]}" for p in points)
    d = f' stroke-dasharray="{dash}"' if dash else ""
    A(f'<polyline points="{pts}" fill="none" stroke="{color}" stroke-width="1.8"{d} '
      f'marker-end="url(#ar-{color.lstrip("#")})"/>')
    if label:
        tw = len(label) * 6.1 + 12
        A(f'<rect x="{lx - tw / 2}" y="{ly - 11}" width="{tw}" height="17" rx="4" '
          f'fill="#ffffff" stroke="{color}" stroke-width="0.8"/>')
        text(lx, ly + 1.5, label, size=lsize, fill=color, anchor="middle", mono=True)


# --------------------------------------------------------------------------
# Pagina 1: el diagrama
# --------------------------------------------------------------------------
A(f'<svg viewBox="0 0 {W} {H}" xmlns="http://www.w3.org/2000/svg">')
A('<defs>')
for col in {C["azure"], C["node"], C["py"], C["line"], C["warn"], C["k8s"], C["muted"]}:
    A(f'<marker id="ar-{col.lstrip("#")}" viewBox="0 0 10 10" refX="9" refY="5" '
      f'markerWidth="7" markerHeight="7" orient="auto-start-reverse">'
      f'<path d="M0,1 L9,5 L0,9 z" fill="{col}"/></marker>')
A('</defs>')
A(f'<rect width="{W}" height="{H}" fill="#ffffff"/>')

text(40, 46, "Arquitectura del clúster AKS: un namespace por microservicio", size=25, weight="700")
text(40, 72, "solutionserj-tech · rg-mibanco-devsecops-dev · brazilsouth · AKS 1.36.6 · Azure RBAC activado · estado tras D-055 y D-056",
     size=12.5, fill=C["muted"], mono=True)

# ---- Columna 1: GitHub ----
box(40, 100, 430, 945, C["gh"], C["ghbg"], rx=12)
text(60, 128, "GitHub  ·  solutionserj-tech", size=15, weight="700", fill=C["gh"])
text(60, 147, "Donde corre el pipeline. No guarda ninguna credencial de Azure.", size=11, fill=C["muted"])

# productor
box(60, 162, 390, 92, C["gh"], "#ffffff")
text(76, 186, "devops-azure-framework", size=14, weight="700", mono=True)
text(76, 205, "PRODUCTOR", size=10, weight="700", fill=C["muted"])
text(76, 226, "10 workflows reusables · 9 composite actions", size=11, fill=C["ink"])
text(76, 243, "se entrega por el tag móvil  v1 → v1.12.3", size=11, fill=C["ink"], mono=True)

arrow([(255, 254), (255, 286)], C["line"], "uses: …@v1", 255, 275)

# consumidores
cons = [
    (300, "mibanco-challenge-api", "Node · Express", C["node"], C["nodebg"], "mibanco-devsecops"),
    (640, "mibanco-challenge-api-py", "Python · FastAPI", C["py"], C["pybg"], "mibanco-challenge-api-py"),
]
for y, repo, runtime, col, bg, ns in cons:
    box(60, y, 390, 300, col, bg)
    text(76, y + 26, repo, size=13.5, weight="700", mono=True, fill=col)
    text(76, y + 45, f"CONSUMIDOR  ·  {runtime}", size=10, weight="700", fill=C["muted"])
    text(76, y + 70, "ci.yml · cd.yml · rollback.yml  solo declaran parámetros", size=10.5, fill=C["ink"])
    text(76, y + 87, ".github/framework.yml  describe la aplicación (D-048)", size=10.5, fill=C["ink"], mono=True)

    text(76, y + 117, "vars  (no sensibles, se ven en los logs)", size=10, weight="700", fill=C["muted"])
    cx = 76
    for v in ["ACR_NAME", "AKS_CLUSTER", "AKS_RESOURCE_GROUP"]:
        cx += chip(cx, y + 125, v, col, "#ffffff") + 6
    cx = 76
    for v in ["AKS_NAMESPACE", "DEPLOY_ENVIRONMENT"]:
        cx += chip(cx, y + 150, v, col, "#ffffff") + 6

    text(76, y + 197, "secrets  (identificadores, no credenciales)", size=10, weight="700", fill=C["muted"])
    cx = 76
    for v in ["AZURE_CLIENT_ID", "AZURE_TENANT_ID"]:
        cx += chip(cx, y + 205, v, col, "#ffffff") + 6
    chip(76, y + 230, "AZURE_SUBSCRIPTION_ID", col, "#ffffff")

    box(76, y + 258, 358, 30, C["warn"], C["warnbg"], rx=6, sw=1)
    text(88, y + 278, f"Environment  development  ·  1 revisor obligatorio", size=10.5, fill=C["warn"], mono=True)

box(60, 962, 390, 66, C["gh"], "#ffffff", rx=6, sw=1)
text(76, 984, "En los dos: main protegida, no se empuja directo.", size=10.5, fill=C["ink"])
text(76, 1001, "El Environment añade un revisor humano antes de", size=10.5, fill=C["ink"])
text(76, 1018, "que el despliegue toque el clúster.", size=10.5, fill=C["ink"])

# ---- Columna 2: Entra ID ----
box(500, 100, 330, 945, C["azure"], C["azurebg"], rx=12)
text(520, 128, "Microsoft Entra ID", size=15, weight="700", fill=C["azure"])
text(520, 147, "Una identidad por repositorio. Sin client secret: no existe ninguno.", size=11, fill=C["muted"])

ids = [
    (290, "gh-mibanco-challenge-api-oidc", "45302273-c027-4ffd-b012-6e1e34eab7ba", C["node"], C["nodebg"]),
    (606, "gh-mibanco-challenge-api-py-oidc", "8b61b57f-8974-4e51-8bfb-3559054d3e69", C["py"], C["pybg"]),
]
for y, name, appid, col, bg in ids:
    box(520, y, 290, 300, col, bg)
    text(534, y + 26, "App registration + service principal", size=11, weight="700", fill=C["muted"])
    text(534, y + 46, name, size=11, weight="700", mono=True, fill=col)
    text(534, y + 66, f"appId {appid[:18]}…", size=10, mono=True, fill=C["ink"])
    text(534, y + 96, "2 credenciales federadas", size=11, weight="700", fill=C["muted"])
    text(534, y + 116, "subject del token, carácter a carácter:", size=10, fill=C["ink"])
    box(534, y + 126, 262, 56, col, "#ffffff", rx=5, sw=1)
    text(544, y + 145, "…:ref:refs/heads/main", size=10, mono=True, fill=C["ink"])
    text(544, y + 170, "…:environment:development", size=10, mono=True, fill=C["ink"])
    text(534, y + 203, "formato inmutable: lleva dentro los ID", size=9.5, fill=C["muted"])
    text(534, y + 218, "numéricos de la organización y del repo", size=9.5, fill=C["muted"])
    box(534, y + 232, 262, 56, C["ink"], "#ffffff", rx=5, sw=1)
    text(544, y + 251, "Sus 3 roles, y nada más →", size=10.5, weight="700", fill=C["ink"])
    text(544, y + 272, "AcrPush · Cluster User · RBAC Writer", size=10, mono=True, fill=C["ink"])

# identidad del kubelet
box(520, 918, 290, 60, C["k8s"], C["k8sbg"])
text(534, 940, "Identidad kubelet del clúster", size=11.5, weight="700", fill=C["k8s"])
text(534, 959, "SystemAssigned: es del clúster, no de ningún repositorio.", size=9.5, fill=C["ink"])

box(520, 992, 290, 36, C["azure"], "#ffffff", rx=6, sw=1)
text(534, 1015, "Ningún client secret, en ningún sitio.", size=10.5, fill=C["ink"], mono=True)

# OIDC
for yr, col in [(450, C["node"]), (790, C["py"])]:
    arrow([(450, yr), (520, yr)], col, "OIDC", 485, yr - 10)

# ---- Columna 3: Azure ----
box(1000, 100, 520, 945, C["azure"], "#ffffff", rx=12)
text(1020, 128, "Grupo de recursos  rg-mibanco-devsecops-dev", size=15, weight="700", fill=C["azure"])

# ACR
box(1020, 146, 480, 86, C["azure"], C["azurebg"])
text(1036, 172, "Azure Container Registry", size=12.5, weight="700", fill=C["azure"])
text(1036, 192, "acrmibancodspdev  ·  SKU Basic", size=11, mono=True, fill=C["ink"])
text(1036, 212, "admin_enabled = false  →  sin credencial eterna", size=10.5, mono=True, fill=C["ink"])

# AKS
box(1020, 252, 480, 608, C["k8s"], C["k8sbg"])
text(1036, 278, "Azure Kubernetes Service", size=12.5, weight="700", fill=C["k8s"])
text(1036, 298, "aks-mibanco-devsecops-dev  ·  1 nodo Standard_B2s  ·  pool system", size=10.5, mono=True, fill=C["ink"])
text(1036, 316, "Azure RBAC activado  ·  integración Entra ID gestionada", size=10.5, mono=True, fill=C["ink"])

nss = [
    (336, "mibanco-devsecops", "Node · Express", C["node"], C["nodebg"],
     "Hereda el nombre de cuando el namespace era uno solo.", "Renombrarlo mueve carga viva: es P-023."),
    (486, "mibanco-challenge-api-py", "Python · FastAPI", C["py"], C["pybg"],
     "Creado por D-056. Antes compartía el de arriba, y por eso", "su pipeline podía borrar el Deployment de Node."),
]
for y, ns, who, col, bg, n1, n2 in nss:
    box(1038, y, 444, 134, col, bg)
    text(1054, y + 24, f"namespace  {ns}", size=12, weight="700", mono=True, fill=col)
    text(1054, y + 42, who, size=10, weight="700", fill=C["muted"])
    text(1054, y + 64, "Deployment  ·  2 réplicas  ·  UID 1001, no root", size=10.5, mono=True, fill=C["ink"])
    text(1054, y + 81, "Service ClusterIP  80 → 3000", size=10.5, mono=True, fill=C["ink"])
    text(1054, y + 98, "imagen ← acrmibancodspdev, descargada por el kubelet", size=10, mono=True, fill=C["muted"])
    text(1054, y + 116, n1, size=9.5, fill=C["muted"])
    text(1054, y + 128, n2, size=9.5, fill=C["muted"])

# namespace de plataforma, futuro
box(1038, 636, 444, 96, C["warn"], C["warnbg"], dash="5 4")
text(1054, 658, "namespace  platform", size=12, weight="700", mono=True, fill=C["warn"])
text(1054, 675, "FASE 3 · todavía no existe", size=10, weight="700", fill=C["muted"])
text(1054, 695, "Operator de ngrok, Ingress, cuotas: lo que es de ámbito de", size=10.5, fill=C["ink"])
text(1054, 711, "clúster y ningún pipeline puede instalar, porque todos son", size=10.5, fill=C["ink"])
text(1054, 727, "Writer dentro de su namespace y nada más.", size=10.5, fill=C["ink"])

box(1038, 744, 444, 40, C["muted"], "#ffffff", dash="4 4")
text(1054, 769, "kube-system  ·  del clúster; nadie del pipeline entra aquí", size=10.5, mono=True, fill=C["muted"])

# frontera del operador
box(1020, 890, 480, 138, C["warn"], C["warnbg"], rx=8, sw=2, dash="7 5")
text(1036, 916, "Lo que SOLO puede hacer el operador", size=12.5, weight="700", fill=C["warn"])
text(1036, 939, "Crear cada namespace antes del primer despliegue. Crear namespaces es permiso", size=10.5, fill=C["ink"])
text(1036, 955, "de ámbito de clúster, y RBAC Writer está acotado a uno que YA existe. Dárselo al", size=10.5, fill=C["ink"])
text(1036, 971, "pipeline sería ampliar privilegio justo donde D-042 se niega a hacerlo.", size=10.5, fill=C["ink"])
text(1036, 996, "Hoy se hace a mano. Llevarlo a una segunda raíz de Terraform que CONSUMA el", size=10.5, fill=C["ink"])
text(1036, 1012, "clúster en vez de crearlo es lo que propone P-017: separar el estado.", size=10.5, fill=C["ink"])

# ---- Flechas de rol ----
# Cada flecha baja por su propio canal entre las dos columnas, y la etiqueta va
# sobre el tramo vertical, donde no hay nada que tapar.
arrow([(810, 380), (838, 380), (838, 170), (1020, 170)], C["node"], "AcrPush", 838, 250)
arrow([(810, 420), (856, 420), (856, 288), (1020, 288)], C["node"], "Cluster User", 858, 350)
arrow([(810, 460), (874, 460), (874, 402), (1038, 402)], C["node"], "RBAC Writer", 876, 436)

arrow([(810, 700), (892, 700), (892, 194), (1020, 194)], C["py"], "AcrPush", 892, 596)
arrow([(810, 740), (910, 740), (910, 312), (1020, 312)], C["py"], "Cluster User", 912, 500)
arrow([(810, 780), (928, 780), (928, 552), (1038, 552)], C["py"], "RBAC Writer", 930, 668)

arrow([(810, 948), (946, 948), (946, 216), (1020, 216)], C["k8s"], "AcrPull", 946, 800)

text(40, 1078, "Valores verificados contra Azure el 2026-12-28 con az, no leídos del informe de Terraform.  ·  Fuente: terraform output granted_roles / consumer_client_ids / consumer_namespaces.",
     size=10, fill=C["muted"], mono=True)
A('</svg>')
svg1 = "\n".join(CUR)

# --------------------------------------------------------------------------
# Pagina 2: matriz de permisos
# --------------------------------------------------------------------------
roles = [
    ("node_acr_push", "SP de mibanco-challenge-api", "AcrPush", "ACR acrmibancodspdev", "Publicar la imagen. No Contributor: no necesita borrar el registro."),
    ("node_aks_user", "SP de mibanco-challenge-api", "Cluster User", "Clúster aks-mibanco-devsecops-dev", "Obtener kubeconfig de usuario. NO es el rol de administrador."),
    ("node_aks_namespace_writer", "SP de mibanco-challenge-api", "RBAC Writer", "…/namespaces/mibanco-devsecops", "Escribir, pero solo dentro de su namespace."),
    ("py_acr_push", "SP de mibanco-challenge-api-py", "AcrPush", "ACR acrmibancodspdev", "Lo mismo, con su propia identidad: compartirla borraría el límite."),
    ("py_aks_user", "SP de mibanco-challenge-api-py", "Cluster User", "Clúster aks-mibanco-devsecops-dev", "Obtener kubeconfig de usuario."),
    ("py_aks_namespace_writer", "SP de mibanco-challenge-api-py", "RBAC Writer", "…/namespaces/mibanco-challenge-api-py", "Su namespace propio desde D-056. Antes era el de Node."),
    ("kubelet_acr_pull", "Identidad kubelet del clúster", "AcrPull", "ACR acrmibancodspdev", "Los nodos descargan la imagen con su identidad. NO se repite por consumidor."),
]

o2 = []
A2 = o2.append
A2(f'<svg viewBox="0 0 {W} {H}" xmlns="http://www.w3.org/2000/svg">')
A2(f'<rect width="{W}" height="{H}" fill="#ffffff"/>')
CUR = o2  # a partir de aqui los helpers escriben en la pagina 2

text(40, 46, "Quién puede hacer qué, y dónde", size=25, weight="700")
text(40, 72, "Las 7 asignaciones de rol que existen hoy. Salen de  terraform output granted_roles  y están verificadas contra Azure, no contra el informe de Terraform.",
     size=12.5, fill=C["muted"])

cols = [(40, 250, "Clave en el estado"), (290, 250, "Identidad"), (540, 130, "Rol"), (670, 330, "Ámbito exacto"), (1000, 520, "Por qué ese y no uno más amplio")]
y0 = 108
box(40, y0, 1480, 34, C["ink"], C["ghbg"], rx=6, sw=1)
for x, w, h in cols:
    text(x + 12, y0 + 23, h, size=11.5, weight="700", fill=C["ink"])

yy = y0 + 34
for i, (key, ident, role, scope, why) in enumerate(roles):
    col = C["node"] if key.startswith("node") else (C["py"] if key.startswith("py") else C["k8s"])
    h = 46
    box(40, yy, 1480, h, "#e5e7eb", "#ffffff" if i % 2 == 0 else "#fafafa", rx=0, sw=1)
    A(f'<rect x="40" y="{yy}" width="5" height="{h}" fill="{col}"/>')
    text(52 + 12, yy + 29, key, size=10.5, mono=True, weight="700", fill=col)
    text(290 + 12, yy + 29, ident, size=10.5)
    text(540 + 12, yy + 29, role, size=10.5, mono=True, weight="700")
    text(670 + 12, yy + 29, scope, size=10, mono=True)
    text(1000 + 12, yy + 29, why, size=10.5, fill=C["ink"])
    yy += h

# Lo que nadie tiene
yy += 26
text(40, yy, "Lo que ninguna identidad del pipeline tiene", size=16, weight="700")
yy += 10
noes = [
    ("Crear namespaces", "Es ámbito de clúster. Lo hace el operador a mano; con una raíz terraform/tenancy pasaría a ser código."),
    ("Instalar Helm de ámbito de clúster", "El Operator de ngrok de la fase 3 entra aquí: ningún pipeline puede instalarlo."),
    ("Escribir en el namespace del vecino", "Cerrado por D-056. Antes de él, el CD de Python podía borrar el Deployment de Node."),
    ("Credenciales de administrador del clúster", "El rol es Cluster User, no Cluster Admin. Las locales siguen habilitadas, y eso es P-013."),
    ("Borrar o reconfigurar el ACR", "AcrPush publica; no administra. El usuario administrador del ACR está desactivado."),
    ("Cualquier cosa en la suscripción", "Ningún rol llega al plano de la suscripción: el registro de proveedores es del operador."),
]
for t, d in noes:
    yy += 30
    A(f'<path d="M48,{yy-5} l7,7 l12,-14" fill="none" stroke="{C["warn"]}" stroke-width="2.4"/>')
    text(78, yy, t, size=11.5, weight="700", fill=C["warn"])
    text(470, yy, d, size=11)

# Alta de un consumidor nuevo
yy += 44
text(40, yy, "Dar de alta el microservicio número N", size=16, weight="700")
text(430, yy, "Lo que cuesta hoy añadir otro. Los pasos 1, 3 y 5 son de plataforma; los demás, del equipo del servicio.",
     size=11.5, fill=C["muted"])
yy += 16
pasos = [
    ("1", "Terraform", "Una entrada en el mapa consumers: repositorio, environment, namespace y el prefijo del subject leído de la API de GitHub.", C["azure"]),
    ("2", "GitHub", "Crear el Environment con ese nombre exacto y un revisor obligatorio. Proteger main.", C["gh"]),
    ("3", "Terraform", "apply. Crea su identidad, sus 2 credenciales federadas y sus 3 roles. Nada que tocar en el ACR ni en el clúster.", C["azure"]),
    ("4", "Repositorio", "Escribir sus 5 vars y 3 secrets, que salen ya rellenos de terraform output gh_cli_commands_by_consumer.", C["gh"]),
    ("5", "Clúster", "Crear su namespace. Es el único paso que sigue siendo manual, y el que la fase 3 debería convertir en código.", C["warn"]),
    ("6", "Repositorio", "ci.yml, cd.yml, rollback.yml y un framework.yml que describe la aplicación. El resto lo pone el framework por @v1.", C["gh"]),
]
for n, quien, qué, col in pasos:
    yy += 30
    A(f'<circle cx="54" cy="{yy-5}" r="11" fill="{col}"/>')
    text(54, yy - 1, n, size=11.5, weight="700", fill="#ffffff", anchor="middle")
    text(78, yy, quien, size=11.5, weight="700", fill=col)
    text(190, yy, qué, size=11)

# Nota de frontera
yy += 36
box(40, yy, 1480, 92, C["ink"], C["ghbg"], rx=8)
text(60, yy + 28, "La frontera que esto dibuja", size=13.5, weight="700")
text(60, yy + 52, "El pipeline es Writer dentro de un namespace y nada más. Todo lo que cruza esa línea —namespaces, Ingress, cuotas, operadores— es trabajo de plataforma,", size=11.5)
text(60, yy + 72, "y hoy se hace a mano. Llevarlo a una segunda raíz de Terraform que consuma el clúster en vez de crearlo es lo que recomienda P-017: separar el estado.", size=11.5)

A('</svg>')
svg2 = "\n".join(o2)

html = f"""<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8">
<title>Arquitectura del cluster AKS</title>
<style>
  @page {{ size: A3 landscape; margin: 0; }}
  html, body {{ margin: 0; padding: 0; background: #fff; }}
  .page {{ width: 420mm; height: 297mm; page-break-after: always; overflow: hidden; }}
  .page:last-child {{ page-break-after: auto; }}
  svg {{ display: block; width: 420mm; height: 297mm; }}
</style></head>
<body>
<div class="page">{svg1}</div>
<div class="page">{svg2}</div>
</body></html>
"""

d = os.path.dirname(os.path.abspath(__file__))
destino = os.path.join(d, "arquitectura-cluster.html")
io.open(destino, "w", encoding="utf-8", newline="\n").write(html)
print("escrito", destino)
print("ahora imprimelo a PDF con un navegador Chromium; ver la cabecera de este fichero")
