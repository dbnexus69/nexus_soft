/**
 * La clave que manda Vercel en `x-origin-secret` (spec 077) y la regla de `vercel.json` que la pone.
 * Sin BD ni servidor.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Antes de cargar `env.js`: dotenv no pisa una variable que ya existe.
process.env.ORIGIN_SECRET = ' clave-nueva , ,clave-vieja,';
const env = require('../src/config/env');
const { hasOriginSecret } = require('../src/middleware/originGuard');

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

console.log('origin-guard: todo correcto');
