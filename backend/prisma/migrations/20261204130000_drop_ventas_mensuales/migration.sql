-- `ventas_mensuales` era un resumen mensual de ventas que nada llegó a leer ni escribir: ya era una tabla
-- muerta cuando la migración multiempresa la adaptó (docs/decisions/multi-tenant-agencias-independientes.md,
-- sección 10). Las estadísticas se calculan sobre `ventas`. Con la tabla se van su política RLS, sus índices
-- y su clave ajena a `empresas`.
DROP TABLE "ventas_mensuales";
