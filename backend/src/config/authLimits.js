// Límites de acceso (spec 077, B1, C1 y C2). Cambiarlos aquí basta.
module.exports = {
  // B1: fallos libres por correo + IP y por correo desde cualquier IP; después, la escala de esperas.
  FREE_FAILURES_PER_ACCOUNT_IP: 5,
  FREE_FAILURES_PER_ACCOUNT: 50,
  BLOCK_MINUTES: [1, 2, 4, 8, 15],
  FAILURE_WINDOW_HOURS: 24,
  // B1: fallos al entrar desde una IP, con cualquier correo.
  LOGIN_IP_MAX_FAILURES: 30,
  LOGIN_IP_WINDOW_MINUTES: 10,
  // C2: peticiones de cada paso de la recuperación desde una IP.
  RECOVERY_IP_MAX_REQUESTS: 20,
  RECOVERY_IP_WINDOW_MINUTES: 10,
  // C1: códigos de recuperación por cuenta.
  RECOVERY_CODE_COOLDOWN_SECONDS: 50,
  RECOVERY_CODES_MAX: 10,
  RECOVERY_CODES_WINDOW_HOURS: 24,
};
