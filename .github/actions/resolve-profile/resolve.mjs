#!/usr/bin/env node
/**
 * Resuelve el perfil declarativo del consumidor y lo convierte en la
 * configuracion que `reusable-release.yml` reenvia a sus cuatro etapas.
 *
 * Por que existe (P-018, D-047, R-025): hoy el consumidor rellena a mano 44 de
 * los 58 inputs del orquestador, y `workflow_call` solo valida tipo y
 * obligatoriedad. Un `replicas: 0`, un `health-path` sin barra inicial o un
 * `smoke.container-port` que no es el que expone el contenedor pasan la
 * resolucion del `uses:` y fallan mucho despues, ya dentro del job o en el
 * cluster. Un fichero con forma propia si se puede comprobar entero, y de una
 * vez, antes de construir nada.
 *
 * Precedencia, y es deliberadamente simple: **el perfil manda**. Para cada
 * clave que el perfil declara, se usa el valor del perfil; para las que no
 * declara, el input del workflow. Sin perfil, la configuracion es exactamente
 * la de los inputs y no se valida nada, de modo que un consumidor que todavia
 * no ha migrado ejecuta bit a bit lo de antes. Esa es la unica forma de que
 * `v1` siga siendo un alias movil sin romper a nadie (D-024, R-005).
 *
 * Entrada por variables de entorno:
 *   PROFILE_JSON  El perfil ya convertido de YAML a JSON. Vacio = sin perfil.
 *   INPUTS_JSON   `toJSON(inputs)` del orquestador.
 *   PROFILE_PATH  Ruta del perfil, solo para los mensajes de error.
 * Salida:
 *   `config` en GITHUB_OUTPUT: JSON con una clave por input del orquestador.
 */

import { appendFileSync } from 'node:fs';

const PROFILE_VERSION = 1;

// --- Especificacion del perfil ---------------------------------------------
// Cada entrada ata una ruta del perfil al input del orquestador que alimenta.
// `scripts/validate-contracts.mjs` comprueba que esta tabla y lo que el
// orquestador reenvia no se separen (CON-13): una sin la otra es un
// input que el perfil no puede expresar, o una clave del perfil que no llega
// a ninguna parte.
const SPEC = [
  // --- app ---
  ['app.name', 'app-name', 'string'],
  ['app.component', 'component', 'string'],
  ['app.part-of', 'part-of', 'string'],
  ['app.version', 'app-version', 'string'],

  // --- runtime ---
  ['runtime.kind', 'runtime', 'enum', ['node', 'python']],
  ['runtime.version', 'runtime-version', 'string'],
  ['runtime.working-directory', 'working-directory', 'string'],
  ['runtime.cache-dependency-path', 'cache-dependency-path', 'string'],
  ['runtime.commands.install', 'install-command', 'string'],
  ['runtime.commands.lint', 'lint-command', 'string'],
  ['runtime.commands.build', 'build-command', 'string'],
  ['runtime.commands.typecheck', 'typecheck-command', 'string'],
  ['runtime.commands.test-unit', 'test-unit-command', 'string'],
  ['runtime.commands.test-integration', 'test-integration-command', 'string'],
  ['runtime.commands.coverage', 'coverage-command', 'string'],
  ['runtime.coverage-path', 'coverage-path', 'string'],

  // --- image ---
  ['image.context', 'context', 'string'],
  ['image.dockerfile', 'dockerfile', 'string'],
  ['image.name', 'image-name', 'string'],

  // --- service ---
  ['service.container-port', 'container-port', 'port'],
  ['service.name', 'service-name', 'string'],
  ['service.port', 'service-port', 'port'],
  ['service.health-path', 'health-path', 'path'],
  ['service.root-path', 'root-path', 'path'],
  // Por donde responde la aplicacion cuando se publica. Es forma y no
  // coordenada: el path forma parte de su contrato con quien la llama, y la
  // aplicacion tiene que saberlo para construir sus propias URL. Con QUE se
  // publica -el host y el controlador- si es coordenada, y va mas abajo.
  ['service.public-path', 'public-path', 'path'],
  ['service.expected-root-body', 'expected-root-body', 'string'],

  // --- resources ---
  ['resources.replicas', 'replicas', 'positive-int'],
  ['resources.cpu-request', 'cpu-request', 'quantity'],
  ['resources.cpu-limit', 'cpu-limit', 'quantity'],
  ['resources.memory-request', 'memory-request', 'quantity'],
  ['resources.memory-limit', 'memory-limit', 'quantity'],
  ['resources.grace-period', 'grace-period', 'non-negative-int'],

  // --- deployment ---
  ['deployment.container-name', 'container-name', 'string'],
  ['deployment.manifests-source', 'manifests-source', 'enum', ['repo', 'framework', 'none']],
  ['deployment.manifests-path', 'manifests-path', 'string'],
  ['deployment.rollout-timeout', 'rollout-timeout', 'duration'],
  ['deployment.rollback-on-failure', 'rollback-on-failure', 'bool'],
  ['deployment.env', 'extra-env', 'env-map'],

  // --- checks ---
  ['checks.min-coverage', 'min-coverage', 'percent'],
  ['checks.exceptions-path', 'exceptions-path', 'string'],
  ['checks.smoke.enabled', 'smoke-image', 'bool'],
  ['checks.smoke.container-port', 'smoke-container-port', 'port'],
  ['checks.smoke.host-port', 'smoke-host-port', 'port'],
  ['checks.smoke.env', 'smoke-env', 'env-map'],
  ['checks.dast.enabled', 'dast', 'bool'],
  ['checks.dast.zap-version', 'zap-version', 'string'],
  ['checks.dast.spider-minutes', 'dast-spider-minutes', 'non-negative-int'],
  ['checks.image-scan.severity', 'scan-severity', 'severity-list'],
  ['checks.image-scan.fail-on-findings', 'fail-on-image-findings', 'bool'],
];

