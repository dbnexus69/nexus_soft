# Spec 070 — «Por cobrar» con el reparto real de los abonos

**Estado: completada (2026-12-07): pruebas con BD en verde y confirmada en pantalla por el usuario.** · **Toca la base compartida:** no (solo lectura de `sale_payment_allocations`) · **Rama:** `feat-bayrol` · **Relacionadas:** 069 (reparto de abonos), 013 (dashboard)

## Qué y por qué

Con la spec 069 cada abono dice cuánto fue al proveedor y cuánto a la agencia en cada servicio. La ventana de «Por cobrar» del dashboard seguía repartiendo lo pendiente en proporción al costo y la TA de cada venta. El usuario pidió que use el dato real y que muestre el detalle por proveedor.

## Decisiones (usuario, 2026-12-07)

1. Va en las cifras que ya existen: la tarjeta «Por cobrar» y su ventana «De quién es el dinero por cobrar». No hay paneles nuevos.
2. Lo pendiente para proveedores y para la agencia sale del reparto real. Los abonos anteriores a la 069, sin repartir, se descuentan **en proporción** a lo que queda, como hasta ahora.
3. Detalle por proveedor: cuánto falta cobrar para cada uno y cuánto ya se cobró en esas mismas ventas. Se ven 6, con «Ver los N proveedores» hasta 20 (el tope del servidor).

## Reglas

- A cada servicio le falta su costo menos lo abonado al proveedor, y su TA + IVA menos lo abonado a la agencia. Lo que el total de una venta tiene de más sobre sus servicios es «sin desglosar» (ventas antiguas).
- Los abonos sin repartir se descuentan multiplicando lo que falta en cada parte por `pendiente / lo que falta`. Con eso, las tres partes suman siempre el pendiente, y una venta sin ningún reparto queda igual que antes.
- La parte de la agencia es TA + IVA, la misma que reparte un abono. Antes el IVA caía en «sin desglosar» y contaba esas ventas como sin desglose: ya no.
- «Cobrado» de un proveedor es lo cobrado al cliente para él, no lo que se le pagó: los pagos a proveedores no están en el sistema.
- La cifra de la tarjeta «Por cobrar» no cambia: es el total pendiente.

## Fuera de alcance

- «Ingresado en el periodo» y la ganancia del freelancer siguen con la TA proporcional.
- Las columnas `creditProveedores` y `creditTa` de `dashboardAggregates.sql` siguen proporcionales; ninguna pantalla las muestra.
