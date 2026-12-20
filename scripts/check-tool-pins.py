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


def latest(repo):
    url = 'https://api.github.com/repos/%s/releases/latest' % repo
    req = urllib.request.Request(url, headers={
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'devops-azure-framework-pin-check',
    })
    tok = os.environ.get('GITHUB_TOKEN')
    if tok:
        req.add_header('Authorization', 'Bearer %s' % tok)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            tag = json.load(resp).get('tag_name') or ''
    except urllib.error.HTTPError as e:
        return None, 'HTTP %s al consultar %s' % (e.code, repo)
    except Exception as e:  # noqa: BLE001
        return None, '%s al consultar %s' % (type(e).__name__, repo)
    return tag.lstrip('v'), None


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
