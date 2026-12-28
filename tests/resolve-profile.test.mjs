#!/usr/bin/env node
/**
 * Pruebas del resolvedor del perfil declarativo (P-018). Igual que las del
 * motor de gates: runner nativo de Node, sin dependencias.
 *
 * Lo que se prueba aqui no es que el resolvedor sepa copiar valores. Es que
 * **falle** ante las cosas que hoy pasan la resolucion del `uses:` y revientan
 * despues (R-025), y que un consumidor sin perfil siga ejecutando lo de antes.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const RESOLVE = join(here, '..', '.github', 'actions', 'resolve-profile', 'resolve.mjs');

/** Los inputs del orquestador que las pruebas tocan, con sus defaults reales. */
const INPUTS = {
  'image-name': 'mibanco-api',
  'app-name': '',
  component: 'api',
  'part-of': '',
  'app-version': '',
  runtime: 'node',
  'runtime-version': '22',
  'min-coverage': 0,
  context: '.',
  dockerfile: 'Dockerfile',
  'container-port': '3000',
  'service-port': '80',
  'service-name': '',
  'health-path': '/health',
  'root-path': '/',
  'public-path': '',
  'expected-root-body': 'Hola Mibanco Challenge',
  replicas: '2',
  'cpu-request': '50m',
  'cpu-limit': '500m',
  'memory-request': '96Mi',
  'memory-limit': '256Mi',
  'grace-period': '30',
  'manifests-source': 'repo',
  'manifests-path': 'k8s',
  'rollout-timeout': '180s',
  'rollback-on-failure': true,
  'extra-env': '',
  'smoke-image': false,
  'smoke-container-port': '3000',
  'smoke-host-port': '3080',
  'smoke-env': '',
  dast: false,
  'scan-severity': 'CRITICAL,HIGH,MEDIUM',
  'fail-on-image-findings': true,
};

function run({ profile, inputs = INPUTS }) {
  const workdir = mkdtempSync(join(tmpdir(), 'perfil-'));
  const outPath = join(workdir, 'github_output');
  const result = spawnSync(process.execPath, [RESOLVE], {
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHUB_OUTPUT: outPath,
      GITHUB_STEP_SUMMARY: join(workdir, 'summary.md'),
      PROFILE_PATH: profile === undefined ? '' : '.github/framework.yml',
      PROFILE_JSON: profile === undefined ? '' : JSON.stringify(profile),
      INPUTS_JSON: JSON.stringify(inputs),
    },
  });
  let config = null;
  if (result.status === 0) {
    const raw = readFileSync(outPath, 'utf8');
    const m = raw.match(/config<<__EOF__\n([\s\S]*?)\n__EOF__/);
    config = m ? JSON.parse(m[1]) : null;
  }
  rmSync(workdir, { recursive: true, force: true });
  return { status: result.status, stderr: result.stderr, config };
}

const perfil = (extra) => ({ version: 1, ...extra });

// --- Compatibilidad: lo que decide si `v1` puede seguir siendo movil --------

test('sin perfil, la configuracion es exactamente la de los inputs', () => {
  const { status, config } = run({ profile: undefined });
  assert.equal(status, 0);
  assert.deepEqual(config, INPUTS);
});

test('sin perfil no se valida nada: un input incoherente pasa igual que hoy', () => {
  // `replicas: 0` es justo lo que R-025 describe. Sin perfil tiene que seguir
  // pasando, porque validar a un consumidor que no ha migrado lo romperia al
  // mover `v1`.
  const { status, config } = run({ profile: undefined, inputs: { ...INPUTS, replicas: '0' } });
  assert.equal(status, 0);
  assert.equal(config.replicas, '0');
});

test('el perfil manda clave a clave: lo que no declara sigue viniendo del input', () => {
  const { status, config } = run({ profile: perfil({ resources: { replicas: 5 } }) });
  assert.equal(status, 0);
  assert.equal(config.replicas, '5');
  assert.equal(config['cpu-request'], '50m', 'no declarado: se queda el input');
  assert.equal(config.dockerfile, 'Dockerfile');
});

// --- Tipos: las etapas declaran boolean y number, no cadenas ---------------

