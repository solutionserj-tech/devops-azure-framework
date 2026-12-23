#!/usr/bin/env node
/**
 * Motor de quality/security gates.
 *
 * Lee los reportes producidos por los controles del run, los normaliza a un
 * modelo comun de hallazgo, resta las excepciones vigentes del consumidor y
 * decide si bloquea.
 *
 * Entrada (variables de entorno):
 *   REPORTS_DIR      directorio con los artefactos descargados del run
 *   POLICY_JSON      politica ya convertida a JSON
 *   EXCEPTIONS_JSON  excepciones del consumidor en JSON (opcional)
 *   CONTROLS         lista separada por comas de controles a evaluar; vacio = todos
 *   FAIL_ON_OVERRIDE severidad que sobreescribe la politica para todos los controles
 *   OUTPUT_JSON      ruta del reporte consolidado a escribir
 *   SUMMARY_MD       ruta del resumen markdown a escribir
 *   FAIL_BUILD       'true' para salir con codigo 1 si hay bloqueantes
 *
 * Salida: reporte JSON, resumen markdown y codigo de salida.
 */
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';

const env = process.env;
const REPORTS_DIR = env.REPORTS_DIR || 'reports';
const OUTPUT_JSON = env.OUTPUT_JSON || 'gate-report.json';
const SUMMARY_MD = env.SUMMARY_MD || 'gate-summary.md';
const FAIL_BUILD = (env.FAIL_BUILD || 'true') === 'true';

const policy = JSON.parse(env.POLICY_JSON || '{}');
const exceptionsDoc = env.EXCEPTIONS_JSON ? JSON.parse(env.EXCEPTIONS_JSON) : { exceptions: [] };

const configErrors = [];

const SEVERITY_ORDER = policy.severity_order || ['unknown', 'low', 'medium', 'high', 'critical'];
const ALL_CONTROLS = ['sast', 'sca', 'secrets', 'image', 'dast'];

/**
 * Un run puede evaluar solo una parte de los controles: el gate de imagen en
 * `main` no vuelve a ejecutar SAST ni SCA del codigo fuente. CONTROLS acota el
 * alcance para que `required_controls` no exija reportes que no corresponden a
 * esa etapa.
 */
const scope = (env.CONTROLS || '')
  .split(',')
  .map((c) => c.trim().toLowerCase())
  .filter(Boolean);

for (const control of scope) {
  if (!ALL_CONTROLS.includes(control)) {
    configErrors.push(`CONTROLS incluye un control desconocido: '${control}'.`);
  }
}

const CONTROLS = scope.length > 0 ? ALL_CONTROLS.filter((c) => scope.includes(c)) : ALL_CONTROLS;
const inScope = (control) => CONTROLS.includes(control);

function rank(severity) {
  const index = SEVERITY_ORDER.indexOf(String(severity).toLowerCase());
  return index === -1 ? 0 : index;
}

/** Convierte el umbral de la politica en una funcion de bloqueo. */
function blocksAt(control) {
  const raw = String(env.FAIL_ON_OVERRIDE || policy.fail_on?.[control] || 'none').toLowerCase();
  if (raw === 'none') return () => false;
  if (raw === 'any') return () => true;
  const threshold = rank(raw);
  return (severity) => rank(severity) >= threshold;
}

// ---------------------------------------------------------------------------
// Descubrimiento de reportes
// ---------------------------------------------------------------------------

