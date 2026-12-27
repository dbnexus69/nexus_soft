/**
 * La clave que manda Vercel en `x-origin-secret` (spec 077) y la regla de `vercel.json` que la pone.
 * Sin BD ni servidor.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pasaPor } = require('./support/middleware');

// Antes de cargar `env.js`: dotenv no pisa una variable que ya existe.
process.env.ORIGIN_SECRET = ' clave-nueva , ,clave-vieja,';
const env = require('../src/config/env');
const { hasOriginSecret, originGuard } = require('../src/middleware/originGuard');

const req = (secret) => ({ headers: secret === undefined ? {} : { 'x-origin-secret': secret } });

assert.deepEqual(env.originSecrets, ['clave-nueva', 'clave-vieja'], 'sin espacios ni vacíos');

for (const secret of env.originSecrets) {
  assert.equal(hasOriginSecret(req(secret), env.originSecrets), true, `acepta ${secret}`);
}

const rejected = {
  ausente: undefined,
  vacia: '',
  distinta: 'clave-mala!',
  'de otra longitud': 'clave',
  'el literal sin sustituir': '$ORIGIN_SECRET',
  'la lista entera': 'clave-nueva,clave-vieja',
};
for (const [label, secret] of Object.entries(rejected)) {
  assert.equal(hasOriginSecret(req(secret), env.originSecrets), false, `rechaza: ${label}`);
}
assert.equal(hasOriginSecret(req('clave-nueva'), []), false, 'sin claves no se acepta nada');
assert.equal(hasOriginSecret(req(''), []), false, 'cabecera vacía y lista vacía');

const vercel = JSON.parse(fs.readFileSync(path.join(__dirname, '../../frontend/vercel.json'), 'utf8'));
assert.deepEqual(vercel.routes, [{
  src: '/api/(.*)',
  continue: true,
  transforms: [{
    type: 'request.headers',
    op: 'set',
    target: { key: 'x-origin-secret' },
    args: '$ORIGIN_SECRET',
    env: ['ORIGIN_SECRET'],
  }],
}], 'vercel.json manda la clave en todo lo que va bajo /api');

// En producción no se arranca sin la clave. Vacía y no ausente: dotenv no pisa una variable que ya existe.
const startEnv = (ORIGIN_SECRET) => spawnSync(process.execPath, ['-e', "require('./src/config/env')"], {
  cwd: path.join(__dirname, '..'), encoding: 'utf8',
  env: { ...process.env, NODE_ENV: 'production', JWT_SECRET: 'x', FRONTEND_URL: 'x', DATABASE_URL: 'x', SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'x', ORIGIN_SECRET },
});
const missing = startEnv('');
assert.equal(missing.status, 1, 'sin ORIGIN_SECRET no arranca en producción');
assert.match(missing.stderr, /\[MISSING_ENV\].*: ORIGIN_SECRET$/m);
assert.equal(startEnv('clave').status, 0, 'con ella sí');

// `index.js` arranca el servidor al cargarse: el orden de montaje se mira en su texto.
const index = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8');
const positions = ['app.use(helmet(', "if (env.nodeEnv === 'production') app.use(originGuard(env.originSecrets));", 'app.use(cors(', "app.use('/api/', limiter)", 'app.use(express.json(']
  .map((text) => index.indexOf(text));
assert.ok(positions.every((p, i) => p >= 0 && (i === 0 || p > positions[i - 1])), 'va tras helmet y antes de CORS, los límites y el cuerpo');

(async () => {
  const lines = [];
  const { warn } = console;
  console.warn = (...args) => lines.push(args.join(' '));
  const pass = (path_, secret, secrets = env.originSecrets) => pasaPor(originGuard(secrets), { method: 'GET', path: path_, ip: '203.0.113.7', ...req(secret) });
  for (const secret of env.originSecrets) assert.ok((await pass('/api/v1/auth/me', secret)).next, 'con cualquiera de las claves pasa');
  assert.ok((await pass('/api/health')).next, '/api/health queda libre');
  assert.deepEqual(lines, [], 'lo que pasa no se registra');
  for (const [secret, secrets] of [[undefined], ['clave-mala'], ['$ORIGIN_SECRET'], ['clave-nueva', []]]) {
    const r = await pass('/api/v1/auth/me', secret, secrets);
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, 'ORIGIN_DENIED');
  }
  assert.equal((await pass('/api/health/otra')).status, 403, 'solo la ruta exacta queda libre');
  console.warn = warn;
  assert.equal(lines[0], '[ORIGIN_DENIED] GET /api/v1/auth/me', 'el registro no lleva la IP ni la clave');

  console.log('origin-guard: todo correcto');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