// Inputs que NO son forma de la aplicacion sino coordenadas de invocacion: de
// donde sale la imagen, a que cluster va y quien aprueba. Cambian por entorno,
// no por aplicacion, y por eso siguen viniendo del `with:` del consumidor —casi
// todos desde `vars` del repositorio—. Meterlos en un fichero versionado seria
// mover al codigo algo que pertenece al despliegue.
const INVOCATION_ONLY = [
  'skip-ci', 'image-tag', 'additional-tags', 'acr-name', 'environment',
  'aks-cluster', 'resource-group', 'namespace', 'deployment-name', 'runs-on',
  'profile', 'public-host', 'ingress-class',
];

// --- Utilidades -------------------------------------------------------------
const errors = [];
const fail = (msg) => errors.push(msg);

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const QUANTITY_RE = /^[0-9]+(\.[0-9]+)?(m|k|Ki|M|Mi|G|Gi|T|Ti|P|Pi|E|Ei)?$/;
const DURATION_RE = /^[0-9]+(s|m|h)$/;
const SEVERITIES = new Set(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'UNKNOWN']);

function readPath(obj, path) {
  let node = obj;
  for (const part of path.split('.')) {
    if (node === null || typeof node !== 'object' || Array.isArray(node)) return undefined;
    if (!Object.hasOwn(node, part)) return undefined;
    node = node[part];
  }
  return node;
}

/** Serializa un mapa de entorno al formato CLAVE=valor por linea que esperan
 *  las etapas. El mapa es lo que se puede comprobar; la cadena es solo como
 *  viaja. */
function envMapToString(value, where) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(`\`${where}\` tiene que ser un mapa CLAVE: valor, no ${describe(value)}.`);
    return '';
  }
  const lines = [];
  for (const [k, v] of Object.entries(value)) {
    if (!KEY_RE.test(k)) {
      fail(`\`${where}.${k}\` no es un nombre de variable de entorno valido.`);
      continue;
    }
    if (v === null || typeof v === 'object') {
      fail(`\`${where}.${k}\` tiene que ser un escalar, no ${describe(v)}.`);
      continue;
    }
    const text = String(v);
    if (text.includes('\n')) {
      fail(`\`${where}.${k}\` no puede contener saltos de linea.`);
      continue;
    }
    lines.push(`${k}=${text}`);
  }
  return lines.join('\n');
}

function describe(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'una lista';
  return `un ${typeof value}`;
}

function asInt(value, where) {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^-?[0-9]+$/.test(value.trim())) return Number(value.trim());
  fail(`\`${where}\` tiene que ser un numero entero; llego ${JSON.stringify(value)}.`);
  return null;
}

/** Convierte y comprueba un valor del perfil. Devuelve lo que se reenvia a la
 *  etapa, ya en el tipo que su input declara. */
