#!/usr/bin/env node
/**
 * Verificacion de contrato del framework. Falla si:
 *  - un reusable workflow no se dispara exclusivamente por workflow_call
 *  - un reusable workflow no esta documentado en docs/workflows.md
 *  - un job carece de timeout-minutes o de bloque permissions
 *  - un reusable workflow se ubica en un subdirectorio de .github/workflows
 *  - una composite action carece de README
 *  - el nombre de un artefacto no casa con lo que el gate consolida
 *  - una plantilla de referencia usa una variable que el despliegue no sustituye
 */
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

const WORKFLOW_DIR = '.github/workflows';
const ACTIONS_DIR = '.github/actions';
const DOCS = 'docs/workflows.md';

const errors = [];
const checked = [];

function fail(file, message) {
  errors.push(`${file}: ${message}`);
}

// 1. Ningun workflow puede vivir en un subdirectorio: GitHub los rechaza.
for (const entry of readdirSync(WORKFLOW_DIR)) {
  if (statSync(join(WORKFLOW_DIR, entry)).isDirectory()) {
    fail(join(WORKFLOW_DIR, entry), 'los subdirectorios de .github/workflows no son referenciables por GitHub Actions');
  }
}

const docs = existsSync(DOCS) ? readFileSync(DOCS, 'utf8') : '';
if (!docs) {
  errors.push(`${DOCS}: no existe`);
}

const workflows = readdirSync(WORKFLOW_DIR).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'));

for (const file of workflows) {
  const path = join(WORKFLOW_DIR, file);
  const content = readFileSync(path, 'utf8');
  const isReusable = file.startsWith('reusable-');

  if (isReusable) {
    checked.push(file);

    if (!/^\s{2}workflow_call:/m.test(content)) {
      fail(path, 'un reusable workflow debe declarar `on: workflow_call`');
    }
    for (const trigger of ['push:', 'pull_request:', 'schedule:']) {
      if (new RegExp(`^\\s{2}${trigger}`, 'm').test(content)) {
        fail(path, `un reusable workflow no debe dispararse por \`${trigger}\``);
      }
    }
    if (!docs.includes(file)) {
      fail(path, `no esta documentado en ${DOCS}`);
    }
  }

  const jobCount = (content.match(/^ {2}[a-z0-9][a-z0-9-]*:\n/gm) ?? []).length;
  const timeoutCount = (content.match(/^ {4}timeout-minutes:/gm) ?? []).length;
  const permissionsCount = (content.match(/^ {4}permissions:/gm) ?? []).length;

  if (jobCount > 0) {
    if (timeoutCount === 0) fail(path, 'ningun job declara timeout-minutes');
    if (permissionsCount === 0) fail(path, 'ningun job declara permissions');
  }
}

