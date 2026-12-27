/**
 * Recuperar la contraseña: el código de seis cifras (vigencia, intentos y un solo uso).
 * Sin BD ni servidor: `config/db` se sustituye por la base de mentira de `support/fakeDb.js`.
 * Comprueba las reglas, el bloqueo de la fila y el orden; que dos peticiones a la vez se esperen de verdad
 * es de PostgreSQL y no se prueba aquí.
 */
const assert = require('node:assert/strict');
// Primero la base de mentira: sustituye `config/db` antes de cargar el servicio.
const { log, rawCalls, reset, falla, enOrden, nada, captura } = require('./support/fakeDb');
const bcrypt = require('bcryptjs');
const env = require('../src/config/env');
const emailService = require('../src/utils/emailService');
const authService = require('../src/services/auth.service');
const limits = require('../src/config/authLimits');

// Clave propia: el login firma un token y la suite no debe depender de la del entorno.
env.jwtSecret = 'clave-de-prueba';

/** Deja el envío simulado y devuelve la promesa del siguiente correo. */
const nextEmail = (result = { success: true }) => new Promise((resolve) => {
  emailService.sendEmail = async (mensaje) => {
    resolve(mensaje);
    if (result instanceof Error) throw result;
    return result;
  };
});
/** Deja correr lo lanzado sin `await`. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

const CODIGO = '123456';
const CODIGO_HASH = bcrypt.hashSync(CODIGO, 4);
const datos = { email: 'ana@agencia.co', code: CODIGO };
const cambio = { ...datos, password: 'Nueva.Clave1' };

/**
 * `fila`: el código vivo, o null si no hay. `gastados`: cuántas filas encuentra sin usar el cambio de contraseña.
 * `recent`: los códigos ya pedidos, para el tope de `forgot-password`.
 */
const caso = ({ fila = { id: 'c1', codigo_hash: CODIGO_HASH, intentos: 0 }, gastados = 1, recent = { total: 0, cooling: null } } = {}) => reset({
  'usuarios.findFirst': () => ({ id: 7, status: 'active' }),
  'usuarios.update': () => ({ id: 7, email: datos.email, personas: { nombres: 'Ana' } }),
  raw: (sql) => {
    if (sql.includes('app_identidad_por_correo')) return [{ usuario_id: 7, empresa_id: 3 }];
    if (sql.startsWith('SELECT COUNT')) return [recent];
    if (sql.startsWith('SELECT')) return fila ? [fila] : [];
    if (sql.includes('AND usado_at IS NULL')) return gastados;
    return 1;
  },
});
const LECTURA = /^tx:raw: SELECT id, codigo_hash, intentos .* FOR UPDATE$/;
const FALLO = /^tx:raw: UPDATE codigos_recuperacion SET intentos/;

