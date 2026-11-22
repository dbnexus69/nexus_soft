-- Spec 058: anticipación de los avisos (notificaciones) de cada agencia.
--
-- `aviso_checkin_horas` es la ventana de un check-in pendiente: la campana, el filtro «crítico» de itinerarios
-- y el panel del dashboard usan este número en vez de las 48 h fijas de antes (supuesto S3). `aviso_credito_dias`
-- es con cuántos días de anticipación se avisa un crédito con saldo antes de su `fecha_vence_credito`.
-- Los valores por defecto (48 y 3) dejan a las agencias existentes como estaban en el check-in.
--
-- `app_empresa_solo_perfil` solo bloquea una lista de columnas reservadas al superadministrador, así que la
-- agencia puede cambiar estas sin tocar el disparador. Los permisos de `empresas` ya cubren las columnas nuevas.
--
-- Sin índices nuevos: se decide con `EXPLAIN` de las consultas de la spec (tarea T1), no por adelantado.

ALTER TABLE "empresas"
  ADD COLUMN "aviso_checkin_horas" INTEGER NOT NULL DEFAULT 48,
  ADD COLUMN "aviso_credito_dias"  INTEGER NOT NULL DEFAULT 3,
  ADD CONSTRAINT "empresas_aviso_checkin_horas_check" CHECK ("aviso_checkin_horas" BETWEEN 1 AND 168),
  ADD CONSTRAINT "empresas_aviso_credito_dias_check"  CHECK ("aviso_credito_dias" BETWEEN 0 AND 60);
