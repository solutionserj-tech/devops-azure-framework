#!/usr/bin/env node
/**
 * Verificacion de contrato del framework.
 *
 * Cada comprobacion se identifica por su ID del catalogo de pruebas
 * (docs/pruebas.md, nivel N2), y ese ID es el unico nombre que tiene: no hay una
 * numeracion propia de este fichero. Los bloques no aparecen en orden numerico
 * porque el orden lo manda la dependencia entre ellos, no el catalogo; CON-15
 * comprueba que las dos listas no se separen.
 *
 * Falla si:
 *  - CON-01  un reusable workflow se ubica en un subdirectorio de .github/workflows
 *  - CON-02  el nombre de un artefacto no casa con lo que el gate consolida
 *  - CON-03  un reusable workflow no se dispara exclusivamente por workflow_call
 *  - CON-04  un reusable workflow no esta documentado en docs/workflows.md
 *  - CON-05  un job carece de timeout-minutes o de bloque permissions
 *  - CON-06  una composite action carece de README
 *  - CON-07  una plantilla de referencia usa una variable que el despliegue no sustituye
 *  - CON-08  un check requerido por la proteccion de rama no existe o no corre en pull request
 *  - CON-09  una composite usa una action de terceros que dependabot.yml no vigila
 *  - CON-10  una misma action de terceros convive en dos versiones mayores distintas
 *  - CON-13  la especificacion del perfil y lo que el orquestador reenvia se separan
 *  - CON-14  la documentacion declara mal cuantas referencias `@v1` a composites hay
 *  - CON-15  el catalogo y este fichero no declaran las mismas comprobaciones
 *  - CON-16  un reusable lee una clave de configuracion que SPEC no declara
 *  - CON-17  una descripcion lleva una expresion que el runner intentara evaluar
 *
 * CON-11 y CON-12 estan en el catalogo como pendientes y no se comprueban aqui.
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

// CON-01. Ningun workflow puede vivir en un subdirectorio: GitHub los rechaza.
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

    // CON-03. Un reusable solo puede dispararse por workflow_call: un `push` anadido
    //         por descuido haria que el framework se ejecute a si mismo.
    if (!/^\s{2}workflow_call:/m.test(content)) {
      fail(path, 'un reusable workflow debe declarar `on: workflow_call`');
    }
    for (const trigger of ['push:', 'pull_request:', 'schedule:']) {
      if (new RegExp(`^\\s{2}${trigger}`, 'm').test(content)) {
        fail(path, `un reusable workflow no debe dispararse por \`${trigger}\``);
      }
    }
    // CON-04. Anadir un reusable sin documentarlo rompe el build a proposito.
    if (!docs.includes(file)) {
      fail(path, `no esta documentado en ${DOCS}`);
    }
  }

  const jobCount = (content.match(/^ {2}[a-z0-9][a-z0-9-]*:\n/gm) ?? []).length;
  const timeoutCount = (content.match(/^ {4}timeout-minutes:/gm) ?? []).length;
  const permissionsCount = (content.match(/^ {4}permissions:/gm) ?? []).length;

  // CON-05. Un job sin timeout puede colgarse seis horas; uno sin `permissions`
  //         hereda los del llamante, que es justo lo que no debe pasar.
  if (jobCount > 0) {
    if (timeoutCount === 0) fail(path, 'ningun job declara timeout-minutes');
    if (permissionsCount === 0) fail(path, 'ningun job declara permissions');
  }
}

// CON-02. Los nombres de artefacto tienen que casar con el patron que consolida el gate.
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

// CON-07. Las plantillas de referencia solo pueden usar variables que el despliegue sustituye.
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

// CON-08. Los contextos de la proteccion de rama tienen que existir y correr en pull request.
//    Un contexto mal escrito no da error al aplicarlo: GitHub acepta cualquier cadena y deja el
//    PR esperando un check que nunca llega, y deshacerlo exige volver a Settings. Esto ya paso
//    dos veces en este repositorio: nombres cortos inventados (`ci`, `sast`, `sca`, `secrets`,
//    `gates`) que no correspondian a ningun job, y `Versiones fijadas`, que existe pero sale de
//    un workflow con solo `schedule` y `workflow_dispatch`.
//    El nombre que publica GitHub para un job que invoca un reusable es `<llamante> / <llamado>`;
//    de los contextos del consumidor solo la mitad derecha vive aqui, y es la que se verifica.
const PROTECTION = {
  'docs/examples/branch-protection-framework.json': 'framework-checks.yml',
  'docs/examples/branch-protection-consumidor.json': null,
};

function jobNames(file) {
  const out = [];
  let inJobs = false;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (/^jobs:\s*$/.test(line)) { inJobs = true; continue; }
    if (inJobs && /^\S/.test(line)) inJobs = false;
    if (!inJobs) continue;
    const job = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (job) { out.push({ id: job[1], name: null }); continue; }
    const nm = line.match(/^ {4}name:\s{1,}(.+?)\s*$/);
    if (nm && out.length && out[out.length - 1].name === null) {
      out[out.length - 1].name = nm[1].replace(/^['"]|['"]$/g, '');
    }
  }
  return out.map((j) => j.name || j.id);
}

const runsOnPullRequest = (file) => /^ {2}pull_request:/m.test(readFileSync(file, 'utf8'));

// Catalogo: nombre de job -> workflows de este repo que lo declaran.
const jobCatalog = new Map();
for (const file of workflows) {
  for (const name of jobNames(join(WORKFLOW_DIR, file))) {
    if (!jobCatalog.has(name)) jobCatalog.set(name, []);
    jobCatalog.get(name).push(file);
  }
}

for (const [payload, ownWorkflow] of Object.entries(PROTECTION)) {
  if (!existsSync(payload)) { fail(payload, 'no existe'); continue; }
  let contexts;
  try {
    contexts = JSON.parse(readFileSync(payload, 'utf8')).required_status_checks.contexts;
  } catch {
    fail(payload, 'no es JSON valido o no declara required_status_checks.contexts');
    continue;
  }
  if (!Array.isArray(contexts) || contexts.length === 0) {
    fail(payload, 'required_status_checks.contexts esta vacio: la proteccion no exigiria ningun check');
    continue;
  }

  for (const context of contexts) {
    // De `<llamante> / <llamado>` solo el llamado se declara en este repositorio.
    const local = context.includes(' / ') ? context.split(' / ').pop() : context;
    const declaredIn = jobCatalog.get(local);
    if (!declaredIn) {
      fail(payload, `el contexto '${context}' no corresponde a ningun job de ${WORKFLOW_DIR}: el PR esperaria un check que nunca llega`);
      continue;
    }
    // Un contexto sin ' / ' lo produce un workflow propio, que tiene que correr en PR.
    if (!context.includes(' / ') && !declaredIn.some((f) => runsOnPullRequest(join(WORKFLOW_DIR, f)))) {
      fail(payload, `el contexto '${context}' sale de ${declaredIn.join(', ')}, que no se dispara por pull_request: exigirlo bloquearia todos los PR`);
    }
  }

  // Al reves: un job nuevo en el workflow propio no puede quedarse fuera de la exigencia en silencio.
  if (ownWorkflow) {
    for (const name of jobNames(join(WORKFLOW_DIR, ownWorkflow))) {
      if (!contexts.includes(name)) {
        fail(payload, `el job '${name}' de ${ownWorkflow} no figura entre los checks requeridos: correria sin gobernar el merge`);
      }
    }
  }
}

// CON-06. Toda composite action debe estar documentada con su README.
if (existsSync(ACTIONS_DIR)) {
  for (const action of readdirSync(ACTIONS_DIR)) {
    const dir = join(ACTIONS_DIR, action);
    if (!statSync(dir).isDirectory()) continue;
    if (!existsSync(join(dir, 'action.yml'))) fail(dir, 'falta action.yml');
    if (!existsSync(join(dir, 'README.md'))) fail(dir, 'falta README.md');
    if (!docs.includes(action)) fail(dir, `no esta documentada en ${DOCS}`);
  }
}

// CON-09. Una composite que referencia una action de terceros tiene que estar en dependabot.yml.
//    Dependabot necesita UNA entrada por directorio: `directory: /` solo mira
//    `.github/workflows/`, y el manifiesto de una composite vive en
//    `.github/actions/<nombre>/action.yml`, fuera de ese arbol. El punto ciego importa mas que
//    en los workflows, porque lo que el consumidor ejecuta sale sobre todo de las composites.
//    Esto ya paso: el PR #1 de Dependabot subio `setup-node` en framework-checks.yml —el CI
//    propio, que no alcanza a ningun consumidor— y dejo en @v4 la composite que si usan
//    reusable-ci.yml y reusable-sast.yml.
const DEPENDABOT = '.github/dependabot.yml';
if (!existsSync(DEPENDABOT)) {
  fail(DEPENDABOT, 'no existe: las actions de terceros quedarian sin vigilar');
} else {
  const cfg = readFileSync(DEPENDABOT, 'utf8');
  const cubiertos = new Set(
    [...cfg.matchAll(/^\s*directory:\s*['"]?([^'"\s]+)['"]?\s*$/gm)].map((m) => m[1].replace(/\/$/, '')),
  );
  if (existsSync(ACTIONS_DIR)) {
    for (const action of readdirSync(ACTIONS_DIR)) {
      const dir = join(ACTIONS_DIR, action);
      if (!statSync(dir).isDirectory()) continue;
      const manifest = join(dir, 'action.yml');
      if (!existsSync(manifest)) continue;
      // Terceros: ni el propio framework ni una ruta local.
      // `- uses:` en la misma linea es YAML valido y hay que reconocerlo igual.
      const terceros = [...readFileSync(manifest, 'utf8').matchAll(/^\s*(?:-\s+)?uses:\s*([^\s#]+)/gm)]
        .map((m) => m[1])
        .filter((u) => !u.startsWith('./') && !u.startsWith('solutionserj-tech/'));
      if (terceros.length === 0) continue;
      const esperado = '/' + dir.split(/[\\/]/).join('/');
      if (!cubiertos.has(esperado)) {
        fail(manifest, `usa ${[...new Set(terceros)].join(', ')} y ${DEPENDABOT} no vigila ${esperado}: `
          + 'esas versiones no las revisaria nadie');
      }
    }
  }
}

// CON-10. Una misma action de terceros tiene que usar el mismo mayor en todos los ficheros.
//    El framework referencia varias desde mas de un sitio: `setup-node` esta en
//    framework-checks.yml y en su composite, `upload-artifact` en siete workflows,
//    `codeql-action` en cuatro invocaciones repartidas entre SAST y SCA. Dependabot abre un
//    PR por fichero, asi que mergear uno y no el otro deja dos mayores conviviendo sin que
//    nada chille: el CI del framework probando con una version y el consumidor ejecutando
//    otra. Es el mismo problema que ya tenian los pines de yq y kubectl (D-035).
//    Las subrutas de un mismo repositorio cuentan como la misma action: `codeql-action/init`
//    y `codeql-action/analyze` salen del mismo sitio y no pueden ir desacompasadas.
//    Las referencias al propio framework quedan fuera: usan `@v1` por diseno.
const USES = /^\s*(?:-\s+)?uses:\s*([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+)((?:\/[a-zA-Z0-9_.-]+)*)@(v[0-9]+)/gm;
const majors = new Map(); // owner/repo -> Map(major -> [donde])

function recogerUses(path) {
  for (const m of readFileSync(path, 'utf8').matchAll(USES)) {
    const [, repo, , major] = m;
    if (repo.startsWith('solutionserj-tech/')) continue;
    if (!majors.has(repo)) majors.set(repo, new Map());
    const porMajor = majors.get(repo);
    if (!porMajor.has(major)) porMajor.set(major, []);
    porMajor.get(major).push(path);
  }
}

for (const file of workflows) recogerUses(join(WORKFLOW_DIR, file));
if (existsSync(ACTIONS_DIR)) {
  for (const action of readdirSync(ACTIONS_DIR)) {
    const manifest = join(ACTIONS_DIR, action, 'action.yml');
    if (existsSync(manifest)) recogerUses(manifest);
  }
}

for (const [repo, porMajor] of majors) {
  if (porMajor.size < 2) continue;
  const detalle = [...porMajor.entries()]
    .sort()
    .map(([major, donde]) => `${major} en ${[...new Set(donde)].join(', ')}`)
    .join('; ');
  fail(repo, `convive en mas de un mayor: ${detalle}. Mergear el bump de un fichero y no el del `
    + 'otro deja el CI del framework probando con una version y el consumidor ejecutando otra');
}

// CON-13. La especificacion del perfil y lo que el orquestador reenvia no pueden separarse.
//    El perfil declarativo (P-018) existe para que la forma de la aplicacion se pueda
//    comprobar entera antes de construir nada. Eso solo se sostiene si la tabla SPEC de
//    `resolve-profile` cubre exactamente los valores de forma que `reusable-release.yml`
//    reenvia a sus etapas. Las dos listas se escriben a mano en ficheros distintos, asi
//    que se separan solas: anadir un input a `reusable-aks-deploy.yml` y reenviarlo sin
//    anadirlo a SPEC deja un valor que el perfil no puede expresar —y el consumidor
//    migrado no tiene como darlo—; al reves, una clave de SPEC que nadie reenvia es una
//    promesa del README que no llega a ninguna parte. Ninguna de las dos da error hoy.
//    Es la misma clase de fallo que CON-02: dos sitios que tienen que coincidir
//    y ningun mecanismo que lo exija.
const RELEASE = join(WORKFLOW_DIR, 'reusable-release.yml');
const SPEC_FILE = join(ACTIONS_DIR, 'resolve-profile', 'resolve.mjs');

if (existsSync(RELEASE) && existsSync(SPEC_FILE)) {
  const spec = readFileSync(SPEC_FILE, 'utf8');
  // Las claves de SPEC: el segundo elemento de cada fila es el input que alimenta.
  const specKeys = new Set(
    [...spec.matchAll(/^\s*\['[a-z0-9.-]+',\s*'([a-z0-9-]+)',/gm)].map((m) => m[1]),
  );
  // Los inputs de invocacion, que por diseno NO estan en el perfil.
  const invocationBlock = spec.match(/const INVOCATION_ONLY = \[([\s\S]*?)\];/);
  const invocation = new Set(
    invocationBlock ? [...invocationBlock[1].matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]) : [],
  );

  const release = readFileSync(RELEASE, 'utf8');
  const reenviadas = new Set(
    [...release.matchAll(/fromJSON\(needs\.prepare\.outputs\.config\)\['([a-z0-9-]+)'\]/g)]
      .map((m) => m[1]),
  );
  const porInput = new Set(
    [...release.matchAll(/^\s+[a-z0-9-]+: \$\{\{ inputs\.([a-z0-9-]+) \}\}$/gm)].map((m) => m[1]),
  );

  if (specKeys.size === 0) {
    fail(SPEC_FILE, 'no se pudo leer ninguna clave de SPEC; CON-13 quedaria sin comprobar');
  }

  for (const key of specKeys) {
    if (!reenviadas.has(key)) {
      fail(RELEASE, `el perfil declara \`${key}\` y el orquestador no lo reenvia desde la `
        + 'configuracion: es una clave del perfil que no llega a ninguna etapa');
    }
  }
  for (const key of reenviadas) {
    if (!specKeys.has(key)) {
      fail(SPEC_FILE, `\`${key}\` se reenvia desde la configuracion y no esta en SPEC: `
        + 'un consumidor migrado al perfil no tiene como darle valor');
    }
  }
  for (const key of porInput) {
    if (!invocation.has(key)) {
      fail(RELEASE, `\`${key}\` se reenvia como \`inputs.${key}\` sin pasar por la configuracion `
        + 'y no esta en INVOCATION_ONLY: o es forma y le falta su clave de perfil, o es '
        + 'invocacion y hay que declararlo como tal');
    }
  }
  checked.push(`${SPEC_FILE} <-> ${RELEASE} (${specKeys.size} claves de perfil)`);
}

// CON-14. El numero de referencias `@v1` que la documentacion declara tiene que ser el real.
//    Ese numero es la medida de R-015: cuantas referencias NO se congelan cuando un
//    consumidor fija el framework a un SHA. Cada composite nueva lo incrementa y nadie
//    se acuerda de los cinco sitios que lo citan, asi que se queda corto solo, y un
//    riesgo que se cita con una cifra menor de la real parece mas pequeno de lo que es.
//    Ya paso dos veces: el repositorio llego a tener tres documentos diciendo "trece" y
//    dos diciendo "catorce" cuando eran quince. Se comprueba contando los `uses:` de los
//    YAML ejecutables —los README de las composites llevan ejemplos con `@v1` que no son
//    referencias reales— contra cada cifra escrita junto a la palabra "referencias" en
//    una linea que hable de `@v1`.
const NUMEROS = ['cero', 'una', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho',
  'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciseis', 'diecisiete',
  'dieciocho', 'diecinueve', 'veinte', 'veintiuna', 'veintidos', 'veintitres', 'veinticuatro',
  'veinticinco', 'veintiseis', 'veintisiete', 'veintiocho', 'veintinueve', 'treinta'];

function sinTildes(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

// Las referencias de verdad: solo `uses:` de workflows y de action.yml de composites.
//    `uses:` tiene que estar en posicion de clave YAML: anclado a principio de linea y no
//    detras de un `#`, porque una referencia comentada no se ejecuta y no cuenta.
const REF_RE = /^\s*uses:\s*solutionserj-tech\/devops-azure-framework\/\.github\/actions\/[^@\s]+@v1/gm;
function contarRefs(contenido) {
  return (contenido.match(REF_RE) ?? []).length;
}
let refsReales = 0;
for (const file of workflows) {
  refsReales += contarRefs(readFileSync(join(WORKFLOW_DIR, file), 'utf8'));
}
for (const dir of readdirSync(ACTIONS_DIR)) {
  const manifest = join(ACTIONS_DIR, dir, 'action.yml');
  if (existsSync(manifest)) {
    refsReales += contarRefs(readFileSync(manifest, 'utf8'));
  }
}

// Los documentos que citan ese numero.
const DOCS_DIR = 'docs';
const markdown = ['DECISIONS.md'];
if (existsSync(DOCS_DIR)) {
  for (const f of readdirSync(DOCS_DIR)) {
    if (f.endsWith('.md')) markdown.push(join(DOCS_DIR, f));
  }
}

let citas = 0;
for (const path of markdown) {
  if (!existsSync(path)) continue;
  const lineas = readFileSync(path, 'utf8').split('\n');
  lineas.forEach((linea, i) => {
    if (!linea.includes('@v1')) return;
    const palabras = `(?:${NUMEROS.join('|')}|\\d+)`;
    const re = new RegExp(`(${palabras})\\s+referencias`, 'gi');
    for (const m of sinTildes(linea).matchAll(re)) {
      const escrito = m[1].toLowerCase();
      const valor = /^\d+$/.test(escrito) ? Number(escrito) : NUMEROS.indexOf(escrito);
      citas += 1;
      if (valor !== refsReales) {
        fail(`${path}:${i + 1}`, `declara \`${escrito} referencias\` \`@v1\` a composites y hay `
          + `${refsReales}: esa cifra es la medida de R-015 y quedarse corto hace parecer el `
          + 'riesgo menor de lo que es');
      }
    }
  });
}

if (refsReales > 0 && citas === 0) {
  fail('DECISIONS.md', `ningun documento declara cuantas referencias \`@v1\` a composites hay `
    + `(son ${refsReales}): R-015 se queda sin su medida`);
}
checked.push(`referencias @v1 a composites (${refsReales}, citada en ${citas} sitios)`);

// CON-16. Toda clave de configuracion que un reusable lee tiene que existir en SPEC.
//    CON-13 ata SPEC con el orquestador, que era el unico que resolvia el perfil. Desde
//    D-051 tambien lo resuelven `reusable-ci.yml` y `reusable-security-gates.yml`, y esas
//    lecturas son cadenas de texto dentro de una expresion: nadie rechaza
//    `['instal-command']`, ni el YAML ni `workflow_call`. Una errata asi se resuelve a
//    vacio en tiempo de ejecucion, y como el reusable documenta que vacio omite el paso,
//    el resultado no es un fallo sino un lint o unas pruebas que dejan de ejecutarse sin
//    que nada se queje: verde por ausencia, que es el modo de fallo que este repositorio
//    mas se ha empenado en no tener. Ademas, un fichero que lee la configuracion y no la
//    resuelve es un `fromJSON('')` garantizado.
if (existsSync(SPEC_FILE)) {
  const specTexto = readFileSync(SPEC_FILE, 'utf8');
  const clavesDeSpec = new Set(
    [...specTexto.matchAll(/^\s*\['[a-z0-9.-]+',\s*'([a-z0-9-]+)',/gm)].map((m) => m[1]),
  );
  const LECTURA = /fromJSON\((?:needs|steps)\.[A-Za-z0-9_-]+\.outputs\.config\)\['([a-z0-9-]+)'\]/g;
  let lecturas = 0;
  let ficheros = 0;

  if (clavesDeSpec.size === 0) {
    fail(SPEC_FILE, 'no se pudo leer ninguna clave de SPEC; CON-16 quedaria sin comprobar');
  }

  for (const nombre of workflows) {
    const ruta = join(WORKFLOW_DIR, nombre);
    const texto = readFileSync(ruta, 'utf8');
    const claves = [...texto.matchAll(LECTURA)].map((m) => m[1]);
    if (claves.length === 0) continue;
    ficheros += 1;
    lecturas += claves.length;

    if (!texto.includes('.github/actions/resolve-profile@')) {
      fail(ruta, 'lee la configuracion del perfil y no invoca `resolve-profile`: '
        + 'la expresion se evaluaria sobre una cadena vacia y el run moriria ahi');
    }
    for (const clave of new Set(claves)) {
      if (!clavesDeSpec.has(clave)) {
        fail(ruta, `lee \`${clave}\` de la configuracion y SPEC no la declara: `
          + 'una errata aqui no falla, se resuelve a vacio, y vacio significa omitir el paso');
      }
    }
  }
  checked.push(`claves de configuracion leidas en ${ficheros} workflows (${lecturas} lecturas)`);
}

// CON-17. Ninguna `description:` puede contener una expresion `${{ ... }}`.
//    Esta la escribio un fallo real, no una hipotesis. El manifiesto de `resolve-profile`
//    documentaba su input `inputs-json` con el ejemplo literal «`${{ toJSON(inputs) }}`»
//    dentro de la descripcion. El runner evalua las expresiones del manifiesto al
//    cargarlo, y no distingue entre una que hace algo y una que solo se ensena: intento
//    resolver `inputs` donde ese contexto no existe, el manifiesto entero quedo sin
//    cargar, y con el murio en «Set up job» toda etapa que invoca la composite. Estuvo
//    asi desde v1.11.0, el PR #35, y nadie lo vio en cinco dias: el YAML es valido,
//    actionlint no entra en las descripciones, y las pruebas del motor no cargan
//    manifiestos. Lo descubrio un run, que es el peor sitio para descubrirlo (D-052).
//
//    La regla es mas amplia que el fallo a proposito. Una descripcion es documentacion:
//    nunca necesita evaluarse. Prohibirlas todas es una regla que se comprueba de un
//    vistazo, mientras que «solo las que referencian un contexto no disponible aqui»
//    exigiria replicar las reglas de contexto del runner, que es justo lo que esta
//    comprobacion no puede permitirse acertar a medias. Para ensenar una expresion en la
//    documentacion esta el README, que nadie evalua.
{
  const manifiestos = existsSync(ACTIONS_DIR)
    ? readdirSync(ACTIONS_DIR)
      .map((d) => join(ACTIONS_DIR, d, 'action.yml'))
      .filter((p) => existsSync(p))
    : [];
  const revisados = [...manifiestos, ...workflows.map((n) => join(WORKFLOW_DIR, n))];
  let descripciones = 0;

  if (revisados.length === 0) {
    fail(ACTIONS_DIR, 'no se encontro ningun manifiesto ni workflow; CON-17 quedaria sin comprobar');
  }

  for (const ruta of revisados) {
    const lineas = readFileSync(ruta, 'utf8').split('\n');
    for (let i = 0; i < lineas.length; i += 1) {
      const cabecera = /^(\s*)description:(.*)$/.exec(lineas[i]);
      if (!cabecera) continue;
      descripciones += 1;
      const sangria = cabecera[1].length;
      const cuerpo = [cabecera[2]];
      // El escalar plegado continua mientras la sangria sea mayor; una linea en blanco
      // no lo corta, porque dentro de un `>-` separa parrafos.
      let j = i + 1;
      for (; j < lineas.length; j += 1) {
        const vacia = lineas[j].trim() === '';
        const dentro = lineas[j].length - lineas[j].trimStart().length > sangria;
        if (!vacia && !dentro) break;
        cuerpo.push(lineas[j]);
      }
      for (let k = 0; k < cuerpo.length; k += 1) {
        if (cuerpo[k].includes('${' + '{')) {
          fail(`${ruta}:${i + 1 + k}`, 'una `description:` contiene una expresion: el runner la '
            + 'evalua al cargar el fichero y, si el contexto no existe ahi, no carga nada. '
            + 'Para ensenarla como ejemplo, el README');
        }
      }
      i = j - 1;
    }
  }
  checked.push(`descripciones sin expresiones (${descripciones} en ${revisados.length} ficheros)`);
}

// CON-15. El catalogo y este fichero tienen que declarar las mismas comprobaciones.
//         Es la comprobacion que sostiene a las otras quince. Durante un tiempo hubo
//         tres formas de contarlas conviviendo —nueve bloques numerados aqui, doce
//         condiciones en la cabecera y doce filas en el catalogo— y ninguna coincidia
//         con las otras: CON-13 entro en el codigo sin llegar al catalogo, y la
//         documentacion cito «siete», «ocho» y «diez» invariantes en sitios distintos.
//         Un catalogo que promete una comprobacion que no existe es peor que no tenerlo,
//         porque se lee como garantia. Se compara en las dos direcciones.
const CATALOGO = join('docs', 'pruebas.md');
if (existsSync(CATALOGO)) {
  const propio = readFileSync('scripts/validate-contracts.mjs', 'utf8');
  const enCodigo = new Set([...propio.matchAll(/^\s*\/\/ (CON-\d+)\./gm)].map((m) => m[1]));

  const catalogo = readFileSync(CATALOGO, 'utf8');
  const implementadas = new Set(
    [...catalogo.matchAll(/^\| \u2705 (CON-\d+) \|/gm)].map((m) => m[1]),
  );
  const pendientes = new Set(
    [...catalogo.matchAll(/^\| \u2b1c (CON-\d+) \|/gm)].map((m) => m[1]),
  );

  if (implementadas.size === 0) {
    fail(CATALOGO, 'no se pudo leer ninguna fila CON del catalogo; CON-15 quedaria sin comprobar');
  }

  for (const id of implementadas) {
    if (!enCodigo.has(id)) {
      fail(CATALOGO, `${id} figura como comprobada y este fichero no la implementa: el catalogo `
        + 'promete una garantia que no existe');
    }
  }
  for (const id of enCodigo) {
    if (pendientes.has(id)) {
      fail(CATALOGO, `${id} esta implementada aqui y el catalogo la marca como pendiente`);
    } else if (!implementadas.has(id)) {
      fail(CATALOGO, `${id} se comprueba aqui y no esta en el catalogo: una garantia real que `
        + 'nadie sabe que tiene');
    }
  }
  checked.push(`${CATALOGO} <-> este fichero (${enCodigo.size} comprobaciones, `
    + `${pendientes.size} pendientes)`);
}

if (errors.length > 0) {
  console.error('Validacion de contratos FALLIDA:\n');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(`Validacion de contratos OK (${checked.length} reusable workflows verificados):`);
for (const f of checked) console.log(`  - ${f}`);