(async () => {
  caso();
  await authService.verifyCode(datos);
  enOrden(['BEGIN', LECTURA, 'COMMIT'], 'el código se lee con la fila bloqueada, dentro de la transacción');
  nada(FALLO, 'un acierto no cuenta como intento');

  caso({ fila: { id: 'c1', codigo_hash: CODIGO_HASH, intentos: 4 } });
  await falla(() => authService.verifyCode({ ...datos, code: '000000' }), 400, 'no es válido', 'código equivocado: 400');
  enOrden([LECTURA, FALLO, 'COMMIT'], 'el intento se cuenta tras el bloqueo y se confirma');
  const fallo = rawCalls.find(c => c.sql.startsWith('UPDATE'));
  assert.deepEqual(fallo.params, [5, 5, 5, 'c1'], 'el quinto fallo llega al tope');
  assert.match(fallo.sql, /ELSE usado_at END/, 'un fallo no reactiva un código ya usado');

  caso({ fila: null });
  await falla(() => authService.verifyCode(datos), 400, 'ha caducado', 'sin código vivo: 400');

  caso();
  const notice = nextEmail();
  await authService.resetPassword(cambio);
  enOrden([/^tx:raw: UPDATE codigos_recuperacion SET usado_at = NOW\(\) WHERE id = \? AND usado_at IS NULL$/, 'tx:usuarios.update', 'tx:sesiones.deleteMany'],
    'gasta el código antes de cambiar la contraseña y cierra las sesiones');
  const aviso = await notice;
  const committed = log.indexOf('COMMIT', log.indexOf('tx:usuarios.update'));
  const cleared = log.findIndex(l => /^tx:raw: DELETE FROM auth_throttles WHERE account_hash = \?::text$/.test(l));
  assert.ok(committed >= 0 && cleared > committed, 'borra los contadores de la cuenta después de confirmar el cambio');
  assert.equal(aviso.to, datos.email, 'el restablecimiento avisa al dueño');
  assert.match(aviso.subject, /se cambió la contraseña/);

  // El fallo del aviso, lance o devuelva `success: false`, no rompe el restablecimiento ni queda sin capturar.
  const errors = [];
  const consoleError = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  for (const result of [new Error(`fallo con ${datos.email}`), { success: false }]) {
    caso();
    const failed = nextEmail(result);
    await authService.resetPassword(cambio);
    await failed;
    await settle();
  }
  caso();
  emailService.sendEmail = () => new Promise(() => {});
  await authService.resetPassword(cambio); // un envío que no termina no retiene la respuesta
  assert.equal(errors.length, 2);
  assert.ok(errors.every(e => e.startsWith('[PASSWORD_NOTICE_FAILED]') && !e.includes(datos.email)));

  // forgot-password: responde sin esperar a la búsqueda, y siempre lo mismo.
  let release;
  reset({ raw: () => new Promise((resolve) => { release = resolve; }) });
  const pending = await authService.forgotPassword(datos);
  assert.match(pending.message, /Si el correo está registrado/, 'responde con la búsqueda sin terminar');
  release([]);

  reset({ raw: () => [] });
  assert.deepEqual(await authService.forgotPassword(datos), pending, 'correo inexistente: misma respuesta');

  errors.length = 0;
  reset({ raw: () => { throw new Error(`fallo con ${datos.email}`); } });
  assert.deepEqual(await authService.forgotPassword(datos), pending, 'con error: misma respuesta');
  await settle();
  assert.deepEqual(errors, ['[RECOVERY_CODE_FAILED] Error'], 'el error se registra sin el correo');
  console.error = consoleError;

  caso();
  const recovery = nextEmail();
  assert.deepEqual(await authService.forgotPassword(datos), pending, 'correo existente: misma respuesta');
  const mail = await recovery;
  const [, code] = mail.html.match(/>(\d{6})</) || [];
  assert.ok(code, 'el cuerpo lleva el código');
  assert.doesNotMatch(mail.subject, /\d{6}/, 'el asunto no');

  // Tope de códigos (spec 077, C1): con uno reciente o diez en 24 h, misma respuesta, sin envío y sin tocar el vigente.
  let sent = 0;
  emailService.sendEmail = async () => { sent += 1; return { success: true }; };
  /** Espera a que termine lo lanzado sin `await`, que incluye un bcrypt. */
  const finished = async (mark) => {
    for (let i = 0; i < 200 && !log.includes(mark); i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    await settle();
  };
  for (const recent of [{ total: 1, cooling: true }, { total: limits.RECOVERY_CODES_MAX, cooling: false }]) {
    caso({ recent });
    assert.deepEqual(await authService.forgotPassword(datos), pending, 'en el tope: misma respuesta');
    await finished('COMMIT');
    assert.equal(sent, 0, 'no envía correo');
    nada(/^tx:raw: (UPDATE|INSERT)/, 'ni invalida el código vigente ni crea otro');
  }

  caso({ recent: { total: limits.RECOVERY_CODES_MAX - 1, cooling: false } });
  await authService.forgotPassword(datos);
  await finished('COMMIT');
  assert.equal(sent, 1, 'por debajo del tope sí envía');
  enOrden(['BEGIN', /^tx:raw: SELECT id FROM usuarios WHERE id = \? FOR UPDATE$/, /^tx:raw: SELECT COUNT/,
    /^tx:raw: UPDATE codigos_recuperacion SET usado_at/, /^tx:raw: INSERT INTO codigos_recuperacion/, 'COMMIT'],
  'bloquea al usuario, cuenta, invalida e inserta');
  const count = rawCalls.find(c => c.sql.startsWith('SELECT COUNT'));
  assert.deepEqual(count.params, [limits.RECOVERY_CODE_COOLDOWN_SECONDS, 7, limits.RECOVERY_CODES_WINDOW_HOURS]);
  assert.equal(count.sql.split('NOW() - make_interval').length, 3, 'las dos fechas se comparan con la hora de la base');

  // Sin código que comparar, igual se paga un bcrypt.
  const { compare } = bcrypt;
  let compared = 0;
  bcrypt.compare = (...args) => { compared += 1; return compare(...args); };
  for (const handlers of [
    { raw: () => [] },
    { raw: () => [{ usuario_id: 7, empresa_id: 3 }] },
    { raw: () => [{ usuario_id: 7, empresa_id: 3 }], 'usuarios.findFirst': () => ({ id: 7, status: 'inactive' }) },
    { raw: (sql) => (sql.includes('app_identidad') ? [{ usuario_id: 7, empresa_id: 3 }] : []), 'usuarios.findFirst': () => ({ id: 7, status: 'active' }) },
  ]) {
    compared = 0;
    reset(handlers);
    await falla(() => authService.verifyCode(datos), 400, 'no es válido', 'sin código: 400');
    assert.equal(compared, 1, 'compara contra el señuelo');
  }
  bcrypt.compare = compare;

  // login y me piden solo el nombre del rol.
  const usuario = {
    id: 7, status: 'active', empresa_id: 3, email: datos.email, password_hash: CODIGO_HASH,
    roles: { nombre: 'admin' }, personas: { nombres: 'Ana', apellidos: 'Ríos' },
  };
  const seen = {};
  reset({
    raw: () => [{ usuario_id: 7, empresa_id: 3 }],
    'usuarios.findFirst': captura(seen, 'login', usuario),
    'usuarios.findUnique': captura(seen, 'me', usuario),
    'empresas.findFirst': () => ({ estado: 'activa', slug: 'agencia' }),
  });
  assert.equal((await authService.login({ email: datos.email, password: CODIGO })).user.role, 'admin');
  assert.equal((await authService.me(7)).user.role, 'admin');
  for (const name of ['login', 'me']) {
    assert.deepEqual(seen[name].include.roles, { select: { nombre: true } }, `${name} no pide permisos`);
  }

  caso({ gastados: 0 });
  await falla(() => authService.resetPassword(cambio), 400, 'no es válido', 'el código que otra petición ya gastó: 400');
  nada('tx:usuarios.update', 'con el código ya gastado no cambia la contraseña');

  console.log('password-recovery: todo en verde');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
