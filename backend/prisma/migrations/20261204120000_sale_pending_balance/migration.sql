-- Lo que queda por cobrar de una venta, escrito una sola vez.
--
-- Antes la fórmula estaba copiada a mano en trece consultas (dashboard, cartera, informes de crédito,
-- avisos de vencimiento y deuda de responsables), en dos variantes: con `GREATEST(..., 0)` y sin él.
-- Hoy las dos dan lo mismo en todos esos sitios —todos filtran ventas con saldo, y el estado se deriva
-- del dinero—, pero dos definiciones que coinciden por cómo están los datos pueden dejar de coincidir.
-- Se fija la variante segura: una venta pagada de más (p. ej. tras corregir un precio a la baja) no
-- tiene saldo negativo que reste deuda de las demás.
--
-- Recibe los dos importes y no la fila entera: con `SET search_path` (que piden los asesores de
-- seguridad de Supabase) Postgres no puede integrar la función en la consulta, y pasar la fila entera
-- obligaría a construirla en cada llamada.
CREATE FUNCTION app_sale_pending_balance(total DOUBLE PRECISION, paid DOUBLE PRECISION)
RETURNS DOUBLE PRECISION
LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT GREATEST(COALESCE(total, 0) - COALESCE(paid, 0), 0)
$$;

REVOKE EXECUTE ON FUNCTION public.app_sale_pending_balance(DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.app_sale_pending_balance(DOUBLE PRECISION, DOUBLE PRECISION) TO app_nexus;