function coerce(value, kind, where, enumValues) {
  switch (kind) {
    case 'string':
      if (value === null || typeof value === 'object') {
        fail(`\`${where}\` tiene que ser texto, no ${describe(value)}.`);
        return '';
      }
      return String(value);

    case 'enum': {
      const text = String(value);
      if (!enumValues.includes(text)) {
        fail(`\`${where}\` vale \`${text}\` y solo admite: ${enumValues.join(', ')}.`);
        return enumValues[0];
      }
      return text;
    }

    case 'bool':
      if (typeof value === 'boolean') return value;
      if (value === 'true') return true;
      if (value === 'false') return false;
      fail(`\`${where}\` tiene que ser \`true\` o \`false\`; llego ${JSON.stringify(value)}.`);
      return false;

    case 'port': {
      const n = asInt(value, where);
      if (n === null) return '';
      if (n < 1 || n > 65535) fail(`\`${where}\` vale ${n}: un puerto va de 1 a 65535.`);
      return String(n);
    }

    case 'positive-int': {
      const n = asInt(value, where);
      if (n === null) return '';
      if (n < 1) fail(`\`${where}\` vale ${n}, y tiene que ser 1 o mas.`);
      return String(n);
    }

    case 'non-negative-int': {
      const n = asInt(value, where);
      if (n === null) return '';
      if (n < 0) fail(`\`${where}\` vale ${n}, y no puede ser negativo.`);
      return String(n);
    }

    case 'percent': {
      if (typeof value !== 'number' || Number.isNaN(value)) {
        fail(`\`${where}\` tiene que ser un numero de 0 a 100; llego ${JSON.stringify(value)}.`);
        return 0;
      }
      if (value < 0 || value > 100) fail(`\`${where}\` vale ${value}: el rango es 0 a 100.`);
      return value;
    }

    case 'path': {
      const text = String(value);
      if (!text.startsWith('/')) {
        fail(`\`${where}\` vale \`${text}\` y tiene que empezar por \`/\`.`);
      }
      return text;
    }

    case 'quantity': {
      const text = String(value);
      if (!QUANTITY_RE.test(text)) {
        fail(`\`${where}\` vale \`${text}\`, que no es una cantidad de Kubernetes (\`500m\`, \`256Mi\`).`);
      }
      return text;
    }

    case 'duration': {
      const text = String(value);
      if (!DURATION_RE.test(text)) {
        fail(`\`${where}\` vale \`${text}\`, y tiene que ser un numero seguido de s, m o h (\`180s\`).`);
      }
      return text;
    }

    case 'severity-list': {
      const text = String(value);
      const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
      if (parts.length === 0) fail(`\`${where}\` esta vacio.`);
      for (const p of parts) {
        if (!SEVERITIES.has(p)) {
          fail(`\`${where}\` incluye \`${p}\`, que no es una severidad: ${[...SEVERITIES].join(', ')}.`);
        }
      }
      return parts.join(',');
    }

    case 'env-map':
      return envMapToString(value, where);

    default:
      throw new Error(`tipo desconocido en la especificacion: ${kind}`);
  }
}

/** Toda clave del perfil que la especificacion no conoce es un error, no un
 *  valor ignorado en silencio. Es la comprobacion que mas trabajo ahorra: una
 *  errata en `relicas` hoy se descubre viendo dos replicas en el cluster. */
function findUnknownKeys(profile) {
  const known = new Set();
  // Las hojas de la especificacion. Dentro de una hoja no se sigue bajando:
  // `deployment.env` es un mapa cuyas claves las elige el consumidor, y
  // tratarlas como secciones desconocidas convertiria cada variable de entorno
  // en un error.
  const leaves = new Set(SPEC.map(([path]) => path));
  for (const [path] of SPEC) {
    const parts = path.split('.');
    for (let i = 1; i <= parts.length; i += 1) known.add(parts.slice(0, i).join('.'));
  }
  const unknown = [];
  const walk = (node, prefix) => {
    if (node === null || typeof node !== 'object' || Array.isArray(node)) return;
    for (const key of Object.keys(node)) {
      const full = prefix ? `${prefix}.${key}` : key;
      if (full === 'version') continue;
      if (!known.has(full)) { unknown.push(full); continue; }
      if (leaves.has(full)) continue;
      walk(node[key], full);
    }
  };
  walk(profile, '');
  return unknown;
}

