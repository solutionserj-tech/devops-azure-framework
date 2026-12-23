#!/usr/bin/env node
/**
 * Pruebas del motor de gates. Se ejecutan con el runner nativo de Node
 * (`node --test tests/`) para no introducir dependencias en el framework.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const GATE = join(here, '..', '.github', 'actions', 'security-gate', 'gate.mjs');

const POLICY = {
  version: 1,
  metadata: { name: 'baseline-devsecops' },
  severity_order: ['unknown', 'low', 'medium', 'high', 'critical'],
  fail_on: { secrets: 'any', sast: 'high', sca: 'high', image: 'high', dast: 'low' },
  required_controls: ['sast', 'sca', 'secrets'],
  exceptions: {
    max_age_days: 90,
    require_fields: ['id', 'control', 'identifier', 'justification', 'owner', 'expires'],
  },
};

function runGate({
  fixture,
  exceptions = { version: 1, exceptions: [] },
  policy = POLICY,
  today = '2026-12-18',
  controls = '',
}) {
  const workdir = mkdtempSync(join(tmpdir(), 'gate-'));
  const outputJson = join(workdir, 'gate-report.json');
  const result = spawnSync(process.execPath, [GATE], {
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHUB_OUTPUT: join(workdir, 'github_output'),
      REPORTS_DIR: join(here, 'fixtures', fixture),
      CONTROLS: controls,
      POLICY_JSON: JSON.stringify(policy),
      EXCEPTIONS_JSON: JSON.stringify(exceptions),
      FAIL_ON_OVERRIDE: '',
      OUTPUT_JSON: outputJson,
      SUMMARY_MD: join(workdir, 'gate-summary.md'),
      FAIL_BUILD: 'true',
      GATE_TODAY: today,
    },
  });
  const report = JSON.parse(readFileSync(outputJson, 'utf8'));
  rmSync(workdir, { recursive: true, force: true });
  return { ...result, report };
}

test('un run limpio pasa el gate y sale con codigo 0', () => {
  const { status, report } = runGate({ fixture: 'clean' });
  assert.equal(status, 0);
  assert.equal(report.status, 'pass');
  assert.equal(report.totals.blocking, 0);
});

test('un secreto detectado bloquea con umbral "any"', () => {
  const { status, report } = runGate({ fixture: 'dirty' });
  assert.equal(status, 1);
  assert.equal(report.status, 'fail');
  assert.equal(report.byControl.secrets.blocking, 1);
});

test('SAST: bloquea security-severity 9.8 y no bloquea 3.1', () => {
  const { report } = runGate({ fixture: 'dirty' });
  assert.equal(report.byControl.sast.total, 2);
  assert.equal(report.byControl.sast.blocking, 1);
  assert.equal(report.blockingFindings.find((f) => f.control === 'sast').identifier, 'js/sql-injection');
});

test('SCA: bloquea CRITICAL y no bloquea MEDIUM con umbral high', () => {
  const { report } = runGate({ fixture: 'dirty' });
  assert.equal(report.byControl.sca.total, 2);
  assert.equal(report.byControl.sca.blocking, 1);
});

test('una excepcion vigente suprime el hallazgo correspondiente', () => {
  const { report } = runGate({
    fixture: 'dirty',
    exceptions: {
      version: 1,
      exceptions: [
        {
          id: 'EXC-2026-001',
          control: 'sca',
          identifier: 'CVE-2026-1111',
          scope: 'ejemplo@1.0.0',
          justification: 'Codigo vulnerable no alcanzable',
          owner: '@responsable',
          expires: '2027-01-15',
        },
      ],
    },
  });
  assert.equal(report.byControl.sca.blocking, 0);
  assert.equal(report.byControl.sca.suppressed, 1);
});

test('una excepcion vencida deja de suprimir y se reporta', () => {
  const { report } = runGate({
    fixture: 'dirty',
    exceptions: {
      version: 1,
      exceptions: [
        {
          id: 'EXC-2025-009',
          control: 'sca',
          identifier: 'CVE-2026-1111',
          justification: 'Vencida',
          owner: '@responsable',
          expires: '2026-01-01',
        },
      ],
    },
  });
  assert.equal(report.byControl.sca.blocking, 1);
  assert.equal(report.expiredExceptions.length, 1);
});

test('una excepcion sin justificacion es un error de configuracion y falla el gate', () => {
  const { status, report } = runGate({
    fixture: 'clean',
    exceptions: {
      version: 1,
      exceptions: [
        { id: 'EXC-BAD', control: 'sca', identifier: 'CVE-X', owner: '@a', expires: '2027-01-01' },
      ],
    },
  });
  assert.equal(status, 1);
  assert.equal(report.status, 'fail');
  assert.match(report.configErrors[0], /justification/);
});

test('una excepcion mas alla de max_age_days se rechaza', () => {
  const { report } = runGate({
    fixture: 'clean',
    exceptions: {
      version: 1,
      exceptions: [
        {
          id: 'EXC-LARGA',
          control: 'sca',
          identifier: 'CVE-X',
          justification: 'Permanente',
          owner: '@a',
          expires: '2030-01-01',
        },
      ],
    },
  });
  assert.match(report.configErrors[0], /maximo de 90/);
});

test('falta el reporte de un control obligatorio: el gate falla', () => {
  const { status, report } = runGate({
    fixture: 'clean',
    policy: { ...POLICY, required_controls: ['sast', 'sca', 'secrets', 'image'] },
  });
  assert.equal(status, 1);
  assert.match(report.configErrors[0], /image/);
});

test('el reporte expone totales y umbral por control', () => {
  const { report } = runGate({ fixture: 'dirty' });
  assert.equal(report.byControl.secrets.threshold, 'any');
  assert.equal(report.byControl.sast.threshold, 'high');
  assert.equal(report.totals.findings, 5);
  assert.equal(report.totals.blocking, 3);
});

test('CONTROLS acota el alcance: solo se evalua el control de imagen', () => {
  const { status, report } = runGate({
    fixture: 'image-only',
    controls: 'image',
    policy: { ...POLICY, required_controls: ['image'] },
  });
  assert.equal(status, 1);
  assert.deepEqual(report.controls, ['image']);
  assert.equal(report.byControl.image.total, 2);
  assert.equal(report.byControl.image.blocking, 1); // HIGH bloquea, LOW no
  assert.equal(report.byControl.sast, undefined);
});

test('CONTROLS ignora los hallazgos de controles fuera de alcance', () => {
  const { status, report } = runGate({
    fixture: 'dirty',
    controls: 'image',
    policy: { ...POLICY, required_controls: [] },
  });
  assert.equal(status, 0);
  assert.equal(report.totals.findings, 0);
});

test('CONTROLS con un valor desconocido es un error de configuracion', () => {
  const { status, report } = runGate({ fixture: 'clean', controls: 'inexistente' });
  assert.equal(status, 1);
  assert.match(report.configErrors.join(' '), /control desconocido/);
});

test('DAST: con umbral low bloquean los riskcode 1 y el 0 informativo no', () => {
  // La fixture es la salida REAL de ZAP 2.17.1 contra la imagen del consumidor de
  // Python: tres alertas con riskcode 1, 1 y 0. No hay ningun Medium, que es
  // justamente el motivo de que el umbral de este control sea `low`.
  const { status, report } = runGate({
    fixture: 'dast',
    controls: 'dast',
    policy: { ...POLICY, required_controls: ['dast'] },
  });
  assert.equal(status, 1);
  assert.equal(report.byControl.dast.threshold, 'low');
  assert.equal(report.byControl.dast.total, 3);
  assert.equal(report.byControl.dast.blocking, 2);
});

test('DAST: con umbral medium ese mismo informe habria pasado: el verde vacio de R-022', () => {
  const { status, report } = runGate({
    fixture: 'dast',
    controls: 'dast',
    policy: { ...POLICY, fail_on: { ...POLICY.fail_on, dast: 'medium' }, required_controls: ['dast'] },
  });
  assert.equal(status, 0);
  assert.equal(report.byControl.dast.total, 3);
  assert.equal(report.byControl.dast.blocking, 0);
});

test('DAST: riskcode 3 se normaliza a high y bloquea con cualquier umbral util', () => {
  const { status, report } = runGate({
    fixture: 'dast-high',
    controls: 'dast',
    policy: { ...POLICY, fail_on: { ...POLICY.fail_on, dast: 'high' }, required_controls: ['dast'] },
  });
  assert.equal(status, 1);
  assert.equal(report.byControl.dast.blocking, 1);
  assert.equal(report.blockingFindings[0].severity, 'high');
  assert.equal(report.blockingFindings[0].identifier, '40018');
  assert.equal(report.blockingFindings[0].control, 'dast');
});

test('DAST: una excepcion vigente por pluginid suprime su alerta y deja las demas', () => {
  const { status, report } = runGate({
    fixture: 'dast',
    controls: 'dast',
    policy: { ...POLICY, required_controls: ['dast'] },
    exceptions: {
      version: 1,
      exceptions: [
        {
          id: 'EXC-DAST-1',
          control: 'dast',
          identifier: '10021',
          justification: 'cabecera pendiente de anadir en el middleware; la API no sirve HTML ni descargas',
          owner: '@equipo',
          created: '2026-12-20',
          expires: '2027-01-15',
        },
      ],
    },
    today: '2026-12-23',
  });
  // Quedan dos hallazgos riskcode 1: suprimir uno NO deja el gate en verde, y esa
  // es la gracia. Una excepcion tapa lo que nombra, no el control entero.
  assert.equal(status, 1);
  assert.equal(report.byControl.dast.suppressed, 1);
  assert.equal(report.byControl.dast.blocking, 1);
  assert.equal(report.suppressedFindings[0].identifier, '10021');
});

test('DAST: un informe con otra forma es error de configuracion, no cero hallazgos', () => {
  const { status, report } = runGate({
    fixture: 'dast-roto',
    controls: 'dast',
    policy: { ...POLICY, required_controls: ['dast'] },
  });
  assert.equal(status, 1);
  assert.match(report.configErrors.join(' '), /No se reconoce el formato/);
  assert.equal(report.byControl.dast.total, 0);
});
