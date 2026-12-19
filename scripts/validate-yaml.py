#!/usr/bin/env python3
"""Valida que todo YAML del repositorio parsee.

Por que existe: actionlint analiza los workflows de `.github/workflows/`, pero NO
los manifiestos de las composite actions (`.github/actions/*/action.yml`), y
`validate-contracts.mjs` solo comprueba que esos manifiestos existan, no que sean
YAML valido. Un manifiesto que no parsea no falla en ninguna de las dos
comprobaciones y solo revienta cuando un consumidor lo resuelve via `@v1`, con el
error en el runner del consumidor y no en el de este repositorio.

Caso real que motivo el guardarrail: en `setup-node/action.yml` la descripcion
`description: 'true' si la cache...` empezaba por un escalar entrecomillado
seguido de mas texto, lo que YAML rechaza.
"""
import os
import sys

try:
    import yaml
except ImportError:
    sys.exit("ERROR: falta PyYAML. Instalalo con: python3 -m pip install pyyaml")

EXCLUDED_DIRS = {".git", "node_modules", ".venv", "dist", "coverage"}
EXTENSIONS = (".yml", ".yaml")

def main() -> int:
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    failures = []
    checked = 0

    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in EXCLUDED_DIRS]
        for name in sorted(filenames):
            if not name.endswith(EXTENSIONS):
                continue
            path = os.path.join(dirpath, name)
            rel = os.path.relpath(path, root).replace(os.sep, "/")
            checked += 1
            try:
                with open(path, encoding="utf-8") as handle:
                    list(yaml.safe_load_all(handle.read()))
            except Exception as error:  # noqa: BLE001 - se reporta tal cual
                detail = " ".join(str(error).split())
                failures.append((rel, detail))
                print("::error file=%s::YAML invalido: %s" % (rel, detail))

    print("")
    print("Archivos YAML analizados: %d" % checked)
    if failures:
        print("Archivos con error: %d" % len(failures))
        for rel, detail in failures:
            print("  - %s: %s" % (rel, detail))
        return 1
    if checked == 0:
        print("ERROR: no se encontro ningun archivo YAML; revisa la ruta.")
        return 1
    print("Todos los archivos YAML parsean correctamente.")
    return 0

if __name__ == "__main__":
    sys.exit(main())