// --- Resolucion -------------------------------------------------------------
function resolve(profile, inputs) {
  // El array es de modulo porque `coerce` y sus ayudantes informan desde muy
  // adentro; se vacia en cada resolucion para que dos llamadas seguidas —las
  // pruebas— no se contaminen.
  errors.length = 0;

  const config = { ...inputs };
  const fromProfile = [];

  if (!profile) return { config, fromProfile, usedProfile: false, errors };

  if (profile.version !== PROFILE_VERSION) {
    fail(`\`version\` tiene que ser ${PROFILE_VERSION}; llego ${JSON.stringify(profile.version)}.`);
  }

  for (const key of findUnknownKeys(profile)) {
    fail(`\`${key}\` no existe en el perfil. Revisa la ortografia o consulta el README de la action.`);
  }

  for (const [path, out, kind, enumValues] of SPEC) {
    const raw = readPath(profile, path);
    if (raw === undefined) continue;
    config[out] = coerce(raw, kind, path, enumValues);
    fromProfile.push(out);
  }

  // Derivaciones: dos inputs que describen la misma cosa no deberian poder
  // discrepar. El smoke levanta ESTA imagen, asi que si el perfil no dice otra
  // cosa, el puerto del smoke es el puerto del servicio. Hoy son dos inputs
  // independientes y nada impide que difieran (R-025).
  if (readPath(profile, 'service.container-port') !== undefined
      && readPath(profile, 'checks.smoke.container-port') === undefined) {
    config['smoke-container-port'] = config['container-port'];
    fromProfile.push('smoke-container-port');
  }

  // Coherencias que ningun input puede comprobar por su cuenta.
  if (config['manifests-source'] === 'framework' && !config['app-name']) {
    fail('`deployment.manifests-source` es `framework`, que renderiza la plantilla del framework, '
      + 'pero no hay `app.name`: el manifiesto saldria sin nombre y `kubectl apply` lo rechazaria.');
  }
  const cpuReq = config['cpu-request'];
  const cpuLim = config['cpu-limit'];
  if (cpuReq && cpuLim && cpuReq.endsWith('m') && cpuLim.endsWith('m')
      && Number.parseInt(cpuReq, 10) > Number.parseInt(cpuLim, 10)) {
    fail(`\`resources.cpu-request\` (${cpuReq}) es mayor que \`resources.cpu-limit\` (${cpuLim}): el pod no programa.`);
  }
  if (config['smoke-image'] === false && config['dast'] === true) {
    fail('`checks.dast.enabled` es `true` con `checks.smoke.enabled` en `false`, y el baseline de ZAP '
      + 'necesita el mismo arranque del contenedor que el smoke.');
  }

  // Si la aplicacion se expone bajo un prefijo, tiene que SERVIR bajo ese
  // prefijo. Nadie reescribe la ruta: ni el Ingress del framework, ni el
  // operador que lo traduce. Lo que el cliente pide es lo que llega al
  // contenedor, asi que un `public-path: /py` con un `health-path: /health`
  // significa que la sonda de Kubernetes acierta y el publico recibe un 404.
  //
  // Es el fallo que nada mas detecta: el Deployment arranca sano, el rollout
  // termina en verde y el agujero solo se ve pidiendo la URL publica a mano.
  const publicPath = config['public-path'];
  if (publicPath && publicPath !== '/') {
    const under = (p) => p === publicPath || p.startsWith(`${publicPath}/`);
    for (const [key, where] of [['health-path', 'service.health-path'], ['root-path', 'service.root-path']]) {
      const value = config[key];
      if (value && !under(value)) {
        fail(`\`service.public-path\` es \`${publicPath}\` pero \`${where}\` es \`${value}\`, que no cuelga de el. `
          + 'Nadie reescribe la ruta entre el cliente y el contenedor: lo que se pide es lo que llega. '
          + `Si la aplicacion sirve bajo \`${publicPath}\`, esta ruta tiene que empezar por \`${publicPath}/\`.`);
      }
    }
  }

  return { config, fromProfile, usedProfile: true, errors };
}

