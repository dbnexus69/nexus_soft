const prisma = require('../config/db');
const { empresaActual } = require('../config/tenant');

/**
 * Anticipación de los avisos de la agencia activa (spec 058): las horas de un check-in «crítico» y los días
 * de un crédito por vencer. Las columnas son `NOT NULL` con default, así que solo falta la fila si no hay
 * empresa en el contexto; entonces se usan los mismos valores por defecto de la migración, y las consultas
 * que siguen tampoco ven filas por RLS.
 */
const DEFAULT_CHECKIN_HOURS = 48;
const DEFAULT_CREDIT_DAYS = 3;

async function noticeWindows() {
  const empresaId = empresaActual();
  const empresa = empresaId === null ? null : await prisma.empresas.findUnique({
    where: { id: empresaId },
    select: { aviso_checkin_horas: true, aviso_credito_dias: true },
  });
  return {
    checkinHours: empresa?.aviso_checkin_horas ?? DEFAULT_CHECKIN_HOURS,
    creditDays: empresa?.aviso_credito_dias ?? DEFAULT_CREDIT_DAYS,
  };
}

module.exports = { noticeWindows };