// 2. Los nombres de artefacto tienen que casar con el patron que consolida el gate.
//    El gate descarga por patron, no por nombre: un artefacto que no casa no llega, y un
//    control sin reporte se trata como no ejecutado y bloquea. Al reves, un artefacto pesado
//    que si case se descargaria en cada gate sin servir para nada.
//    Esto ya paso: el SAST subia su SARIF como `sast-sarif`, que no casa con `*report*`.
const GATE_WORKFLOW = join(WORKFLOW_DIR, 'reusable-security-gates.yml');
if (existsSync(GATE_WORKFLOW)) {
  const gate = readFileSync(GATE_WORKFLOW, 'utf8');
  const patternMatch = gate.match(/^ {6}artifacts-pattern:[\s\S]*?^ {8}default: '(.+)'$/m);
  if (!patternMatch) {
    fail(GATE_WORKFLOW, 'no se encuentra el default de artifacts-pattern');
  } else {
    const pattern = patternMatch[1];
    // Glob simple: solo `*`. Basta para el patron que usa el gate.
    const rx = new RegExp(`^${pattern.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);

    // Artefactos que el gate TIENE que ver, con el input que los nombra.
    const consumed = [
      ['reusable-sast.yml', 'artifact-name'],
      ['reusable-sca.yml', 'artifact-name'],
      ['reusable-secrets.yml', 'artifact-name'],
      ['reusable-docker-build.yml', 'scan-artifact-name'],
    ];
    // Artefactos que el gate NO debe arrastrar: la imagen pesa cientos de MB.
    const excluded = [
      ['reusable-ci.yml', 'artifact-name'],
      ['reusable-docker-build.yml', 'artifact-name'],
    ];

    const defaultOf = (file, input) => {
      const path = join(WORKFLOW_DIR, file);
      if (!existsSync(path)) return null;
      const content = readFileSync(path, 'utf8');
      const m = content.match(new RegExp(`^ {6}${input}:[\\s\\S]*?^ {8}default: (.+)$`, 'm'));
      return m ? m[1].trim().replace(/^['"]|['"]$/g, '') : null;
    };

    for (const [file, input] of consumed) {
      const name = defaultOf(file, input);
      if (name === null) {
        fail(join(WORKFLOW_DIR, file), `no se encuentra el default de ${input}`);
      } else if (!rx.test(name)) {
        fail(
          join(WORKFLOW_DIR, file),
          `el artefacto '${name}' no casa con el patron '${pattern}' del gate: el control se trataria como no ejecutado`,
        );
      }
    }

    for (const [file, input] of excluded) {
      const name = defaultOf(file, input);
      if (name !== null && rx.test(name)) {
        fail(
          join(WORKFLOW_DIR, file),
          `el artefacto '${name}' casa con el patron '${pattern}' del gate y no deberia: el gate lo descargaria en cada ejecucion`,
        );
      }
    }
  }
}

// 3. Las plantillas de referencia solo pueden usar variables que el despliegue sustituye.
//    `manifests-path` las aplica tras pasarlas por envsubst con una lista explicita. Una
//    variable fuera de esa lista llega literal al cluster: `name: ${APP_NAME}` no es un
//    nombre valido y `kubectl apply` falla. Las marcas que el consumidor renombra a mano
//    no se escriben como ${...}, justamente para que no se confundan con estas.
const REFERENCE_TEMPLATES = 'templates/kubernetes';
const DEPLOY_WORKFLOW = join(WORKFLOW_DIR, 'reusable-aks-deploy.yml');
if (existsSync(REFERENCE_TEMPLATES) && existsSync(DEPLOY_WORKFLOW)) {
  const deploy = readFileSync(DEPLOY_WORKFLOW, 'utf8');
  const listMatch = deploy.match(/^\s*vars='([^']+)'$/m);
  if (!listMatch) {
    fail(DEPLOY_WORKFLOW, 'no se encuentra la lista de variables de envsubst');
  } else {
    const allowed = new Set(listMatch[1].match(/\$\{[A-Z_]+\}/g) ?? []);
    if (allowed.size === 0) fail(DEPLOY_WORKFLOW, 'la lista de variables de envsubst esta vacia');
    for (const file of readdirSync(REFERENCE_TEMPLATES)) {
      if (!file.endsWith('.yaml') && !file.endsWith('.yml')) continue;
      const path = join(REFERENCE_TEMPLATES, file);
      const used = new Set(readFileSync(path, 'utf8').match(/\$\{[A-Z_]+\}/g) ?? []);
      for (const v of used) {
        if (!allowed.has(v)) {
          fail(
            path,
            `usa ${v}, que ${DEPLOY_WORKFLOW} no sustituye: llegaria literal al cluster. ` +
              'Si es una marca para renombrar a mano, escribela sin ${}.',
          );
        }
      }
    }
  }
}

// 4. Toda composite action debe estar documentada con su README.
if (existsSync(ACTIONS_DIR)) {
  for (const action of readdirSync(ACTIONS_DIR)) {
    const dir = join(ACTIONS_DIR, action);
    if (!statSync(dir).isDirectory()) continue;
    if (!existsSync(join(dir, 'action.yml'))) fail(dir, 'falta action.yml');
    if (!existsSync(join(dir, 'README.md'))) fail(dir, 'falta README.md');
    if (!docs.includes(action)) fail(dir, `no esta documentada en ${DOCS}`);
  }
}

if (errors.length > 0) {
  console.error('Validacion de contratos FALLIDA:\n');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(`Validacion de contratos OK (${checked.length} reusable workflows verificados):`);
for (const f of checked) console.log(`  - ${f}`);
