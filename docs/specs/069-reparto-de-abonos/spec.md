# Spec 069 — Reparto de abonos entre proveedor y agencia

**Estado: completada (2026-12-07): migración aplicada en local, pruebas en verde y confirmada en pantalla; migración aplicada en producción (2026-12-07).** · **Toca la base compartida:** sí (tabla nueva `sale_payment_allocations` y un único `(id, empresa_id)` en `pagos_venta`; aditiva) · **Rama:** `feat-bayrol` · **Relacionadas:** 002 T7 (cobros), 041 (IVA opcional), 045 (corregir servicios), 047 (fecha anterior), 068 (borradores)

## Qué y por qué

Un abono del cliente (`pagos_venta`) era un monto suelto sobre la venta: no decía qué servicio pagaba ni qué parte de ese dinero era del proveedor (`costo_proveedor`) y qué parte de la agencia (`ta` + `iva`). La agencia quiere registrar cada abono repartido por servicio, con la parte del proveedor y la de la agencia.

## Decisiones (usuario, 2026-12-07)

1. Lo que se reparte es el abono del cliente. Un abono se reparte entre **uno o varios servicios** de la venta y, en cada uno, en **parte proveedor** y **parte agencia**. Las partes las escribe el usuario; la pantalla solo propone «saldar todo».
2. La parte agencia cubre **TA + IVA**: dos casillas por servicio, no tres.
3. El reparto **reemplaza** al abono simple en los tres sitios donde se cobra: el asistente (paso «Pago»), la ventana de abonos de la venta y el cobro desde la cartera. Es **obligatorio también al crear la venta**.
4. Los abonos anteriores a esta spec quedan **sin repartir** y se muestran así. No se reparten automáticamente.

## Reglas

- La suma de las partes es igual al monto del abono, en céntimos (422 si no).
- Cada servicio repartido es de la venta (400 si no).
- Por servicio, lo abonado al proveedor no supera su `costo_proveedor` y lo abonado a la agencia no supera su `ta + iva` (400, con el disponible). Los abonos sin repartir no cuentan para este tope.
- Siguen las reglas de siempre: ni venta anulada ni pagada, y el abono no supera lo pendiente.
- Corregir un servicio (045) no puede dejar su costo por debajo de lo ya abonado al proveedor, ni su TA + IVA por debajo de lo abonado a la agencia.
- Borrar un abono borra su reparto.
- El pagado de la venta y su estado siguen saliendo de la suma de `pagos_venta.monto`.

## Fuera de alcance

- Pagos de la agencia al proveedor (egresos) y conciliación con el proveedor.
- Que el dashboard, la cartera o la ganancia del freelancer lean el reparto: siguen proporcionales. Ahora hay un dato real que podría sustituir al estimado de `stats.service.js` (`sqlPendienteProveedor`) en una spec posterior.
