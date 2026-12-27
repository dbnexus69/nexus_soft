/**
 * Límite de intentos de acceso (spec 077, B): hash, clave de IP, sentencias, transacción, error y borrados, y cómo lo
 * usan el login, el restablecimiento y el cambio de contraseña por un administrador.
 * Sin BD ni servidor: `config/db` se sustituye por la base de mentira de `support/fakeDb.js`.
 * La base de mentira no ejecuta SQL: que la escala y la ventana se calculen bien dentro de la sentencia, y que
 * peticiones a la vez no pasen de los fallos libres, solo lo prueba la suite con base (`test:aislamiento-api`).
 * Cada bloque es un `test(...)`: para ampliarla, añadir otro a la lista.
 */
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
// Primero la base de mentira: sustituye `config/db` antes de cargar el servicio.
const { log, rawCalls, reset, porLlamada, enOrden, nada } = require('./support/fakeDb');
const env = require('../src/config/env');
const limits = require('../src/config/authLimits');
const errorHandler = require('../src/middleware/errorHandler');
const { TooManyAttemptsError } = require('../src/errors/AppError');
const { consumeAttempt, clearAttempts, clearAccount, ipKey, accountHash } = require('../src/services/authThrottle');
const emailService = require('../src/utils/emailService');
const authService = require('../src/services/auth.service');
const usersService = require('../src/services/users.service');

env.jwtSecret = 'clave-de-prueba';

const EMAIL = 'ana@agencia.co';
const IP = '203.0.113.7';
const INSERT = /^tx:raw: INSERT INTO auth_throttles/;
const WAIT = /^tx:raw: SELECT .* AS seconds FROM auth_throttles/;
const CLEANUP = /^raw: WITH stale AS .* FOR UPDATE SKIP LOCKED \) DELETE FROM auth_throttles/;

