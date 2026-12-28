#!/usr/bin/env python3
"""Comprueba que unos manifiestos renderizados conservan el endurecimiento.

Por que existe: la plantilla de `actions/k8s-manifests` es ahora la unica
definicion del Deployment para los consumidores que usan
`manifests-source: framework`. Si alguien relaja `runAsNonRoot`, quita una sonda
o deja `readOnlyRootFilesystem` fuera, ningun otro control del framework lo nota:
actionlint no mira manifiestos, el gate mira vulnerabilidades y
`validate-yaml.py` solo comprueba que el YAML parsee. Aqui se afirma el
contenido.

Se ejecuta en `framework-checks.yml` contra la salida real de la action, en un
runner de GitHub, de modo que no hace falta ni Azure ni un cluster.

Uso: verify-rendered-manifests.py <directorio> [--app-name NOMBRE]
"""
import argparse
import os
import sys

try:
    import yaml
except ImportError:
    sys.exit("ERROR: falta PyYAML. Instalalo con: python3 -m pip install pyyaml")


def load(directory):
    docs = {}
    for name in sorted(os.listdir(directory)):
        if not name.endswith(('.yaml', '.yml')):
            continue
        with open(os.path.join(directory, name), encoding='utf-8') as fh:
            for doc in yaml.safe_load_all(fh.read()):
                if doc:
                    docs[doc['kind']] = doc
    return docs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('directory')
    ap.add_argument('--app-name', default=None)
    args = ap.parse_args()

    docs = load(args.directory)
    failures = []

    def check(name, condition, detail=''):
        if condition:
            print('  OK    %s' % name)
        else:
            print('  FALLA %s %s' % (name, detail))
            failures.append(name)

    check('existe el Deployment', 'Deployment' in docs)
    check('existe el Service', 'Service' in docs)

    if failures:
        print('\nNo se puede continuar sin ambos manifiestos.')
        return 1

    # El Ingress es opcional: solo se renderiza si el despliegue trae host y la
    # aplicacion declara path. Cuando esta, se comprueba que apunta al Service
    # que existe y no a un nombre inventado, que es el fallo que dejaria un path
    # publico devolviendo 503 sin que nada falle en el despliegue.
    if 'Ingress' in docs:
        ing = docs['Ingress']
        rules = (ing.get('spec') or {}).get('rules') or []
        paths = rules[0].get('http', {}).get('paths', []) if rules else []
        backend = paths[0].get('backend', {}).get('service', {}) if paths else {}
        svc = docs.get('Service') or {}
        check('el Ingress declara host', bool(rules and rules[0].get('host')))
        check('el Ingress declara un path absoluto',
              bool(paths) and str(paths[0].get('path', '')).startswith('/'),
              str(paths[0].get('path')) if paths else '(sin paths)')
        check('el Ingress apunta al Service renderizado',
              backend.get('name') == (svc.get('metadata') or {}).get('name'),
              '%s != %s' % (backend.get('name'), (svc.get('metadata') or {}).get('name')))
        check('el Ingress apunta al puerto del Service',
              backend.get('port', {}).get('number')
              == ((svc.get('spec') or {}).get('ports') or [{}])[0].get('port'))

    dep = docs['Deployment']
    svc = docs['Service']
    spec = dep['spec']
    pod = spec['template']['spec']
    cnt = pod['containers'][0]
    pod_sc = pod.get('securityContext', {})
    cnt_sc = cnt.get('securityContext', {})

    print('Endurecimiento del pod:')
    check('runAsNonRoot', pod_sc.get('runAsNonRoot') is True)
    check('runAsUser distinto de 0', pod_sc.get('runAsUser') not in (None, 0))
    check('seccompProfile RuntimeDefault',
          pod_sc.get('seccompProfile', {}).get('type') == 'RuntimeDefault')
    check('automountServiceAccountToken false',
          pod.get('automountServiceAccountToken') is False)

    print('Endurecimiento del contenedor:')
    check('allowPrivilegeEscalation false', cnt_sc.get('allowPrivilegeEscalation') is False)
    check('readOnlyRootFilesystem', cnt_sc.get('readOnlyRootFilesystem') is True)
    check('privileged false', cnt_sc.get('privileged') is False)
    check('capabilities.drop incluye ALL', 'ALL' in (cnt_sc.get('capabilities', {}).get('drop') or []))

    print('Disponibilidad y sondas:')
    check('maxUnavailable 0',
          spec.get('strategy', {}).get('rollingUpdate', {}).get('maxUnavailable') == 0)
    for probe in ('startupProbe', 'readinessProbe', 'livenessProbe'):
        check(probe, probe in cnt)
    check('replicas es entero', isinstance(spec.get('replicas'), int),
          '(un string haria fallar el apply)')

    print('Imagen y recursos:')
    check('imagen por digest', '@sha256:' in str(cnt.get('image', '')),
          '(recibido: %s)' % cnt.get('image'))
    for key in ('requests', 'limits'):
        res = cnt.get('resources', {}).get(key, {})
        check('resources.%s con cpu y memoria' % key, bool(res.get('cpu')) and bool(res.get('memory')))

    print('Sistema de archivos:')
    mounts = [m.get('mountPath') for m in cnt.get('volumeMounts') or []]
    check('/tmp montado (lo exige readOnlyRootFilesystem)', '/tmp' in mounts)

    print('Trazabilidad:')
    ann = dep.get('metadata', {}).get('annotations', {}) or {}
    for suffix in ('commit', 'image-digest', 'run-url', 'deployed-at', 'deployed-by'):
        check('anotacion %s' % suffix, any(k.endswith('/' + suffix) for k in ann))

    print('Coherencia Deployment / Service:')
    sel = spec.get('selector', {}).get('matchLabels', {})
    check('el selector del Service coincide con el del Deployment',
          svc['spec'].get('selector') == sel,
          '(service=%s deployment=%s)' % (svc['spec'].get('selector'), sel))
    port_names = {p.get('name') for p in cnt.get('ports') or []}
    check('targetPort del Service apunta a un puerto con nombre del contenedor',
          svc['spec']['ports'][0].get('targetPort') in port_names,
          '(targetPort=%s, puertos=%s)' % (svc['spec']['ports'][0].get('targetPort'), port_names))
    check('el puerto del Service es entero', isinstance(svc['spec']['ports'][0].get('port'), int))

    if args.app_name:
        check('el Deployment se llama como la aplicacion',
              dep['metadata']['name'] == args.app_name,
              '(%s)' % dep['metadata']['name'])
        check('el contenedor se llama como la aplicacion',
              cnt.get('name') == args.app_name, '(%s)' % cnt.get('name'))

    print('')
    if failures:
        for name in failures:
            print('::error::manifiesto renderizado sin %s' % name)
        print('Comprobaciones fallidas: %d' % len(failures))
        return 1
    print('Todas las comprobaciones del manifiesto renderizado pasan.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