// --- Entrada ----------------------------------------------------------------
function main() {
  const profilePath = process.env.PROFILE_PATH || '';
  const profileJson = (process.env.PROFILE_JSON || '').trim();
  const inputsJson = process.env.INPUTS_JSON || '{}';

  let inputs;
  try {
    inputs = JSON.parse(inputsJson);
  } catch (err) {
    console.error(`::error::No se pudieron leer los inputs del orquestador: ${err.message}`);
    process.exit(1);
  }

  let profile = null;
  if (profileJson && profileJson !== 'null') {
    try {
      profile = JSON.parse(profileJson);
    } catch (err) {
      console.error(`::error::\`${profilePath}\` no es YAML valido: ${err.message}`);
      process.exit(1);
    }
    if (profile === null || typeof profile !== 'object' || Array.isArray(profile)) {
      console.error(`::error::\`${profilePath}\` tiene que ser un mapa en la raiz.`);
      process.exit(1);
    }
  }

  const { config, fromProfile, usedProfile } = resolve(profile, inputs);

  if (errors.length > 0) {
    console.error(`::error::El perfil \`${profilePath}\` tiene ${errors.length} problema(s). `
      + 'Ninguno habria parado la resolucion del `uses:`, y todos habrian fallado mas tarde:');
    for (const e of errors) console.error(`::error::  - ${e}`);
    writeSummary({ profilePath, usedProfile, fromProfile, errors });
    process.exit(1);
  }

  // Un input que ni el perfil ni el consumidor aportan y que nadie puede
  // inventar. Se comprueba aqui y no con `required: true` porque puede llegar
  // por dos caminos.
  //
  // Se exige **solo a quien tiene hueco para el en su propio contrato**, y la
  // condicion no es un parche: desde D-051 esta composite la invocan tres
  // workflows, y `image-name` solo significa algo en el que construye la
  // imagen. `reusable-ci.yml` no declara ese input, porque un CI no construye
  // imagenes; exigirselo paraba el CI anidado dentro del release, donde el
  // perfil llega vacio a proposito -`prepare` ya lo resolvio y le pasa los 13
  // valores resueltos como inputs-. La condicion lo deriva del contrato del
  // llamante en vez de de una lista aparte que habria que mantener: si la clave
  // esta entre sus inputs, el llamante la usa y se le exige; si no esta, no la
  // usa y pedirsela es inventarse un requisito suyo (D-053).
  //
  // No afloja la garantia donde importa: el orquestador declara `image-name`
  // entre sus inputs, asi que `toJSON(inputs)` siempre lleva la clave y la
  // comprobacion sigue corriendo ahi. Que siga llevandola lo sostiene CON-13.
  if ('image-name' in inputs && !config['image-name']) {
    console.error('::error::No hay nombre de imagen: declara `image.name` en el perfil o pasa '
      + '`image-name` en el `with:`.');
    process.exit(1);
  }

  const output = process.env.GITHUB_OUTPUT;
  if (output) {
    appendFileSync(output, `config<<__EOF__\n${JSON.stringify(config)}\n__EOF__\n`);
  }
  writeSummary({ profilePath, usedProfile, fromProfile, errors: [] });
  console.log(usedProfile
    ? `Perfil \`${profilePath}\` aplicado: ${fromProfile.length} valores salen del perfil.`
    : 'Sin perfil: la configuracion es la de los inputs, sin cambios.');
}

function writeSummary({ profilePath, usedProfile, fromProfile, errors: errs }) {
  const path = process.env.GITHUB_STEP_SUMMARY;
  if (!path) return;
  const lines = ['## Perfil del consumidor', ''];
  if (!usedProfile) {
    lines.push('Sin perfil declarativo: los 49 valores de forma salen de los inputs del `with:`.',
      'Migrar a un perfil los deja en un fichero con esquema, comprobado entero antes de construir (P-018).');
  } else if (errs.length > 0) {
    lines.push(`\`${profilePath}\` **no valida**. ${errs.length} problema(s):`, '');
    for (const e of errs) lines.push(`- ${e.replace(/`/g, '`')}`);
  } else {
    lines.push(`\`${profilePath}\` valida. **${fromProfile.length}** de ${SPEC.length} valores de forma `
      + 'salen del perfil; el resto toma el valor por defecto del framework.');
  }
  lines.push('');
  appendFileSync(path, lines.join('\n'));
}

export { SPEC, INVOCATION_ONLY, PROFILE_VERSION, resolve };

if (process.env.RESOLVE_PROFILE_AS_LIBRARY !== 'true') {
  main();
}