test('los booleanos y los numeros del perfil llegan como tales, no como texto', () => {
  const { status, config } = run({
    profile: perfil({
      checks: { 'min-coverage': 80, smoke: { enabled: true }, dast: { enabled: true } },
    }),
  });
  assert.equal(status, 0);
  assert.equal(config['min-coverage'], 80);
  assert.equal(typeof config['min-coverage'], 'number');
  assert.equal(config['smoke-image'], true);
  assert.equal(typeof config['smoke-image'], 'boolean');
  assert.equal(typeof config.dast, 'boolean');
});

// --- Lo que hoy pasa el `uses:` y falla mas tarde --------------------------

test('una errata en una clave es un error, no un valor ignorado en silencio', () => {
  const { status, stderr } = run({ profile: perfil({ resources: { relicas: 5 } }) });
  assert.equal(status, 1);
  assert.match(stderr, /resources\.relicas` no existe en el perfil/);
});

test('replicas en 0 se rechaza', () => {
  const { status, stderr } = run({ profile: perfil({ resources: { replicas: 0 } }) });
  assert.equal(status, 1);
  assert.match(stderr, /tiene que ser 1 o mas/);
});

test('un puerto fuera de rango se rechaza', () => {
  const { status, stderr } = run({ profile: perfil({ service: { 'container-port': 70000 } }) });
  assert.equal(status, 1);
  assert.match(stderr, /un puerto va de 1 a 65535/);
});

test('una ruta de health sin barra inicial se rechaza', () => {
  const { status, stderr } = run({ profile: perfil({ service: { 'health-path': 'health' } }) });
  assert.equal(status, 1);
  assert.match(stderr, /tiene que empezar por/);
});

test('una cantidad de Kubernetes mal escrita se rechaza', () => {
  const { status, stderr } = run({ profile: perfil({ resources: { 'memory-limit': '256 MB' } }) });
  assert.equal(status, 1);
  assert.match(stderr, /no es una cantidad de Kubernetes/);
});

test('un enumerado fuera de la lista se rechaza', () => {
  const { status, stderr } = run({ profile: perfil({ runtime: { kind: 'golang' } }) });
  assert.equal(status, 1);
  assert.match(stderr, /solo admite: node, python/);
});

test('una severidad inventada en el escaneo de imagen se rechaza', () => {
  const { status, stderr } = run({
    profile: perfil({ checks: { 'image-scan': { severity: 'CRITICAL,GRAVE' } } }),
  });
  assert.equal(status, 1);
  assert.match(stderr, /incluye `GRAVE`/);
});

// --- Coherencias entre valores, que ningun input puede comprobar solo ------

test('manifests-source framework sin app.name se rechaza', () => {
  const { status, stderr } = run({
    profile: perfil({ deployment: { 'manifests-source': 'framework' } }),
  });
  assert.equal(status, 1);
  assert.match(stderr, /el manifiesto saldria sin nombre/);
});

test('cpu-request mayor que cpu-limit se rechaza', () => {
  const { status, stderr } = run({
    profile: perfil({ resources: { 'cpu-request': '800m', 'cpu-limit': '500m' } }),
  });
  assert.equal(status, 1);
  assert.match(stderr, /el pod no programa/);
});

test('DAST encendido con el smoke apagado se rechaza', () => {
  const { status, stderr } = run({
    profile: perfil({ checks: { smoke: { enabled: false }, dast: { enabled: true } } }),
  });
  assert.equal(status, 1);
  assert.match(stderr, /necesita el mismo arranque del contenedor/);
});

test('se informa de TODOS los problemas a la vez, no del primero', () => {
  const { status, stderr } = run({
    profile: perfil({
      resources: { replicas: 0 },
      service: { 'health-path': 'health' },
      runtime: { kind: 'golang' },
    }),
  });
  assert.equal(status, 1);
  assert.match(stderr, /tiene 3 problema\(s\)/);
});

// --- La derivacion que elimina dos inputs que podian discrepar -------------

test('el puerto del smoke se deriva del puerto del servicio', () => {
  const { status, config } = run({ profile: perfil({ service: { 'container-port': 8080 } }) });
  assert.equal(status, 0);
  assert.equal(config['container-port'], '8080');
  assert.equal(config['smoke-container-port'], '8080', 'el smoke levanta esta misma imagen');
});

test('un puerto de smoke declarado a proposito gana a la derivacion', () => {
  const { status, config } = run({
    profile: perfil({ service: { 'container-port': 8080 }, checks: { smoke: { 'container-port': 9090 } } }),
  });
  assert.equal(status, 0);
  assert.equal(config['smoke-container-port'], '9090');
});

// --- Los mapas de entorno ---------------------------------------------------

test('un mapa de entorno se serializa al formato CLAVE=valor por linea', () => {
  const { status, config } = run({
    profile: perfil({ deployment: { env: { SERVICE_NAME: 'mibanco', NODE_ENV: 'production' } } }),
  });
  assert.equal(status, 0);
  assert.equal(config['extra-env'], 'SERVICE_NAME=mibanco\nNODE_ENV=production');
});

test('un nombre de variable de entorno invalido se rechaza', () => {
  const { status, stderr } = run({
    profile: perfil({ deployment: { env: { 'NO-VALE': 'x' } } }),
  });
  assert.equal(status, 1);
  assert.match(stderr, /no es un nombre de variable de entorno valido/);
});

test('un mapa de entorno que no es un mapa se rechaza', () => {
  const { status, stderr } = run({
    profile: perfil({ deployment: { env: 'SERVICE_NAME=mibanco' } }),
  });
  assert.equal(status, 1);
  assert.match(stderr, /tiene que ser un mapa/);
});

// --- Forma del propio perfil ------------------------------------------------

test('una version de perfil desconocida se rechaza', () => {
  const { status, stderr } = run({ profile: { version: 2, resources: { replicas: 3 } } });
  assert.equal(status, 1);
  assert.match(stderr, /`version` tiene que ser 1/);
});

test('sin nombre de imagen por ninguno de los dos caminos, falla', () => {
  const { status, stderr } = run({ profile: undefined, inputs: { ...INPUTS, 'image-name': '' } });
  assert.equal(status, 1);
  assert.match(stderr, /No hay nombre de imagen/);
});

test('el nombre de imagen puede venir solo del perfil', () => {
  const { status, config } = run({
    profile: perfil({ image: { name: 'mibanco-api' } }),
    inputs: { ...INPUTS, 'image-name': '' },
  });
  assert.equal(status, 0);
  assert.equal(config['image-name'], 'mibanco-api');
});

// --- El contrato del llamante: no todo el que resuelve construye una imagen --

/**
 * Los 18 inputs de `reusable-ci.yml`, con sus defaults de Node. Es un contrato
 * distinto del orquestador, y la diferencia que importa es lo que **no** tiene:
 * `image-name`. Un CI no construye imagenes.
 */
const INPUTS_CI = {
  profile: '',
  runtime: 'node',
  'runtime-version': '22',
  'working-directory': '.',
  'cache-dependency-path': '',
  'install-command': 'npm ci',
  'lint-command': 'npm run lint',
  'typecheck-command': '',
  'build-command': 'npm run build',
  'test-unit-command': 'npm run test:unit',
  'test-integration-command': 'npm run test:integration',
  'coverage-command': 'npm run test:coverage',
  'min-coverage': 0,
  'coverage-path': 'coverage/coverage-summary.json',
  'upload-coverage': true,
  'artifact-name': 'coverage',
  'runs-on': 'ubuntu-latest',
  'timeout-minutes': 20,
};

test('un llamante que no declara `image-name` no tiene que aportarlo', () => {
  // Es el CI anidado dentro del release: `prepare` ya resolvio el perfil y le
  // pasa los 13 valores resueltos como inputs, asi que `profile` llega vacio a
  // proposito. Exigirle un nombre de imagen paraba el release entero en
  // `Release / CI / Resolver configuracion` (D-053).
  const { status, stderr, config } = run({ profile: undefined, inputs: INPUTS_CI });
  assert.equal(status, 0, stderr);
  assert.deepEqual(config, INPUTS_CI);
  assert.equal('image-name' in config, false);
});

test('ese mismo llamante tampoco lo necesita cuando si trae perfil', () => {
  // La ruta del pull request: el `ci.yml` del consumidor pasa `profile`, y el
  // perfil puede no declarar `image.name` -un repositorio que solo corre CI no
  // tiene por que tenerlo-. Antes pasaba solo por casualidad, porque los dos
  // consumidores declaran imagen para su despliegue.
  const { status, stderr, config } = run({
    profile: perfil({ runtime: { kind: 'python', version: '3.12' } }),
    inputs: INPUTS_CI,
  });
  assert.equal(status, 0, stderr);
  assert.equal(config.runtime, 'python');
  assert.equal(config['runtime-version'], '3.12');
});

test('a quien si declara `image-name` se le sigue exigiendo', () => {
  // La otra direccion de D-053: aflojar el requisito para el CI no puede
  // aflojarlo para el orquestador, que es donde falta un nombre de imagen
  // significa que el build no tiene como etiquetar nada.
  const { status, stderr } = run({
    profile: perfil({ runtime: { kind: 'node' } }),
    inputs: { ...INPUTS, 'image-name': '' },
  });
  assert.equal(status, 1);
  assert.match(stderr, /No hay nombre de imagen/);
});

// --- Lo que se publica es forma; con que se publica, coordenada (D-057) ------

test('el path publico sale del perfil, y sin el no se publica nada', () => {
  // Las dos mitades viven en sitios distintos a proposito: el path lo declara
  // la aplicacion -forma parte de su contrato con quien la llama- y el host lo
  // pone el despliegue. La composite solo renderiza Ingress cuando tiene las
  // dos, asi que un perfil que no declara nada deja el valor vacio y el Service
  // se queda ClusterIP, que es el comportamiento de siempre.
  const sin = run({ profile: perfil({}) });
  assert.equal(sin.status, 0);
  assert.equal(sin.config['public-path'], '', 'sin declararlo no se publica');

  const con = run({
    profile: perfil({
      service: { 'public-path': '/node', 'health-path': '/node/health', 'root-path': '/node/' },
    }),
  });
  assert.equal(con.status, 0);
  assert.equal(con.config['public-path'], '/node');
});

test('declarar un prefijo publico obliga a servir bajo el', () => {
  // Nadie reescribe la ruta entre el cliente y el contenedor: ni el Ingress que
  // renderiza el framework, ni el operador que lo traduce. Asi que un
  // `public-path: /node` con el `health-path` por defecto significa que la
  // sonda de Kubernetes acierta -pega al pod en /health- y el publico recibe un
  // 404. El Deployment arranca sano y el rollout termina en verde: no hay nada
  // mas que lo detecte.
  const { status, stderr } = run({ profile: perfil({ service: { 'public-path': '/node' } }) });
  assert.equal(status, 1);
  assert.match(stderr, /health-path/);
  assert.match(stderr, /lo que se pide es lo que llega/);
});

test('el prefijo se compara por segmento, no por texto', () => {
  // `/py` es prefijo de la cadena `/python/health` y no lo es de la ruta. Si se
  // comparara con un `startsWith` pelado, este perfil pasaria y el 404 volveria
  // por la puerta de atras.
  const { status, stderr } = run({
    profile: perfil({
      service: { 'public-path': '/py', 'health-path': '/python/health', 'root-path': '/py/' },
    }),
  });
  assert.equal(status, 1);
  assert.match(stderr, /health-path/);
});

test('`public-path: /` no obliga a nada: todo cuelga de la raiz', () => {
  const { status, config } = run({ profile: perfil({ service: { 'public-path': '/' } }) });
  assert.equal(status, 0);
  assert.equal(config['public-path'], '/');
  assert.equal(config['health-path'], '/health', 'el default sigue valiendo');
});

test('`public-host` no es una clave del perfil: es coordenada de despliegue', () => {
  // Meter el host en un fichero versionado junto al codigo seria mover al
  // repositorio algo que pertenece al entorno: el mismo commit se despliega en
  // dos sitios con hosts distintos. El resolvedor tiene que rechazarlo, igual
  // que rechaza `namespace` o `aks-cluster`.
  const { status, stderr } = run({
    profile: perfil({ service: { 'public-host': 'ejemplo.invalid' } }),
  });
  assert.equal(status, 1);
  assert.match(stderr, /public-host/);
});
