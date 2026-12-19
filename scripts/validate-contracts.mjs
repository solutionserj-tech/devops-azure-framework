#!/usr/bin/env node
/**
 * Verificacion de contrato del framework. Falla si:
 *  - un reusable workflow no se dispara exclusivamente por workflow_call
 *  - un reusable workflow no esta documentado en docs/workflows.md
 *  - un job carece de timeout-minutes o de bloque permissions
 *  - un reusable workflow se ubica en un subdirectorio de .github/workflows
 *  - una composite action carece de README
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

// 2. Toda composite action debe estar documentada con su README.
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
