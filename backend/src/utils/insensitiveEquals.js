/**
 * Filtro Prisma de igualdad exacta sin distinguir mayúsculas.
 *
 * Prisma traduce `{ equals, mode: 'insensitive' }` a `ILIKE` en PostgreSQL sin escapar el valor, así
 * que `_` y `%` funcionaban como comodines: «Basic _ XS» encontraba «Basic / XS». Se escapan con `\`,
 * el carácter de escape por defecto de `ILIKE`.
 */
function insensitiveEquals(value) {
  return { equals: String(value).replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' };
}

module.exports = { insensitiveEquals };
