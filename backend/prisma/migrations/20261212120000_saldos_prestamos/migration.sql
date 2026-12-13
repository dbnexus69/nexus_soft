-- Saldos, préstamos entre ventas y devoluciones (spec 071). Separa dinero recibido, aplicado y
-- prestado entre ventas de clientes distintos; nada se borra, toda corrección es una reversión o
-- una anulación. Nombres en inglés, como `sale_drafts`/`sale_payment_allocations`.
--
-- `pagos_venta` sigue siendo lo APLICADO a servicios (reparto de la spec 069, intacto). Lo recibido
-- y no aplicado vive en `cash_receipts`; los préstamos entre ventas, en `balance_loans`. Los cálculos
-- de saldo y las validaciones de dinero viven en funciones de esta migración (`SECURITY INVOKER`,
-- para que la RLS de quien llama decida qué ve), no en JavaScript.

-- ───────────────────────── cash_receipts ─────────────────────────
-- Dinero que entró a la agencia para una venta y que esa venta retiene hasta que se aplica o se
-- presta. `tipo`: `abono` (un cliente paga su propia venta), `devolucion_prestamo` (alguien devuelve
-- en efectivo lo que su venta prestó) o `traslado_saldo` (la devolución sale del sin aplicar de OTRA
-- venta de quien devuelve, no de plata nueva). `venta_origen_id` solo en `traslado_saldo` (de dónde
-- sale el saldo que se traslada); `prestamo_id` en los dos tipos de devolución (a qué préstamo van).
CREATE TABLE "cash_receipts" (
    "id" TEXT NOT NULL,
    "empresa_id" INTEGER NOT NULL DEFAULT NULLIF(current_setting('app.empresa_id', true), '')::integer,
    "cliente_id" INTEGER NOT NULL,
    "venta_id" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "venta_origen_id" INTEGER,
    "prestamo_id" INTEGER,
    "monto" NUMERIC(14,2) NOT NULL,
    "metodo_pago_id" INTEGER,
    "referencia" TEXT,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "estado" TEXT NOT NULL DEFAULT 'vigente',
    "anulado_at" TIMESTAMP(3),
    "anulado_por_id" INTEGER,
    "motivo_anulacion" TEXT,
    "creado_por_id" INTEGER,
    "creado_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_receipts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "cash_receipts_monto_check" CHECK ("monto" > 0),
    CONSTRAINT "cash_receipts_tipo_check" CHECK ("tipo" IN ('abono', 'devolucion_prestamo', 'traslado_saldo')),
    CONSTRAINT "cash_receipts_estado_check" CHECK ("estado" IN ('vigente', 'anulado')),
    CONSTRAINT "cash_receipts_venta_origen_check" CHECK (
      ("tipo" = 'traslado_saldo' AND "venta_origen_id" IS NOT NULL)
      OR ("tipo" <> 'traslado_saldo' AND "venta_origen_id" IS NULL)
    ),
    CONSTRAINT "cash_receipts_prestamo_check" CHECK (
      ("tipo" IN ('devolucion_prestamo', 'traslado_saldo') AND "prestamo_id" IS NOT NULL)
      OR ("tipo" = 'abono' AND "prestamo_id" IS NULL)
    ),
    CONSTRAINT "cash_receipts_anulado_check" CHECK (
      ("estado" = 'anulado' AND "anulado_at" IS NOT NULL AND "anulado_por_id" IS NOT NULL AND "motivo_anulacion" IS NOT NULL)
      OR ("estado" = 'vigente' AND "anulado_at" IS NULL AND "anulado_por_id" IS NULL AND "motivo_anulacion" IS NULL)
    ),
    CONSTRAINT "cash_receipts_motivo_anulacion_check" CHECK (
      "motivo_anulacion" IS NULL OR char_length(btrim("motivo_anulacion")) BETWEEN 3 AND 255
    )
);

