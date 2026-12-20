#!/usr/bin/env python3
"""Compara las versiones de herramientas fijadas en el framework con la ultima release.

Por que existe (R-009, P-008): el framework fija Trivy, Gitleaks, yq y kubectl por
numero de version dentro de cadenas de texto, no en `uses:`, asi que Dependabot no
los ve. Una version fijada que deja de existir rompe el pipeline en silencio: ya
paso con Trivy 0.58.1, que no existia y devolvia 404 en la descarga.

No actualiza nada por su cuenta. Solo informa, para que la decision de subir una
version de un escaner de seguridad siga siendo de una persona.

Salida: 0 si todo esta al dia, 1 si hay algo desfasado o no se pudo comprobar.
Con --format=markdown escribe una tabla apta para el resumen del job.
"""
import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# name, repositorio upstream, archivo donde esta el pin, patron con un grupo.
TOOLS = [
    ('trivy', 'aquasecurity/trivy',
     '.github/actions/setup-trivy/action.yml',
     r"default: '([0-9]+\.[0-9]+\.[0-9]+)'"),
    ('gitleaks', 'gitleaks/gitleaks',
     '.github/workflows/reusable-secrets.yml',
     r"default: '?v?([0-9]+\.[0-9]+\.[0-9]+)'?"),
    ('yq', 'mikefarah/yq',
     '.github/actions/security-gate/action.yml',
     r"YQ_VERSION=v([0-9]+\.[0-9]+\.[0-9]+)"),
    ('kubectl', 'kubernetes/kubernetes',
     '.github/workflows/reusable-aks-deploy.yml',
     r"default: v([0-9]+\.[0-9]+\.[0-9]+)"),
]


def pinned(path, pattern):
    full = os.path.join(ROOT, path)
    if not os.path.exists(full):
        return None, 'no existe %s' % path
    with open(full, encoding='utf-8') as fh:
        m = re.search(pattern, fh.read())
    if not m:
        return None, 'no se encontro el pin en %s' % path
    return m.group(1), None


# Codigos que merecen reintento: 429 y los 5xx son transitorios, y un 403 puede
# ser un limite secundario.
RETRYABLE = (403, 429, 500, 502, 503, 504)
ATTEMPTS = 3

# Caso real: `aquasecurity` (Trivy) tiene una lista de IPs permitidas en su
# organizacion, y rechaza con 403 la peticion AUTENTICADA que sale de un runner de
# GitHub Actions. La misma peticion sin token pasa, porque la lista solo filtra
# accesos autenticados a recursos de la organizacion. Reintentar con el token no
# arregla nada; hay que reintentar sin el.
SIN_TOKEN = ('ip allow list', 'ip allowlist')


def _api_message(e):
    """El motivo que da la propia API, que es lo unico que distingue un limite de un veto."""
    try:
        body = json.loads(e.read().decode('utf-8', 'replace'))
    except Exception:  # noqa: BLE001
        return ''
    msg = body.get('message') or ''
    return msg.split('. ')[0][:120]


def latest(repo):
    url = 'https://api.github.com/repos/%s/releases/latest' % repo
    tok = os.environ.get('GITHUB_TOKEN') or os.environ.get('GH_TOKEN')
    last = None
    for attempt in range(1, ATTEMPTS + 1):
        req = urllib.request.Request(url, headers={
            'Accept': 'application/vnd.github+json',
            'User-Agent': 'devops-azure-framework-pin-check',
        })
        if tok:
            req.add_header('Authorization', 'Bearer %s' % tok)
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                tag = json.load(resp).get('tag_name') or ''
            return tag.lstrip('v'), None
        except urllib.error.HTTPError as e:
            detalle = _api_message(e)
            resto = e.headers.get('x-ratelimit-remaining') if e.headers else None
            last = 'HTTP %s al consultar %s' % (e.code, repo)
            if detalle:
                last += ' (%s)' % detalle
            if resto is not None:
                last += ' [peticiones restantes: %s]' % resto
            if e.code == 404:
                # El repositorio no existe o no publica releases: reintentar no cambia nada.
                return None, last
            if e.code == 403 and tok and any(x in detalle.lower() for x in SIN_TOKEN):
                # La lista de IPs de la organizacion rechaza la peticion autenticada.
                # Se reintenta sin token: leer releases de un repositorio publico no
                # necesita credenciales.
                tok = None
                continue
            if e.code not in RETRYABLE:
                return None, last
        except Exception as e:  # noqa: BLE001
            last = '%s al consultar %s' % (type(e).__name__, repo)
        if attempt < ATTEMPTS:
            time.sleep(2 ** attempt)
    return None, '%s tras %d intentos' % (last, ATTEMPTS)


def as_tuple(v):
    try:
        return tuple(int(x) for x in v.split('.'))
    except (ValueError, AttributeError):
        return ()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--format', choices=('text', 'markdown'), default='text')
    args = ap.parse_args()

    rows = []
    problems = 0
    for name, repo, path, pattern in TOOLS:
        cur, err = pinned(path, pattern)
        if err:
            rows.append((name, '?', '?', 'no comprobable: ' + err))
            problems += 1
            print('::warning::%s: %s' % (name, err))
            continue
        up, err = latest(repo)
        if err:
            rows.append((name, cur, '?', 'no comprobable: ' + err))
            problems += 1
            print('::warning::%s: %s' % (name, err))
            continue
        if cur == up:
            rows.append((name, cur, up, 'al dia'))
        elif as_tuple(cur) and as_tuple(up) and as_tuple(cur) > as_tuple(up):
            rows.append((name, cur, up, 'fijada por delante de la ultima release'))
            problems += 1
            print('::warning::%s fijado en %s, por delante de la ultima release %s' % (name, cur, up))
        else:
            rows.append((name, cur, up, 'desfasada'))
            problems += 1
            print('::warning::%s fijado en %s; ultima release %s' % (name, cur, up))

    width = max(len(r[0]) for r in rows)
    if args.format == 'markdown':
        print('')
        print('| Herramienta | Fijada | Ultima release | Estado |')
        print('| --- | --- | --- | --- |')
        for name, cur, up, state in rows:
            print('| `%s` | `%s` | `%s` | %s |' % (name, cur, up, state))
        print('')
    else:
        print('')
        for name, cur, up, state in rows:
            print('  %-*s  fijada=%-10s ultima=%-10s %s' % (width, name, cur, up, state))
        print('')

    if problems:
        print('Herramientas que requieren atencion: %d' % problems)
        print('Subir la version de un escaner es una decision humana: revisa el')
        print('changelog antes de mover el pin, y recuerda que mover `v1` alcanza')
        print('a todos los consumidores a la vez.')
        return 1
    print('Todas las versiones fijadas coinciden con la ultima release.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