function walk(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    configErrors.push(`No se pudo leer ${path}: ${error.message}`);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Normalizadores: cada herramienta -> { control, severity, identifier, scope, location }
// ---------------------------------------------------------------------------

/** CodeQL SARIF: la severidad real vive en properties["security-severity"]. */
function fromSarif(path) {
  const doc = readJson(path);
  if (!doc) return [];
  const findings = [];

  for (const run of doc.runs || []) {
    const rules = new Map();
    const driver = run.tool?.driver;
    for (const rule of [...(driver?.rules || []), ...(run.tool?.extensions || []).flatMap((e) => e.rules || [])]) {
      rules.set(rule.id, rule);
    }

    for (const result of run.results || []) {
      const rule = rules.get(result.ruleId) || {};
      const score = Number(rule.properties?.['security-severity']);
      let severity;
      if (!Number.isNaN(score)) {
        severity = score >= 9 ? 'critical' : score >= 7 ? 'high' : score >= 4 ? 'medium' : 'low';
      } else {
        severity = { error: 'high', warning: 'medium', note: 'low' }[result.level] || 'unknown';
      }
      const loc = result.locations?.[0]?.physicalLocation;
      findings.push({
        control: 'sast',
        tool: driver?.name || 'sarif',
        identifier: result.ruleId || 'unknown-rule',
        severity,
        title: result.message?.text || result.ruleId || '',
        scope: loc?.artifactLocation?.uri || '',
        location: loc ? `${loc.artifactLocation?.uri}:${loc.region?.startLine ?? 0}` : '',
      });
    }
  }
  return findings;
}

/** Trivy JSON (fs o image). */
function fromTrivy(path, control) {
  const doc = readJson(path);
  if (!doc) return [];
  const findings = [];

  for (const result of doc.Results || []) {
    for (const vuln of result.Vulnerabilities || []) {
      findings.push({
        control,
        tool: 'trivy',
        identifier: vuln.VulnerabilityID,
        severity: String(vuln.Severity || 'unknown').toLowerCase(),
        title: vuln.Title || vuln.VulnerabilityID,
        scope: `${vuln.PkgName}@${vuln.InstalledVersion}`,
        location: result.Target || '',
        fixedVersion: vuln.FixedVersion || '',
      });
    }
  }
  return findings;
}

/** Gitleaks JSON: todo secreto detectado es critico por definicion. */
function fromGitleaks(path) {
  const doc = readJson(path);
  if (!Array.isArray(doc)) return [];
  return doc.map((item) => ({
    control: 'secrets',
    tool: 'gitleaks',
    identifier: item.RuleID || 'secret',
    severity: 'critical',
    title: item.Description || item.RuleID || 'secreto detectado',
    scope: item.File || '',
    location: `${item.File || ''}:${item.StartLine ?? 0}`,
    commit: item.Commit || '',
  }));
}

/**
 * OWASP ZAP (informe JSON tradicional, `zap-baseline.py -J`).
 *
 * ZAP no usa la escala de severidades del resto: clasifica por `riskcode`, donde
 * 3 es High, 2 Medium, 1 Low y 0 Informational. No existe Critical, asi que un
 * umbral `critical` para este control no bloquearia nunca nada.
 *
 * A diferencia de los otros normalizadores, este NO devuelve [] cuando no
 * reconoce el fichero: un JSON valido con otra forma se registra como error de
 * configuracion. La razon es UNI-14 de `docs/pruebas.md`: el fail-closed cubre
 * el informe que falta, no el informe que no se sabe leer, y un parser mudo
 * convierte un cambio de formato en cero hallazgos y un gate en verde. Los otros
 * tres normalizadores siguen teniendo ese hueco; este no lo repite.
 */
function fromZap(path) {
  const doc = readJson(path);
  if (!doc) return [];
  if (!Array.isArray(doc.site)) {
    configErrors.push(
      `No se reconoce el formato de ${path}: se esperaba un informe de ZAP con 'site' como lista. ` +
        'Un control que no se sabe leer no es un control que paso.',
    );
    return [];
  }

  const bySeverity = { 3: 'high', 2: 'medium', 1: 'low', 0: 'unknown' };
  const findings = [];

  for (const site of doc.site) {
    for (const alert of site.alerts || []) {
      const instances = alert.instances || [];
      findings.push({
        control: 'dast',
        tool: `zap${doc['@version'] ? ` ${doc['@version']}` : ''}`,
        identifier: alert.pluginid || alert.alertRef || 'zap-alert',
        severity: bySeverity[Number(alert.riskcode)] || 'unknown',
        title: alert.alert || alert.name || 'alerta sin nombre',
        scope: site['@name'] || '',
        location: instances[0]?.uri || site['@name'] || '',
        instances: instances.length || Number(alert.count) || 0,
        cwe: alert.cweid && alert.cweid !== '-1' ? `CWE-${alert.cweid}` : '',
      });
    }
  }
  return findings;
}

const files = walk(REPORTS_DIR);
const findings = [];
const controlsSeen = new Set();

for (const file of files) {
  const name = basename(file).toLowerCase();
  if (name === 'gitleaks-report.json') {
    controlsSeen.add('secrets');
    findings.push(...fromGitleaks(file));
  } else if (name === 'trivy-sca.json') {
    controlsSeen.add('sca');
    findings.push(...fromTrivy(file, 'sca'));
  } else if (name === 'trivy-image.json') {
    controlsSeen.add('image');
    findings.push(...fromTrivy(file, 'image'));
  } else if (name === 'dast-report.json') {
    controlsSeen.add('dast');
    findings.push(...fromZap(file));
  } else if (name.endsWith('.sarif') && !name.startsWith('trivy-')) {
    controlsSeen.add('sast');
    findings.push(...fromSarif(file));
  }
}

// ---------------------------------------------------------------------------
// Excepciones
// ---------------------------------------------------------------------------

const today = new Date(env.GATE_TODAY || new Date().toISOString().slice(0, 10));
const requiredFields = policy.exceptions?.require_fields || [];
const maxAgeDays = Number(policy.exceptions?.max_age_days || 0);

const activeExceptions = [];
const expiredExceptions = [];

for (const exception of exceptionsDoc.exceptions || []) {
  const missing = requiredFields.filter((f) => !exception[f]);
  if (missing.length > 0) {
    configErrors.push(
      `Excepcion ${exception.id || '(sin id)'} invalida: faltan campos obligatorios [${missing.join(', ')}].`,
    );
    continue;
  }
  if (!CONTROLS.includes(exception.control)) {
    configErrors.push(`Excepcion ${exception.id}: control '${exception.control}' desconocido.`);
    continue;
  }

  const expires = new Date(exception.expires);
  if (Number.isNaN(expires.getTime())) {
    configErrors.push(`Excepcion ${exception.id}: 'expires' no es una fecha valida.`);
    continue;
  }
  if (expires < today) {
    expiredExceptions.push(exception);
    continue;
  }
  if (maxAgeDays > 0) {
    const days = Math.ceil((expires - today) / 86_400_000);
    if (days > maxAgeDays) {
      configErrors.push(
        `Excepcion ${exception.id}: vence en ${days} dias, por encima del maximo de ${maxAgeDays}.`,
      );
      continue;
    }
  }
  activeExceptions.push(exception);
}

function matchingException(finding) {
  return activeExceptions.find(
    (e) =>
      e.control === finding.control &&
      e.identifier === finding.identifier &&
      (!e.scope || e.scope === finding.scope),
  );
}

// ---------------------------------------------------------------------------
// Evaluacion
// ---------------------------------------------------------------------------

const evaluated = findings
  .filter((finding) => inScope(finding.control))
  .map((finding) => {
    const exception = matchingException(finding);
    const wouldBlock = blocksAt(finding.control)(finding.severity);
    return {
      ...finding,
      blocking: wouldBlock && !exception,
      suppressedBy: exception ? exception.id : null,
    };
  });

const blocking = evaluated.filter((f) => f.blocking);
const suppressed = evaluated.filter((f) => f.suppressedBy);

for (const control of (policy.required_controls || []).filter(inScope)) {
  if (!controlsSeen.has(control)) {
    configErrors.push(
      `Falta el reporte del control obligatorio '${control}'. Un control que no se ejecuto no es un control que paso.`,
    );
  }
}

const byControl = {};
for (const control of CONTROLS) {
  const all = evaluated.filter((f) => f.control === control);
  byControl[control] = {
    executed: controlsSeen.has(control),
    threshold: String(env.FAIL_ON_OVERRIDE || policy.fail_on?.[control] || 'none'),
    total: all.length,
    blocking: all.filter((f) => f.blocking).length,
    suppressed: all.filter((f) => f.suppressedBy).length,
  };
}

const status = blocking.length === 0 && configErrors.length === 0 ? 'pass' : 'fail';

const report = {
  status,
  generatedAt: new Date().toISOString(),
  policy: policy.metadata?.name || 'unknown',
  controls: CONTROLS,
  totals: {
    findings: evaluated.length,
    blocking: blocking.length,
    suppressed: suppressed.length,
    configErrors: configErrors.length,
  },
  byControl,
  blockingFindings: blocking.slice(0, 100),
  suppressedFindings: suppressed.slice(0, 100),
  expiredExceptions,
  configErrors,
};

writeFileSync(OUTPUT_JSON, `${JSON.stringify(report, null, 2)}\n`);

// ---------------------------------------------------------------------------
// Resumen legible
// ---------------------------------------------------------------------------

const lines = [];
lines.push(`### Security gate — ${status === 'pass' ? 'PASS' : 'FAIL'}`);
lines.push('');
lines.push('| Control | Ejecutado | Umbral | Hallazgos | Bloqueantes | Exceptuados |');
lines.push('| --- | --- | --- | --- | --- | --- |');
for (const control of CONTROLS) {
  const c = byControl[control];
  lines.push(
    `| ${control} | ${c.executed ? 'si' : 'NO'} | ${c.threshold} | ${c.total} | ${c.blocking} | ${c.suppressed} |`,
  );
}
lines.push('');

if (configErrors.length > 0) {
  lines.push('#### Errores de configuracion del gate');
  lines.push('');
  for (const e of configErrors) lines.push(`- ${e}`);
  lines.push('');
}

if (blocking.length > 0) {
  lines.push('#### Hallazgos bloqueantes');
  lines.push('');
  lines.push('| Control | Severidad | Identificador | Ubicacion / paquete |');
  lines.push('| --- | --- | --- | --- |');
  for (const f of blocking.slice(0, 50)) {
    lines.push(`| ${f.control} | ${f.severity} | ${f.identifier} | ${f.location || f.scope} |`);
  }
  if (blocking.length > 50) lines.push(`| … | | | y ${blocking.length - 50} mas |`);
  lines.push('');
}

if (suppressed.length > 0) {
  lines.push('#### Hallazgos suprimidos por excepcion vigente');
  lines.push('');
  for (const f of suppressed.slice(0, 50)) {
    lines.push(`- \`${f.identifier}\` (${f.control}/${f.severity}) — excepcion ${f.suppressedBy}`);
  }
  lines.push('');
}

if (expiredExceptions.length > 0) {
  lines.push('#### Excepciones vencidas (ya no suprimen)');
  lines.push('');
  for (const e of expiredExceptions) lines.push(`- ${e.id} — vencio el ${e.expires} — responsable ${e.owner}`);
  lines.push('');
}

const summary = `${lines.join('\n')}\n`;
writeFileSync(SUMMARY_MD, summary);
process.stdout.write(summary);

if (env.GITHUB_OUTPUT) {
  const out = [
    `gate-status=${status}`,
    `blocking-count=${blocking.length}`,
    `suppressed-count=${suppressed.length}`,
    `findings-count=${evaluated.length}`,
    `report-path=${OUTPUT_JSON}`,
  ].join('\n');
  writeFileSync(env.GITHUB_OUTPUT, `${out}\n`, { flag: 'a' });
}

if (status === 'fail') {
  for (const e of configErrors) process.stdout.write(`::error::${e}\n`);
  for (const f of blocking.slice(0, 20)) {
    process.stdout.write(
      `::error::[${f.control}] ${f.severity.toUpperCase()} ${f.identifier} en ${f.location || f.scope}\n`,
    );
  }
  if (FAIL_BUILD) {
    process.stdout.write(`::error::Security gate FALLIDO: ${blocking.length} hallazgo(s) bloqueante(s).\n`);
    process.exit(1);
  }
}