-- Para la clave ajena compuesta de `balance_loans.pago_id`→`pagos_venta` (ya existe, spec 069) y la
-- de `pagos_venta.ingreso_id`→`cash_receipts` más abajo.
CREATE UNIQUE INDEX "cash_receipts_id_empresa_id_key" ON "cash_receipts"("id", "empresa_id");
CREATE INDEX "cash_receipts_empresa_id_idx" ON "cash_receipts"("empresa_id");
CREATE INDEX "cash_receipts_cliente_id_idx" ON "cash_receipts"("cliente_id");
CREATE INDEX "cash_receipts_venta_id_idx" ON "cash_receipts"("venta_id");
CREATE INDEX "cash_receipts_venta_origen_id_idx" ON "cash_receipts"("venta_origen_id");
CREATE INDEX "cash_receipts_prestamo_id_idx" ON "cash_receipts"("prestamo_id");

ALTER TABLE "cash_receipts" ADD CONSTRAINT "cash_receipts_empresa_id_fkey"
  FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_receipts" ADD CONSTRAINT "cash_receipts_cliente_id_fkey"
  FOREIGN KEY ("cliente_id") REFERENCES "clientes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_receipts" ADD CONSTRAINT "cash_receipts_cliente_id_empresa_fkey"
  FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "clientes"("id", "empresa_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_receipts" ADD CONSTRAINT "cash_receipts_venta_id_fkey"
  FOREIGN KEY ("venta_id") REFERENCES "ventas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_receipts" ADD CONSTRAINT "cash_receipts_venta_id_empresa_fkey"
  FOREIGN KEY ("venta_id", "empresa_id") REFERENCES "ventas"("id", "empresa_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_receipts" ADD CONSTRAINT "cash_receipts_venta_origen_id_fkey"
  FOREIGN KEY ("venta_origen_id") REFERENCES "ventas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_receipts" ADD CONSTRAINT "cash_receipts_venta_origen_id_empresa_fkey"
  FOREIGN KEY ("venta_origen_id", "empresa_id") REFERENCES "ventas"("id", "empresa_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_receipts" ADD CONSTRAINT "cash_receipts_metodo_pago_id_fkey"
  FOREIGN KEY ("metodo_pago_id") REFERENCES "metodos_pago"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_receipts" ADD CONSTRAINT "cash_receipts_anulado_por_id_fkey"
  FOREIGN KEY ("anulado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_receipts" ADD CONSTRAINT "cash_receipts_creado_por_id_fkey"
  FOREIGN KEY ("creado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "cash_receipts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cash_receipts" FORCE ROW LEVEL SECURITY;
CREATE POLICY empresa_aislada ON "cash_receipts"
  USING (empresa_id = app_empresa_actual()) WITH CHECK (empresa_id = app_empresa_actual());

REVOKE ALL ON "cash_receipts" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON "cash_receipts" TO app_nexus;

-- ───────────────────────── balance_loans ─────────────────────────
-- Un préstamo saca dinero del sin aplicar de `venta_origen_id` y lo aplica a servicios de
-- `venta_destino_id` (reparto de la spec 069, igual que cualquier aplicación): `pago_id` es esa
-- aplicación. No es un ingreso nuevo, por eso no tiene su propia fila en `cash_receipts`.
CREATE TABLE "balance_loans" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL DEFAULT NULLIF(current_setting('app.empresa_id', true), '')::integer,
    "venta_origen_id" INTEGER NOT NULL,
    "venta_destino_id" INTEGER NOT NULL,
    "monto" NUMERIC(14,2) NOT NULL,
    "pago_id" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'vigente',
    "revertido_at" TIMESTAMP(3),
    "revertido_por_id" INTEGER,
    "motivo_reversion" TEXT,
    "creado_por_id" INTEGER,
    "creado_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "balance_loans_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "balance_loans_monto_check" CHECK ("monto" > 0),
    CONSTRAINT "balance_loans_estado_check" CHECK ("estado" IN ('vigente', 'revertido')),
    CONSTRAINT "balance_loans_ventas_distintas_check" CHECK ("venta_origen_id" <> "venta_destino_id"),
    CONSTRAINT "balance_loans_revertido_check" CHECK (
      ("estado" = 'revertido' AND "revertido_at" IS NOT NULL AND "revertido_por_id" IS NOT NULL AND "motivo_reversion" IS NOT NULL)
      OR ("estado" = 'vigente' AND "revertido_at" IS NULL AND "revertido_por_id" IS NULL AND "motivo_reversion" IS NULL)
    ),
    CONSTRAINT "balance_loans_motivo_reversion_check" CHECK (
      "motivo_reversion" IS NULL OR char_length(btrim("motivo_reversion")) BETWEEN 3 AND 255
    )
);

CREATE UNIQUE INDEX "balance_loans_id_empresa_id_key" ON "balance_loans"("id", "empresa_id");
CREATE INDEX "balance_loans_empresa_id_idx" ON "balance_loans"("empresa_id");
CREATE INDEX "balance_loans_venta_origen_id_idx" ON "balance_loans"("venta_origen_id");
CREATE INDEX "balance_loans_venta_destino_id_idx" ON "balance_loans"("venta_destino_id");
CREATE UNIQUE INDEX "balance_loans_pago_id_key" ON "balance_loans"("pago_id");

ALTER TABLE "balance_loans" ADD CONSTRAINT "balance_loans_empresa_id_fkey"
  FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "balance_loans" ADD CONSTRAINT "balance_loans_venta_origen_id_fkey"
  FOREIGN KEY ("venta_origen_id") REFERENCES "ventas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "balance_loans" ADD CONSTRAINT "balance_loans_venta_origen_id_empresa_fkey"
  FOREIGN KEY ("venta_origen_id", "empresa_id") REFERENCES "ventas"("id", "empresa_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "balance_loans" ADD CONSTRAINT "balance_loans_venta_destino_id_fkey"
  FOREIGN KEY ("venta_destino_id") REFERENCES "ventas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "balance_loans" ADD CONSTRAINT "balance_loans_venta_destino_id_empresa_fkey"
  FOREIGN KEY ("venta_destino_id", "empresa_id") REFERENCES "ventas"("id", "empresa_id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Sin FK hacia `pagos_venta`, a propósito: `pagos_venta.prestamo_id` (más abajo) ya referencia este
-- lado, y una clave en cada sentido forma un ciclo que ningún orden de borrado puede resolver (se
-- vio al desmontar las agencias de prueba). La integridad la da la app: `balanceLoans.js::prestarSaldo`
-- escribe las dos columnas en la misma transacción, y la FK de `pagos_venta.prestamo_id` sigue
-- exigiendo que el préstamo exista. `pago_id` queda como columna simple, única, sin ejecutar.
ALTER TABLE "balance_loans" ADD CONSTRAINT "balance_loans_revertido_por_id_fkey"
  FOREIGN KEY ("revertido_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "balance_loans" ADD CONSTRAINT "balance_loans_creado_por_id_fkey"
  FOREIGN KEY ("creado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "balance_loans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "balance_loans" FORCE ROW LEVEL SECURITY;
CREATE POLICY empresa_aislada ON "balance_loans"
  USING (empresa_id = app_empresa_actual()) WITH CHECK (empresa_id = app_empresa_actual());

REVOKE ALL ON "balance_loans" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON "balance_loans" TO app_nexus;
GRANT USAGE, SELECT ON SEQUENCE "balance_loans_id_seq" TO app_nexus;

-- ───────────────────── cash_receipts → balance_loans ─────────────────────
-- Se agrega después de crear las dos tablas (la clave ajena cruzada necesitaba que ambas existieran).
ALTER TABLE "cash_receipts" ADD CONSTRAINT "cash_receipts_prestamo_id_fkey"
  FOREIGN KEY ("prestamo_id") REFERENCES "balance_loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_receipts" ADD CONSTRAINT "cash_receipts_prestamo_id_empresa_fkey"
  FOREIGN KEY ("prestamo_id", "empresa_id") REFERENCES "balance_loans"("id", "empresa_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ───────────────────────── pagos_venta: columnas nuevas ─────────────────────────
-- Sin backfill (decisión de la spec): un abono de antes de esta migración queda con `ingreso_id` y
-- `prestamo_id` nulos y `estado = 'vigente'` por el default — sigue contando como aplicado de
-- siempre, y no genera sin aplicar porque no tiene `cash_receipts` detrás.
ALTER TABLE "pagos_venta" ADD COLUMN "ingreso_id" TEXT;
ALTER TABLE "pagos_venta" ADD COLUMN "prestamo_id" INTEGER;
ALTER TABLE "pagos_venta" ADD COLUMN "estado" TEXT NOT NULL DEFAULT 'vigente';

ALTER TABLE "pagos_venta" ADD CONSTRAINT "pagos_venta_estado_check" CHECK ("estado" IN ('vigente', 'revertido'));
-- Una aplicación es de un ingreso (plata/saldo propio recibido en esta venta) o de un préstamo (plata
-- de otra venta), nunca ninguno o los dos — salvo el legado, que no tiene ninguno.
ALTER TABLE "pagos_venta" ADD CONSTRAINT "pagos_venta_origen_aplicacion_check" CHECK (
  "ingreso_id" IS NULL OR "prestamo_id" IS NULL
);

CREATE INDEX "pagos_venta_ingreso_id_idx" ON "pagos_venta"("ingreso_id");
CREATE INDEX "pagos_venta_prestamo_id_idx" ON "pagos_venta"("prestamo_id");
CREATE INDEX "pagos_venta_estado_idx" ON "pagos_venta"("estado");

ALTER TABLE "pagos_venta" ADD CONSTRAINT "pagos_venta_ingreso_id_fkey"
  FOREIGN KEY ("ingreso_id") REFERENCES "cash_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pagos_venta" ADD CONSTRAINT "pagos_venta_ingreso_id_empresa_fkey"
  FOREIGN KEY ("ingreso_id", "empresa_id") REFERENCES "cash_receipts"("id", "empresa_id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- `balance_loans.pago_id` ya apunta hacia aquí (arriba); esta es la vuelta, para leer de qué
-- préstamo sale una aplicación sin tener que buscarlo por `pago_id` en sentido contrario.
ALTER TABLE "pagos_venta" ADD CONSTRAINT "pagos_venta_prestamo_id_fkey"
  FOREIGN KEY ("prestamo_id") REFERENCES "balance_loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pagos_venta" ADD CONSTRAINT "pagos_venta_prestamo_id_empresa_fkey"
  FOREIGN KEY ("prestamo_id", "empresa_id") REFERENCES "balance_loans"("id", "empresa_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ───────────────────────── Funciones de saldo (lectura) ─────────────────────────
-- `SECURITY INVOKER` (el default: no se declara `SECURITY DEFINER`) a propósito — a diferencia de
-- `app_asignar_numero`, aquí SÍ debe aplicar la RLS de quien llama: estas funciones no tienen que ver
-- más allá de lo que vería una consulta normal.
--
-- `sin_aplicar` = lo recibido vigente de esa venta − lo aplicado con `ingreso_id` (a sus propios
-- servicios) − lo prestado vigente hacia otras ventas − lo trasladado vigente como FUENTE de una
-- devolución por saldo de otra venta. `prestado_pendiente` = lo prestado vigente − lo devuelto
-- vigente de esos préstamos. `aplicado` cuenta cualquier `pagos_venta` vigente de esa venta, sea
-- financiado por ingreso propio o por un préstamo recibido.
--
-- `trasladado_saliente` se encontró escribiendo la tarea 8 (sin aplicarse todavía, corregido aquí
-- mismo en vez de en una migración nueva): un traslado de saldo (`cash_receipts.tipo =
-- 'traslado_saldo'`) solo deja huella en la venta de ORIGEN del préstamo (`venta_id`, vía
-- `recibido`) y en la venta FUENTE del traslado (`venta_origen_id` de esta tabla, sin relación con
-- `balance_loans.venta_origen_id`). Sin esta resta, la fuente seguía mostrando su sin aplicar
-- completo después de trasladar parte de él — el mismo peso contaba dos veces.
CREATE FUNCTION app_saldos_venta(p_venta INTEGER)
RETURNS TABLE(total NUMERIC(14,2), aplicado NUMERIC(14,2), sin_aplicar NUMERIC(14,2), prestado_pendiente NUMERIC(14,2), pendiente NUMERIC(14,2))
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH recibido AS (
    SELECT COALESCE(SUM(monto), 0) AS v FROM cash_receipts WHERE venta_id = p_venta AND estado = 'vigente'
  ),
  aplicado_propio AS (
    SELECT COALESCE(SUM(monto), 0) AS v FROM pagos_venta
    WHERE venta_id = p_venta AND ingreso_id IS NOT NULL AND estado = 'vigente'
  ),
  prestado_saliente AS (
    SELECT COALESCE(SUM(monto), 0) AS v FROM balance_loans WHERE venta_origen_id = p_venta AND estado = 'vigente'
  ),
  trasladado_saliente AS (
    SELECT COALESCE(SUM(monto), 0) AS v FROM cash_receipts
    WHERE venta_origen_id = p_venta AND tipo = 'traslado_saldo' AND estado = 'vigente'
  ),
  devuelto AS (
    SELECT COALESCE(SUM(cr.monto), 0) AS v FROM cash_receipts cr
    JOIN balance_loans bl ON bl.id = cr.prestamo_id
    WHERE bl.venta_origen_id = p_venta AND cr.tipo IN ('devolucion_prestamo', 'traslado_saldo') AND cr.estado = 'vigente'
  ),
  aplicado_total AS (
    SELECT COALESCE(SUM(monto), 0) AS v FROM pagos_venta WHERE venta_id = p_venta AND estado = 'vigente'
  ),
  venta AS (
    SELECT monto_total AS v FROM ventas WHERE id = p_venta
  )
  SELECT
    ROUND(venta.v::numeric, 2),
    ROUND(aplicado_total.v::numeric, 2),
    ROUND((recibido.v - aplicado_propio.v - prestado_saliente.v - trasladado_saliente.v)::numeric, 2),
    ROUND((prestado_saliente.v - devuelto.v)::numeric, 2),
    ROUND((venta.v - aplicado_total.v)::numeric, 2)
  FROM venta, recibido, aplicado_propio, prestado_saliente, trasladado_saliente, devuelto, aplicado_total
$$;

-- Por cliente: suma del sin aplicar y del prestado pendiente de todas sus ventas no borradas.
CREATE FUNCTION app_saldos_cliente(p_cliente INTEGER)
RETURNS TABLE(disponible NUMERIC(14,2), pendiente_recuperar NUMERIC(14,2))
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT
    ROUND(COALESCE(SUM(s.sin_aplicar), 0)::numeric, 2),
    ROUND(COALESCE(SUM(s.prestado_pendiente), 0)::numeric, 2)
  FROM ventas v
  CROSS JOIN LATERAL app_saldos_venta(v.id) s
  WHERE v.cliente_id = p_cliente AND v.deleted_at IS NULL
$$;

GRANT EXECUTE ON FUNCTION app_saldos_venta(INTEGER) TO app_nexus;
GRANT EXECUTE ON FUNCTION app_saldos_cliente(INTEGER) TO app_nexus;

-- ───────────────────────── Funciones de validación ─────────────────────────
-- Código de error propio (clase `SA`, de "saldos"): `SA400` para una regla de negocio (algo que el
-- asesor pidió y no se puede, 400) y `SA409` para un conflicto de estado (algo que ya cambió, 409).
-- El backend traduce esos SQLSTATE a `BadRequestError`/`ConflictError` (tarea 3 del plan).

-- `boolean`, no `void`: Prisma no sabe deserializar una columna `void` desde `$queryRaw`.
CREATE FUNCTION app_validar_tope_venta(p_venta INTEGER) RETURNS boolean
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  s RECORD;
BEGIN
  SELECT * INTO s FROM app_saldos_venta(p_venta);
  IF s.total IS NULL THEN
    RAISE EXCEPTION 'La venta % no existe', p_venta USING ERRCODE = 'SA400';
  END IF;
  IF s.aplicado + s.sin_aplicar + s.prestado_pendiente > s.total THEN
    RAISE EXCEPTION 'La venta % supera su total (aplicado % + sin aplicar % + prestado pendiente % > %)',
      p_venta, s.aplicado, s.sin_aplicar, s.prestado_pendiente, s.total USING ERRCODE = 'SA400';
  END IF;
  RETURN true;
END;
$$;

CREATE FUNCTION app_validar_prestamo(p_origen INTEGER, p_destino INTEGER, p_monto NUMERIC) RETURNS boolean
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  so RECORD;
  sd RECORD;
BEGIN
  IF p_origen = p_destino THEN
    RAISE EXCEPTION 'La venta de origen y la de destino de un préstamo no pueden ser la misma' USING ERRCODE = 'SA400';
  END IF;
  IF p_monto IS NULL OR p_monto <= 0 THEN
    RAISE EXCEPTION 'El monto del préstamo debe ser mayor que cero' USING ERRCODE = 'SA400';
  END IF;
  SELECT * INTO so FROM app_saldos_venta(p_origen);
  SELECT * INTO sd FROM app_saldos_venta(p_destino);
  IF so.total IS NULL THEN
    RAISE EXCEPTION 'La venta de origen % no existe', p_origen USING ERRCODE = 'SA400';
  END IF;
  IF sd.total IS NULL THEN
    RAISE EXCEPTION 'La venta de destino % no existe', p_destino USING ERRCODE = 'SA400';
  END IF;
  IF p_monto > so.sin_aplicar THEN
    RAISE EXCEPTION 'El préstamo (%) supera el sin aplicar de la venta de origen (%)', p_monto, so.sin_aplicar
      USING ERRCODE = 'SA400';
  END IF;
  IF sd.pendiente = 0 THEN
    RAISE EXCEPTION 'La venta de destino % no tiene pendiente', p_destino USING ERRCODE = 'SA400';
  END IF;
  IF p_monto > sd.pendiente THEN
    RAISE EXCEPTION 'El préstamo (%) supera el pendiente de la venta de destino (%)', p_monto, sd.pendiente
      USING ERRCODE = 'SA400';
  END IF;
  RETURN true;
END;
$$;

CREATE FUNCTION app_validar_devolucion(p_prestamo INTEGER, p_monto NUMERIC) RETURNS boolean
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  l RECORD;
  devuelto NUMERIC;
  pendiente NUMERIC;
BEGIN
  IF p_monto IS NULL OR p_monto <= 0 THEN
    RAISE EXCEPTION 'El monto de la devolución debe ser mayor que cero' USING ERRCODE = 'SA400';
  END IF;
  SELECT * INTO l FROM balance_loans WHERE id = p_prestamo;
  IF l.id IS NULL THEN
    RAISE EXCEPTION 'El préstamo % no existe', p_prestamo USING ERRCODE = 'SA400';
  END IF;
  IF l.estado <> 'vigente' THEN
    RAISE EXCEPTION 'El préstamo % no está vigente', p_prestamo USING ERRCODE = 'SA409';
  END IF;
  SELECT COALESCE(SUM(monto), 0) INTO devuelto FROM cash_receipts
  WHERE prestamo_id = p_prestamo AND tipo IN ('devolucion_prestamo', 'traslado_saldo') AND estado = 'vigente';
  pendiente := ROUND((l.monto - devuelto)::numeric, 2);
  IF p_monto > pendiente THEN
    RAISE EXCEPTION 'La devolución (%) supera el pendiente del préstamo (%)', p_monto, pendiente USING ERRCODE = 'SA400';
  END IF;
  RETURN true;
END;
$$;

-- Se usa también desde `cashReceipts.registrarDevolucion` (tarea 4) para la fuente «saldo»: antes
-- de trasladar, comprueba que la venta que presta tenga sin aplicar suficiente, igual que un préstamo.
CREATE FUNCTION app_validar_traslado_saldo(p_venta_fuente INTEGER, p_monto NUMERIC) RETURNS boolean
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  s RECORD;
BEGIN
  IF p_monto IS NULL OR p_monto <= 0 THEN
    RAISE EXCEPTION 'El monto a trasladar debe ser mayor que cero' USING ERRCODE = 'SA400';
  END IF;
  SELECT * INTO s FROM app_saldos_venta(p_venta_fuente);
  IF s.total IS NULL THEN
    RAISE EXCEPTION 'La venta % no existe', p_venta_fuente USING ERRCODE = 'SA400';
  END IF;
  IF p_monto > s.sin_aplicar THEN
    RAISE EXCEPTION 'El traslado (%) supera el sin aplicar de la venta % (%)', p_monto, p_venta_fuente, s.sin_aplicar
      USING ERRCODE = 'SA400';
  END IF;
  RETURN true;
END;
$$;

CREATE FUNCTION app_validar_anulacion_ingreso(p_ingreso TEXT) RETURNS boolean
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  r RECORD;
  usado INTEGER;
  s RECORD;
BEGIN
  SELECT * INTO r FROM cash_receipts WHERE id = p_ingreso;
  IF r.id IS NULL THEN
    RAISE EXCEPTION 'El ingreso % no existe', p_ingreso USING ERRCODE = 'SA400';
  END IF;
  IF r.estado <> 'vigente' THEN
    RAISE EXCEPTION 'El ingreso % no está vigente', p_ingreso USING ERRCODE = 'SA409';
  END IF;
  SELECT COUNT(*) INTO usado FROM pagos_venta WHERE ingreso_id = p_ingreso AND estado = 'vigente';
  IF usado > 0 THEN
    RAISE EXCEPTION 'El ingreso % ya tiene aplicaciones y no se puede anular directamente', p_ingreso USING ERRCODE = 'SA409';
  END IF;
  SELECT * INTO s FROM app_saldos_venta(r.venta_id);
  IF ROUND((s.sin_aplicar - r.monto)::numeric, 2) < 0 THEN
    RAISE EXCEPTION 'Anular el ingreso % dejaría el sin aplicar de la venta % en negativo', p_ingreso, r.venta_id
      USING ERRCODE = 'SA409';
  END IF;
  RETURN true;
END;
$$;

-- Solo la devolución más reciente (por fecha de creación, desempatado por id) de un préstamo se
-- puede revertir, de una en una, de la más nueva a la más vieja.
CREATE FUNCTION app_es_devolucion_mas_reciente(p_devolucion TEXT) RETURNS boolean
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT cr.id = (
    SELECT cr2.id FROM cash_receipts cr2
    WHERE cr2.prestamo_id = cr.prestamo_id
      AND cr2.tipo IN ('devolucion_prestamo', 'traslado_saldo')
      AND cr2.estado = 'vigente'
    ORDER BY cr2.creado_at DESC, cr2.id DESC
    LIMIT 1
  )
  FROM cash_receipts cr WHERE cr.id = p_devolucion
$$;

GRANT EXECUTE ON FUNCTION app_validar_tope_venta(INTEGER) TO app_nexus;
GRANT EXECUTE ON FUNCTION app_validar_prestamo(INTEGER, INTEGER, NUMERIC) TO app_nexus;
GRANT EXECUTE ON FUNCTION app_validar_devolucion(INTEGER, NUMERIC) TO app_nexus;
GRANT EXECUTE ON FUNCTION app_validar_traslado_saldo(INTEGER, NUMERIC) TO app_nexus;
GRANT EXECUTE ON FUNCTION app_validar_anulacion_ingreso(TEXT) TO app_nexus;
GRANT EXECUTE ON FUNCTION app_es_devolucion_mas_reciente(TEXT) TO app_nexus;

REVOKE ALL ON FUNCTION app_saldos_venta(INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_saldos_cliente(INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_validar_tope_venta(INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_validar_prestamo(INTEGER, INTEGER, NUMERIC) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_validar_devolucion(INTEGER, NUMERIC) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_validar_traslado_saldo(INTEGER, NUMERIC) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_validar_anulacion_ingreso(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_es_devolucion_mas_reciente(TEXT) FROM PUBLIC, anon, authenticated;
