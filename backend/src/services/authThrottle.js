/**
 * Límite de intentos por cuenta (spec 077, B). En la base y no en memoria porque Render reinicia el servicio.
 * SQL crudo: cada contador se apunta en una sola sentencia, para que peticiones a la vez no pasen de los libres.
 */
const crypto = require('node:crypto');
const net = require('node:net');
const { Prisma } = require('@prisma/client');
const prisma = require('../config/db');
const env = require('../config/env');
const limits = require('../config/authLimits');
const { TooManyAttemptsError } = require('../errors/AppError');

const CLEANUP_BATCH = 100;

/** Clave de una IP: la IPv4 tal cual y la IPv6 por su /64, que es lo que tiene un solo cliente. */
function ipKey(ip) {
  const address = String(ip || '').trim().split('%')[0];
  if (net.isIPv4(address)) return address;
  if (!net.isIPv6(address)) return 'unknown';
  // `URL` da la forma canónica: minúsculas, sin ceros a la izquierda y con la IPv4 final en hexadecimal.
  const [head, tail] = new URL(`http://[${address}]`).hostname.slice(1, -1).split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') {
    return groups.slice(6).flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255]).join('.');
  }
  return `${groups.slice(0, 4).join(':')}::/64`;
}

// El secreto se lee en cada llamada. El tipo va en el texto para que un correo y una IP nunca den el mismo hash.
const hmac = (kind, value) => crypto.createHmac('sha256', env.jwtSecret).update(`auth-throttle:${kind}:${value}`).digest('hex');
const accountHash = (email) => hmac('account', String(email || '').trim().toLowerCase());
const ipHash = (ip) => hmac('ip', ipKey(ip));

const scale = () => Prisma.sql`ARRAY[${Prisma.join(limits.BLOCK_MINUTES)}]::int[]`;
const windowStart = () => Prisma.sql`now() - make_interval(hours => ${limits.FAILURE_WINDOW_HOURS}::int)`;

/** `blocked_until` para la cuenta `failures`: nada hasta el último fallo libre; desde ahí, la escala. */
const blockedUntil = (failures, free) => Prisma.sql`CASE WHEN ${failures} >= ${free}::int THEN now() + make_interval(mins =>
  (${scale()})[LEAST(${failures} - ${free}::int + 1, ${limits.BLOCK_MINUTES.length}::int)]) END`;

/** Apunta un intento. Sin fila de vuelta, el contador está en espera. */
function countAttempt(tx, account, ip, free) {
  const first = Prisma.sql`1`;
  const next = Prisma.sql`(CASE WHEN auth_throttles.window_started_at > ${windowStart()} THEN auth_throttles.failures + 1 ELSE 1 END)`;
  return tx.$queryRaw`
    INSERT INTO auth_throttles (account_hash, ip_hash, failures, window_started_at, blocked_until)
    VALUES (${account}::text, ${ip}::text, ${first}, now(), ${blockedUntil(first, free)})
    ON CONFLICT (account_hash, ip_hash) DO UPDATE SET
      failures = ${next},
      window_started_at = CASE WHEN auth_throttles.window_started_at > ${windowStart()} THEN auth_throttles.window_started_at ELSE now() END,
      blocked_until = ${blockedUntil(next, free)}
    WHERE auth_throttles.blocked_until IS NULL OR auth_throttles.blocked_until <= now()
    RETURNING failures, blocked_until IS NOT NULL AS blocked`;
}

/** Borra una tanda de filas vencidas y sin espera. No se espera: si falla, se hará en la siguiente. */
function cleanup() {
  prisma.$executeRaw`
    WITH stale AS (
      SELECT account_hash, ip_hash FROM auth_throttles
      WHERE window_started_at <= ${windowStart()} AND (blocked_until IS NULL OR blocked_until <= now())
      LIMIT ${CLEANUP_BATCH}::int
      FOR UPDATE SKIP LOCKED
    )
    DELETE FROM auth_throttles t USING stale s WHERE t.account_hash = s.account_hash AND t.ip_hash = s.ip_hash`
    .catch((err) => console.error('[AUTH_THROTTLE_CLEANUP_FAILED]', err.code || err.name));
}

/** Se llama ANTES de comprobar la contraseña. Lanza `TooManyAttemptsError` si hay una espera en curso. */
async function consumeAttempt(email, ip) {
  const account = accountHash(email);
  // Siempre en este orden, para que dos peticiones no se bloqueen entre sí.
  const counters = [
    { name: 'account', ip: '', free: limits.FREE_FAILURES_PER_ACCOUNT },
    { name: 'account_ip', ip: ipHash(ip), free: limits.FREE_FAILURES_PER_ACCOUNT_IP },
  ];
  const started = await prisma.transaccion(async (tx) => {
    const waits = [];
    for (const counter of counters) {
      const [row] = await countAttempt(tx, account, counter.ip, counter.free);
      if (!row) {
        const [wait] = await tx.$queryRaw`
          SELECT GREATEST(1, CEIL(EXTRACT(EPOCH FROM (blocked_until - clock_timestamp()))))::int AS seconds
          FROM auth_throttles WHERE account_hash = ${account}::text AND ip_hash = ${counter.ip}::text`;
        // Lanzar dentro deshace la transacción: un rechazo no suma en el otro contador.
        throw new TooManyAttemptsError(wait?.seconds || 1);
      }
      if (row.blocked) waits.push(counter.name);
    }
    return waits;
  });
  // Ya confirmada: una espera deshecha ni se registra ni limpia.
  if (!started.length) return;
  for (const name of started) console.warn('[AUTH_THROTTLED]', `counter=${name}`, `account=${account.slice(0, 8)}`);
  cleanup();
}

// Los borrados siguen el orden de `consumeAttempt`: primero la fila de cualquier IP.
const deleteAnyIp = (tx, account) => tx.$executeRaw`DELETE FROM auth_throttles WHERE account_hash = ${account}::text AND ip_hash = ''`;

/** La contraseña era correcta: fuera la fila de esa IP y la de cualquier IP. */
async function clearAttempts(email, ip) {
  const account = accountHash(email);
  await prisma.transaccion(async (tx) => {
    await deleteAnyIp(tx, account);
    await tx.$executeRaw`DELETE FROM auth_throttles WHERE account_hash = ${account}::text AND ip_hash = ${ipHash(ip)}::text`;
  });
}

/** Contraseña restablecida: fuera los contadores de la cuenta desde todas las IP. */
async function clearAccount(email) {
  const account = accountHash(email);
  await prisma.transaccion(async (tx) => {
    await deleteAnyIp(tx, account);
    await tx.$executeRaw`DELETE FROM auth_throttles WHERE account_hash = ${account}::text`;
  });
}

module.exports = { consumeAttempt, clearAttempts, clearAccount, ipKey, accountHash };