const free = [{ failures: 1, blocked: false }];
const starting = [{ failures: 5, blocked: true }];
/** `rows`: lo que devuelve el INSERT de cada contador, en orden (vacío = en espera). */
const scenario = ({ rows = [free, free], seconds = 90, cleanup = () => 0 } = {}) => {
  const next = porLlamada(...rows);
  reset({
    raw: (sql) => {
      if (sql.startsWith('INSERT')) return next();
      if (sql.startsWith('SELECT')) return [{ seconds }];
      if (sql.startsWith('WITH')) return cleanup();
      return 1;
    },
  });
};
const inserts = () => rawCalls.filter((c) => c.sql.startsWith('INSERT'));
/** Lo que se escribe en el log mientras corre `fn`. */
const capture = async (fn) => {
  const lines = [];
  const { warn, error } = console;
  console.warn = console.error = (...args) => lines.push(args.join(' '));
  try {
    await fn();
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    console.warn = warn;
    console.error = error;
  }
  return lines;
};
const params = async (email, ip) => {
  scenario();
  await consumeAttempt(email, ip);
  const [any, pair] = inserts();
  return { account: any.params[0], anyIp: any.params[1], ip: pair.params[1], all: rawCalls.flatMap((c) => c.params) };
};

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('ipKey', () => {
  assert.equal(ipKey(IP), IP);
  assert.equal(ipKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), '2001:db8:1:2::/64');
  for (const same of ['2001:db8:1:2::1', '2001:0DB8:0001:0002:0:0:0:9', '2001:db8:1:2::1%eth0']) {
    assert.equal(ipKey(same), '2001:db8:1:2::/64', same);
  }
  assert.notEqual(ipKey('2001:db8:1:3::1'), ipKey('2001:db8:1:2::1'));
  assert.equal(ipKey('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(ipKey('::1'), '0:0:0:0::/64');
  for (const mapped of ['::ffff:1.2.3.4', '::FFFF:102:304', '0:0:0:0:0:ffff:1.2.3.4']) {
    assert.equal(ipKey(mapped), '1.2.3.4', mapped);
  }
  for (const invalid of [undefined, null, '', 'no-es-una-ip', '1.2.3', '1.2.3.4:80']) {
    assert.equal(ipKey(invalid), 'unknown', String(invalid));
  }
});

test('hash sin correo ni IP, estable y con la clave del servidor', async () => {
  const a = await params(EMAIL, IP);
  assert.match(a.account, /^[0-9a-f]{64}$/);
  assert.match(a.ip, /^[0-9a-f]{64}$/);
  assert.equal(a.anyIp, '', 'el contador de cualquier IP no lleva IP');
  assert.ok(a.all.every((p) => !String(p).includes(EMAIL) && !String(p).includes(IP)));
  assert.equal((await params('  ANA@Agencia.CO ', IP)).account, a.account, 'correo normalizado');
  const swapped = await params(IP, EMAIL);
  assert.notEqual(swapped.account, a.ip, 'un correo no puede pasar por una IP');
  env.jwtSecret = 'otra-clave';
  const b = await params(EMAIL, IP);
  env.jwtSecret = 'clave-de-prueba';
  assert.notEqual(b.account, a.account);
  assert.notEqual(b.ip, a.ip);
});

test('dos sentencias en una transacción, primero la de cualquier IP, con su escala', async () => {
  scenario();
  const lines = await capture(() => consumeAttempt(EMAIL, IP));
  enOrden(['BEGIN', INSERT, 'COMMIT'], 'dentro de la transacción');
  assert.equal(log.length, 4, log.join('\n'));
  assert.equal(inserts()[0].params[1], '', 'primero la fila de cualquier IP');
  inserts().forEach((call, i) => {
    assert.match(call.sql, /ON CONFLICT \(account_hash, ip_hash\) DO UPDATE SET/);
    assert.match(call.sql, /WHERE auth_throttles\.blocked_until IS NULL OR auth_throttles\.blocked_until <= now\(\) RETURNING failures/);
    // El tercer valor es el de la rama INSERT: los fallos libres de ese contador.
    assert.equal(call.params[2], [limits.FREE_FAILURES_PER_ACCOUNT, limits.FREE_FAILURES_PER_ACCOUNT_IP][i], 'fallos libres');
    assert.equal(call.sql.split('THEN now() + make_interval(mins =>').length, 3, 'la espera se calcula al insertar y al actualizar');
    assert.equal(call.params.join().split(limits.BLOCK_MINUTES.join()).length, 3, 'con la misma escala');
    assert.ok(call.params.includes(limits.FAILURE_WINDOW_HOURS), 'ventana');
  });
  assert.deepEqual(limits.BLOCK_MINUTES, [1, 2, 4, 8, 15]);
  assert.deepEqual(lines, [], 'sin espera no se registra nada');
  nada(CLEANUP, 'ni se limpia');
});

test('al empezar una espera: log sin datos y limpieza después de confirmar', async () => {
  scenario({ rows: [free, starting] });
  const lines = await capture(() => consumeAttempt(EMAIL, IP));
  enOrden([INSERT, 'COMMIT', CLEANUP], 'limpia fuera de la transacción');
  const account = inserts()[0].params[0];
  assert.deepEqual(lines, [`[AUTH_THROTTLED] counter=account_ip account=${account.slice(0, 8)}`]);

  scenario({ rows: [starting, starting] });
  assert.equal((await capture(() => consumeAttempt(EMAIL, IP))).length, 2, 'un aviso por contador');
});

test('una limpieza que falla no rompe el intento ni filtra datos', async () => {
  scenario({ rows: [free, starting], cleanup: () => { throw new Error(`fallo con ${EMAIL}`); } });
  const lines = await capture(() => consumeAttempt(EMAIL, IP));
  assert.equal(lines[1], '[AUTH_THROTTLE_CLEANUP_FAILED] Error');
  assert.ok(lines.every((l) => !l.includes(EMAIL) && !l.includes(IP)));
});

test('en espera: se lanza dentro de la transacción, sin registrar ni limpiar', async () => {
  for (const [rows, count] of [[[[]], 1], [[free, []], 2], [[starting, []], 2]]) {
    scenario({ rows, seconds: 90 });
    const lines = await capture(() => assert.rejects(() => consumeAttempt(EMAIL, IP),
      (e) => e instanceof TooManyAttemptsError && e.statusCode === 429 && e.retryAfter === 90));
    enOrden(['BEGIN', INSERT, WAIT], 'lee lo que falta');
    nada('COMMIT', 'el rechazo se lanza antes de confirmar');
    nada(CLEANUP, 'sin limpieza');
    assert.equal(inserts().length, count, 'con el primero en espera no se toca el segundo');
    assert.deepEqual(lines, []);
  }
});

test('error y Retry-After', () => {
  const text = (s) => new TooManyAttemptsError(s).message;
  assert.equal(text(1), 'Demasiados intentos. Espera 1 minuto o restablece tu contraseña');
  assert.equal(text(60), text(1));
  assert.equal(text(61), 'Demasiados intentos. Espera 2 minutos o restablece tu contraseña');
  assert.equal(text(900), 'Demasiados intentos. Espera 15 minutos o restablece tu contraseña');

  const headers = {};
  const res = {
    set: (name, value) => { headers[name] = value; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
  };
  const { warn } = console;
  console.warn = () => {};
  errorHandler(new TooManyAttemptsError(90), { method: 'POST', originalUrl: '/x' }, res);
  console.warn = warn;
  assert.equal(res.code, 429);
  assert.equal(headers['Retry-After'], '90');
  assert.equal(res.body.error.code, 'TOO_MANY_ATTEMPTS');
  assert.ok(!res.body.error.details, 'los segundos no van en details');
});

test('borrados', async () => {
  const { account, ip } = await params(EMAIL, IP);
  reset();
  await clearAttempts(EMAIL, IP);
  enOrden(['BEGIN', /ip_hash = ''$/, /ip_hash = \?::text$/, 'COMMIT'], 'primero la de cualquier IP');
  assert.deepEqual(rawCalls.map((c) => c.params), [[account], [account, ip]]);

  reset();
  await clearAccount(EMAIL);
  enOrden(['BEGIN', /ip_hash = ''$/, /WHERE account_hash = \?::text$/, 'COMMIT'], 'todas las de la cuenta');
  assert.deepEqual(rawCalls.map((c) => c.params), [[account], [account]]);
});

// ── Quién lo usa ─────────────────────────────────────────────────────────

const PASSWORD = 'Clave.Buena1';
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4);
const DELETE = /^tx:raw: DELETE FROM auth_throttles/;
const IDENTITY = /app_identidad_por_correo/;

/** Login: `registered` si el correo existe; `waiting` si el contador está en espera. */
const loginCase = ({ registered = true, status = 'active', company = 'activa', waiting = false } = {}) => reset({
  raw: (sql) => {
    if (sql.startsWith('INSERT')) return waiting ? [] : free;
    if (sql.includes('app_identidad')) return registered ? [{ usuario_id: 7, empresa_id: 3 }] : [];
    if (sql.startsWith('SELECT')) return [{ seconds: 90 }];
    return 1;
  },
  'usuarios.findFirst': () => ({
    id: 7, status, empresa_id: 3, email: EMAIL, password_hash: PASSWORD_HASH,
    roles: { nombre: 'admin' }, personas: { nombres: 'Ana', apellidos: 'Ríos' },
  }),
  'empresas.findFirst': () => ({ estado: company, slug: 'agencia' }),
});
const login = (password = PASSWORD) => authService.login({ email: EMAIL, password, ip: IP });
const errorOf = async (fn) => {
  try {
    await fn();
  } catch ({ statusCode, code, message }) {
    return { statusCode, code, message };
  }
  return assert.fail('debía fallar');
};
/** Las veces que `fn` llama a `bcrypt.compare`. */
const compares = async (fn) => {
  const { compare } = bcrypt;
  let count = 0;
  bcrypt.compare = (...args) => { count += 1; return compare(...args); };
  try { await fn(); } finally { bcrypt.compare = compare; }
  return count;
};
const deleted = () => rawCalls.filter((c) => c.sql.startsWith('DELETE')).map((c) => c.params);

test('login: apunta el intento antes de buscar el correo', async () => {
  loginCase();
  await login();
  enOrden([INSERT, 'COMMIT', IDENTITY], 'primero el contador');
  assert.equal(inserts()[1].params[0], accountHash(EMAIL));
  assert.notEqual(inserts()[1].params[1], '', 'con la IP de la petición');
});

test('login en espera: ni busca el correo ni compara, y responde igual exista o no', async () => {
  const errors = [];
  for (const registered of [true, false]) {
    loginCase({ registered, waiting: true });
    assert.equal(await compares(async () => errors.push(await errorOf(login))), 0, 'sin bcrypt');
    nada(IDENTITY, 'sin buscar el correo');
    nada(DELETE, 'sin borrar');
  }
  assert.equal(errors[0].statusCode, 429);
  assert.equal(errors[0].code, 'TOO_MANY_ATTEMPTS');
  assert.deepEqual(errors[0], errors[1]);
});

test('login: la contraseña mala no borra y el error no dice si el correo existe', async () => {
  const errors = [];
  for (const registered of [true, false]) {
    loginCase({ registered });
    errors.push(await errorOf(() => login('otra')));
    nada(DELETE, 'un fallo no borra contadores');
  }
  assert.equal(errors[0].statusCode, 401);
  assert.deepEqual(errors[0], errors[1]);
});

test('login: la contraseña buena borra, también con usuario inactivo o agencia suspendida', async () => {
  for (const [options, message] of [[{}, null], [{ status: 'inactive' }, /inactivo/], [{ company: 'suspendida' }, /suspendida/]]) {
    loginCase(options);
    if (message) await assert.rejects(login, message);
    else await login();
    assert.equal(deleted().length, 2, `borra los dos contadores ${JSON.stringify(options)}`);
    assert.deepEqual(deleted()[0], [accountHash(EMAIL)]);
    assert.equal(deleted()[1][0], accountHash(EMAIL));
  }
});

/** Restablecer con un código válido; `failing`: los borrados de contadores revientan. */
const resetCase = ({ failing = false } = {}) => {
  emailService.sendEmail = async () => ({ success: true });
  const hash = bcrypt.hashSync('123456', 4);
  reset({
    raw: (sql) => {
      if (sql.includes('app_identidad')) return [{ usuario_id: 7, empresa_id: 3 }];
      if (sql.startsWith('SELECT')) return [{ id: 'c1', codigo_hash: hash, intentos: 0 }];
      if (failing && sql.startsWith('DELETE')) throw new Error(`fallo con ${EMAIL}`);
      return 1;
    },
    'usuarios.findFirst': () => ({ id: 7, status: 'active' }),
    'usuarios.update': () => ({ id: 7, email: 'Guardado@Agencia.co', personas: { nombres: 'Ana' } }),
  });
};
const resetPassword = () => authService.resetPassword({ email: EMAIL, code: '123456', password: 'Nueva.Clave1' });

/** Un administrador cambia la contraseña de otro, cuyo correo guardado es `saved`. */
const adminCase = ({ failing = false } = {}) => {
  emailService.sendEmail = async () => ({ success: true });
  const row = {
    id: 7, email: 'guardado@agencia.co', status: 'active', persona_id: 1, rol_id: 2,
    roles: { nombre: 'asesor' }, personas: { nombres: 'Ana', apellidos: 'Ríos' },
  };
  reset({
    raw: (sql) => {
      if (failing && sql.startsWith('DELETE')) throw new Error(`fallo con ${row.email}`);
      return 1;
    },
    'usuarios.findFirst': () => row,
    'usuarios.update': () => row,
  });
};
const changeByAdmin = (solicitanteId = 1) => usersService.updateUser(7, { password: 'Nueva.Clave1' }, { id: solicitanteId, email: 'admin@agencia.co', role: 'admin' });

test('restablecer y el cambio por un administrador borran los del correo guardado, tras confirmar', async () => {
  for (const [prepare, act, saved] of [[resetCase, resetPassword, 'guardado@agencia.co'], [adminCase, changeByAdmin, 'guardado@agencia.co']]) {
    prepare();
    await act();
    // El primer COMMIT tras el cambio: al restablecer hay otra transacción antes, la que comprueba el código.
    const committed = log.indexOf('COMMIT', log.indexOf('tx:usuarios.update'));
    assert.ok(committed >= 0 && log.findIndex((l) => DELETE.test(l)) > committed, `borra después de confirmar\n${log.join('\n')}`);
    assert.deepEqual(deleted(), [[accountHash(saved)], [accountHash(saved)]], 'todas las de la cuenta');
  }
  adminCase();
  await changeByAdmin(7);
  nada(DELETE, 'cambiar la propia contraseña no borra: quien lo hace ya está dentro');
});

test('un borrado que falla no convierte en error un cambio ya confirmado', async () => {
  for (const [prepare, act] of [[resetCase, resetPassword], [adminCase, changeByAdmin]]) {
    prepare({ failing: true });
    const lines = await capture(act);
    assert.deepEqual(lines, ['[AUTH_THROTTLE_CLEAR_FAILED] Error'], 'se registra sin datos');
  }
});

(async () => {
  for (const { name, fn } of tests) {
    try {
      await fn();
    } catch (err) {
      console.error(`auth-throttle: falla «${name}»`);
      throw err;
    }
  }
  console.log('auth-throttle: todo en verde');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
