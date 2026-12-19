# Dinero e IVA

Documento vivo: describe cómo se calculan hoy los importes de una venta, el IVA, los cobros, las comisiones, la cartera y las cifras de dinero del dashboard. Cada regla cita la spec de donde sale; la historia y el detalle están en esa spec. Cómo se crea y se corrige una venta va en [ventas](ventas.md); quién puede ver o tocar cada cosa, en [multitenencia y permisos](multitenencia-y-permisos.md). Separación definida en la [spec 049](../specs/049-documentos-vivos/spec.md).

Fuentes: specs [002](../specs/002-estabilizacion-multi-tenant/spec.md), [005](../specs/005-iva-sobre-ta/spec.md), [013](../specs/013-iva-en-dashboard/spec.md), [018](../specs/018-cartera-asesor-y-contacto/spec.md), [026](../specs/026-rol-freelancer/spec.md), [037](../specs/037-facturacion-electronica/spec.md), [039](../specs/039-revision-de-logica-y-permisos/spec.md), [041](../specs/041-iva-opcional-por-servicio/spec.md), [045](../specs/045-corregir-servicios-venta/spec.md), [058](../specs/058-notificaciones/spec.md), [069](../specs/069-reparto-de-abonos/spec.md), [071](../specs/071-saldos-prestamos-y-devoluciones/spec.md) y [072](../specs/072-pagos-por-proveedor/spec.md).

## Importes de un servicio y de la venta

- Cada servicio lleva dos cifras que escribe el asesor: `costo_proveedor` (lo que se le paga al proveedor) y `ta` (Tarifa Administrativa, el margen neto de la agencia) (005).
- El IVA es el 19 % de la TA (`TASA_IVA` en `saleTotals.js`), fijo para toda la aplicación, sin tasa por agencia ni por producto (005).
- El total de un servicio es costo + TA + IVA, y el de la venta, la suma de sus servicios (005 C2).
- El IVA siempre lo calcula el servidor desde la TA; si el cuerpo trae `iva`, se ignora (005 C6). Un `total` o `subtotal` explícito tiene que cuadrar con costo + TA + IVA; si no, 422 (039 H6, decisión 3).
- La cabecera de la venta se recalcula siempre desde sus servicios y pagos, nunca con cifras del cliente (002; 039, revisado sin hallazgo).
- Los importes se redondean a céntimos (`aCentimos`). En la base siguen como `Float`; pasarlos a `Decimal` es una migración aparte, no hecha (002 T7, 039 fuera de alcance).

## IVA opcional por servicio

- Cada servicio tiene un interruptor de IVA (`incluye_iva`), encendido por defecto. Apagarlo deja su IVA en 0 y baja su total exactamente el 19 % de su TA; la TA y el costo no cambian. En una misma venta o cotización pueden mezclarse servicios con y sin IVA (041).
- Lo puede apagar quien crea la venta o la cotización, sin permiso aparte (041).
- `iva` guarda el monto real e `incluye_iva`, la intención (041). En una venta ya creada se cambia corrigiendo el servicio (045, que reemplaza el «una venta guardada no se edita» de la 041).

## Lo que es ingreso y lo que no

- `ta` y `ta_total` son el margen neto: el IVA nunca entra en ellos. Así no contamina el ingreso del dashboard (`totalRevenue`), el ranking de asesores ni el reparto de la cartera (005 C3).
- Se decidió así y se mantiene: el asesor escribe la TA neta y el IVA se suma aparte. La alternativa, sacar el IVA de dentro de la TA, se probó y se revirtió por decisión del usuario (005, registro del 2026-10-17).
- La comisión sugerida del comisionista y la «Ganancia Oficina» se calculan sobre la TA neta, nunca sobre TA + IVA. La «Ganancia Oficina» es TA menos comisión (005 C4, C5; 041).
- La ganancia del freelancer es la TA cobrada de sus ventas, la cifra «Ingresado en el periodo» del dashboard con alcance `own`: la TA completa si la venta está pagada, proporcional a lo abonado si no. No incluye comisiones (026).
- El voucher del cliente muestra un solo total, con el IVA ya dentro, y en «Resumen de pago» la línea IVA dice «Incluido» si la venta tiene IVA, no el monto (005; 041, registro del 2026-11-11; confirmado por el usuario, 2026-11-20). Las pantallas internas (asistente, detalle) muestran el desglose TA / IVA / total (005).

## Cobros

- Recibir no es aplicar: un abono registra el dinero que entró (`cash_receipts`) y, aparte, lo que se aplica a servicios (`pagos_venta`). Solo lo aplicado cuenta como pagado; lo demás queda «sin aplicar» en la venta, para aplicarlo después o prestarlo (071).
- Tope por venta: aplicado + sin aplicar + prestado pendiente de recuperar nunca supera el total (400). En el alta, si los abonos superan el total, la venta no se crea (002 T7, B12; 071).
- Cobrar bloquea la venta (`bloquearVenta`, `SELECT … FOR UPDATE`) antes de leer importes, así que dos operaciones simultáneas no se pisan (002 T7, 039 H11).
- El estado de cobro (crédito, abonado, pagado) lo calcula el servidor desde los pagos; el cliente no manda totales para decidirlo (002 T7).
- Un abono con un método de pago que no existe da 400, en el alta y al cobrar (039 H12).
- Un abono no se borra. Un ingreso que todavía no se aplicó ni se prestó lo anula cualquier asesor, con motivo; nada desaparece del historial (071, que reemplaza el borrado de 039 H9 y H16).
- No se le devuelve dinero al cliente: una corrección que deje el total por debajo de lo pagado se rechaza (045). Las «devoluciones» de la 071 son las de un préstamo, no reembolsos.

## Reparto de abonos

- Cada abono del cliente se reparte entre uno o varios servicios de la venta y, en cada uno, en la parte del proveedor y la de la agencia (`sale_payment_allocations`). La parte de la agencia cubre la TA y el IVA del servicio. Las partes las escribe el usuario, y el monto del abono es su suma. La pantalla ofrece «Saldar todo lo pendiente» (069).
- Es obligatorio en los tres sitios donde se cobra: el paso «Pago» del asistente, la ventana de abonos de la venta y el cobro desde la cartera. `POST /sales/:id/payments` exige `allocations: [{ lineId, supplierAmount, agencyAmount }]` (422 sin él). La excepción, solo al cobrar una venta ya creada (no en el alta), es una venta antigua a cuyos servicios ya no les falta nada: lo pendiente es lo no desglosado, no cabe en ningún servicio y el abono va sin repartir (`allocations: []`). Si a algún servicio le falta algo y además queda parte sin desglosar, el pago se registra en dos abonos: uno repartido y otro sin repartir; las dos ventanas de cobro lo piden como un solo monto (`UnallocatedPaymentField`) y `GET /sales/:id/payment-lines` da a cada servicio su costo, su TA + IVA y lo ya abonado a cada parte (069).
- El servidor comprueba el reparto con la venta bloqueada (`services/paymentAllocations.js`): que no pase del monto en céntimos (422; lo que sobra queda sin aplicar, 071), que cada servicio sea de la venta (400) y que lo abonado al proveedor no pase del costo ni lo abonado a la agencia de la TA + IVA, contando los abonos anteriores (400) (069).
- Corregir un servicio no puede dejar su costo por debajo de lo ya abonado al proveedor, ni su TA + IVA por debajo de lo abonado a la agencia (069, sobre 045).
- Lo que se aplicó y luego se revirtió (`pagos_venta.estado = 'revertido'`) conserva su reparto, pero no cuenta en ninguna suma (071). Los abonos anteriores a la spec 069 no tienen reparto: se muestran «Sin repartir» y no cuentan para los topes (069).
- El proveedor de cada parte es el del servicio; no se guarda aparte. Los pagos se leen con la misma forma en `GET /sales/:id` y `GET /sales/:id/payments` (método y referencia del ingreso que los financia, origen y, por parte, el proveedor), y se muestran con `PaymentList`. En «Abonos», «Pagar a» limita el reparto a los servicios de un proveedor (072).
- El pagado y el estado de la venta siguen saliendo de la suma de los abonos. La cartera, «Ingresado en el periodo» y la ganancia del freelancer todavía no leen el reparto: siguen proporcionales (069, 070).

## Saldos, préstamos y devoluciones

- El saldo es de la venta, no del cliente: el sin aplicar de una venta sale de sus ingresos menos lo aplicado, lo prestado y lo trasladado. El saldo de un cliente es la suma de sus ventas. No hay saldo a favor ni retiros (071).
- Las cifras las calculan funciones de la base (`app_saldos_venta`, `app_saldos_cliente`, `app_ta_disponible_venta`, `app_validar_*`), no el backend. `GET /sales/:id/saldos` las expone (071).
- Cuando una venta no tiene plata para pagarle al proveedor, el dinero sale en este orden: su propio sin aplicar, un préstamo de la T.A y, como último recurso, un préstamo desde otra venta (071, 2026-12-15).
- Préstamo de la T.A: la agencia adelanta, con cargo a la T.A neta de la misma venta (sin IVA), lo que esa venta necesita para pagarle al proveedor. No pasa de la T.A disponible (la T.A menos lo prestado de ella sin recuperar) ni de lo que la venta debe, y su reparto solo lleva parte al proveedor (400). No tiene venta de origen (`balance_loans.origen = 'ta'`) (071, 2026-12-15).
- Préstamo desde otra venta: saca dinero del sin aplicar de una venta, de cualquier cliente de la agencia, y lo aplica a otra. Se rechaza mientras la venta destino tenga T.A disponible (400). Ninguna de las dos puede estar anulada (071).
- Un préstamo, de cualquier origen, es una aplicación en la venta destino: se reparte completo (400) y baja su pendiente. En los pagos aparece como «Préstamo de la T.A» o como préstamo de la venta #N (071; 072).
- La venta que recibió un préstamo queda en estado `prestamo` hasta que su cliente lo repone, aunque sus servicios ya estén cubiertos (071).
- Devolver un préstamo: en efectivo, o trasladando el sin aplicar de una venta del mismo cliente que no sea la que prestó (400), por partes y nunca por más de lo pendiente (400). Lo devuelto va al sin aplicar de la venta que prestó; si el préstamo era de la T.A, vuelve a la agencia, no queda como saldo de ninguna venta y libera ese cupo de T.A. Devolver no cuenta como abono de la venta de quien devuelve (071).
- Revertir: una devolución, solo la más reciente del préstamo; un préstamo, solo sin devoluciones vigentes. Las dos exigen motivo y nunca dejan negativo el sin aplicar de una venta (409) (071).
- Cada operación corre en una transacción que bloquea, en orden de id, todas las ventas que cambian (071). También un cobro que repone préstamos (073): bloquea la venta y las que le prestaron juntas y en ese orden, antes de leer nada (`registerPayment`, `bloquearVentas`); si entró un préstamo entre la lectura y el bloqueo, responde 409 y se repite el cobro.
- Un préstamo recibido y sin reponer es deuda del cliente, no del deudor: cuenta al desactivar al cliente y en su ficha, pero no en la deuda de Deudores (075). El listado de ventas lo da por venta en `receivedLoanPending`.

## Formas de cobro y medios de pago de la agencia

- Hay dos catálogos, uno por dirección del dinero ([diseño](../designs/medios-de-pago-de-la-agencia.md)). Las **formas de cobro** (`metodos_pago`, «Formas de cobro» en Configuración) dicen cómo paga el cliente: los abonos (`pagos_venta.metodo_pago_id`) y el método principal de la venta (`ventas.metodo_pago_principal_id`). Los **medios de pago de la agencia** (`tarjetas_agencia`, sección `cards`) dicen de dónde sale el dinero de la agencia: tarjeta de crédito o débito, cuenta bancaria, caja de efectivo u otro (`tipo`, enum `PaymentSourceType`).
- La tabla conserva el nombre de cuando solo guardaba tarjetas. Las tarjetas anteriores recibieron su tipo según el nombre de la forma de pago a la que estaban ligadas; `metodo_pago_id` queda solo en ellas y ya no se escribe.
- El pago al proveedor de cada servicio se guarda en `detalle_venta.tarjeta_proveedor_id` (clave `supplierPaymentMethod`, «Pagado al proveedor con»), que apunta a un medio de la agencia. `detalle_venta.metodo_pago_proveedor_id` es una columna vieja que no se escribe: un informe de pagos a proveedores lee `tarjeta_proveedor_id`.
- Los formularios ofrecen los medios activos más el que ya esté elegido; el servidor acepta también los inactivos, porque corregir una venta (045) tiene que conservar su medio.
- Un medio de pago de la agencia no se borra nunca: `DELETE /config/cards/:id` lo deja inactivo (`deactivateOnDelete` en `SECTION_MAP.cards`), esté usado o no, y `POST /config/cards/:id/reactivate` lo vuelve a activar tocando solo el estado; la pantalla ofrece «Desactivar» y «Reactivar» en vez de la papelera. Así la venta o la liquidación pagada con él conserva de dónde salió el dinero. En los demás catálogos, lo que está en uso no se borra: 409 `IN_USE`. Es la regla de todo catálogo de Configuración que declara `usos` (`config.service.js::deleteItem`), con un límite: en los catálogos compartidos (aerolíneas, equipaje, tipos de documento) solo ve los usos de la agencia de quien borra, por la RLS. En equipaje, los de otras agencias los frena la base (tiquetes, tramos y paquetes con `ON DELETE RESTRICT`), con el mismo 409 `IN_USE`; en aerolíneas y tipos de documento todavía no.

## Anular una venta

- Anular no toca importes ni pagos: los pagos registran dinero que entró, y una comisión ya liquidada no se revierte. No se puede anular dos veces (002 T7).
- Una venta anulada no suma en comisiones pendientes, cartera, IVA del periodo ni cifras del dashboard (002 T7, T22; 013 C2).
- Las ventas no se borran; solo se anulan (039 H10, decisión 7).
- No se anula una venta que prestó o recibió un préstamo con algo pendiente de reponer (409); un abono, aplicado o no, no lo impide (071, regla 5, alcance acordado el 2026-12-13).

## Comisiones y liquidación

- El servidor calcula la comisión neta como bruto × (1 − retención); el neto nunca se toma del cliente. El bruto no puede superar la TA de la venta (039 H7, decisión 4).
- Una corrección que deje la TA por debajo de la comisión bruta se rechaza, aunque la comisión ya esté liquidada (045).
- Una comisión está pendiente si la venta no está liquidada, ni borrada, ni anulada (`VENTA_CON_COMISION_PENDIENTE`). La misma definición sirve para el acumulado y para liquidar (002 T7).
- La comisión se puede liquidar aunque el cliente aún no haya pagado la venta (039 H8, decisión 5).
- Eliminar un comisionista es una baja (`deleted_at`), y da 400 si tiene comisiones pendientes: dado de baja ya no se puede liquidar (`createSettlement` exige `deleted_at: null`), así que esa plata quedaría sin forma de pagarse (075). Por lo mismo, una venta nueva no puede llevar un comisionista dado de baja, ni se le puede asignar uno al editarla (400); la que ya lo tenía se sigue editando, pero sin subirle la comisión (bajarla o quitar al comisionista sí). La baja y la venta se coordinan con el mismo bloqueo de fila que desactivar un cliente (`lockActiveParties`).
- Liquidar lo decide el servidor: sin `salesIds` paga todo lo pendiente; con `salesIds`, solo esas, y todas tienen que estar pendientes. Si el monto que ve la pantalla ya no coincide, 409 con la cifra actual. Dos liquidaciones simultáneas pagan una sola vez (002 T7, B17).
- Cada comisionista tiene su mínimo para retirar, que se define en su ficha; uno sin mínimo propio usa 50.000. Liquidar por debajo del mínimo da 400 (002 T23).
- `GET /commissions/agents` calcula el acumulado y el mínimo de cada comisionista en un CTE que comparten filas, conteo y resumen. Busca por nombre o documento; `?ready=true` deja solo a los que ya llegaron a su mínimo (acumulado mayor que cero y al menos el mínimo), que es la pestaña «Por pagar». `meta.summary` trae el acumulado por pagar, cuántos están listos y cuántos activos, de todos los comisionistas sin búsqueda ni página: la pantalla no los suma en el navegador.
- En la pantalla, `useCommissions` pagina y busca en el servidor, recuerda la última búsqueda y página para recargar tras cada acción, descarta respuestas viejas, vuelve a la última página si la pedida desaparece y expone `agentsError` para no confundir un fallo con una lista vacía. El resumen sale de `meta.summary` y «Por pagar» de `?ready=true`, nunca de sumar o filtrar la página cargada. `SettleModal` exige el medio de la agencia del que sale el pago (`data.config.cards`, enviado como `paymentSourceId`): sin él no deja confirmar, si no hay ninguno activo avisa de crearlo en Configuración y solo lo preselecciona si hay un único medio activo. Tras liquidar, o si el acumulado cambió (409), el panel relee las ventas y pagos del comisionista. La ficha y su edición están en [interfaz](interfaz.md) › «Paneles de detalle y edición».
- La fecha de una liquidación es un día de Colombia: se guarda, se lee y se filtra como tal (002 T7).
- Una liquidación guarda el medio de la agencia del que salió el pago (`liquidaciones_comision.medio_pago_id`, cuerpo `paymentSourceId`, obligatorio: sin él, 422; las liquidaciones anteriores pueden no tenerlo). Uno que no existe o es de otra agencia da 400 `PAYMENT_SOURCE_NOT_FOUND`; la clave anterior `paymentMethod` da 422, porque traía un id de forma de pago que podría coincidir con el de un medio. La respuesta y el listado llevan `paymentSource`: el nombre del medio o, en las liquidaciones anteriores, el de su forma de pago (`metodo_pago_id`).

## Crédito y cobro (cartera)

- Cada venta a crédito de un cliente muestra el asesor que la atendió (oculto con alcance `own`), el número de venta de la agencia, el último abono con fecha y monto, y accesos para llamar, escribir por WhatsApp o enviar un correo al cliente (018).
- Un móvil colombiano de 10 dígitos sin «+» recibe el prefijo 57 para WhatsApp (018).
- «Hoy» en la cartera (días de mora, tramos y estados «urgente» y «pendiente») y en el crédito vencido del panel «Requiere atención» es el día de Bogotá (`(now() AT TIME ZONE 'America/Bogota')::date`), no `CURRENT_DATE`: la base está en UTC y desde las 19:00 de Bogotá un crédito salía vencido un día antes (058).
- La búsqueda de la cartera encuentra por nombre y documento del cliente y, si se escriben solo cifras («14» o «0014»), por el número de venta de la agencia exacto; el id global no entra (058).
- `GET /sales/credit?clientId=<id>` muestra un solo cliente, y también acota los totales. La pantalla lo usa con `/sales?tab=credit&client=<id>&sale=<id>`: ese cliente solo, sin búsqueda ni tramo, con su fila abierta mostrando solo la venta del aviso (`GET /sales/credit/:clientId?saleId=`, que acota la lista pero no el resumen del cliente), «Ver todos sus créditos» y «Ver toda la cartera» (058).
- Los créditos de un cliente desplegado se traen de 50 en 50, con «Ver más créditos»; antes los que pasaban de 50 no se veían (058).
- La campana de avisos lista los créditos con saldo de ventas vigentes que vencen entre hoy y hoy más `empresas.aviso_credito_dias` (3 por defecto, de 0 a 60), y los ya vencidos, con la misma definición de crédito y saldo que la cartera y el alcance de ver `sales`. Uno sin fecha de vencimiento no se avisa. Desaparece al pagarse el saldo o anularse la venta (058, supuestos S1 y S4).

## Dashboard

- Las fechas del dashboard son días de Bogotá (`rangoDeDias`), como el listado de ventas (039 H18).
- «IVA del periodo» suma el `iva_total` de todas las ventas vigentes del rango, pagadas o no, porque el IVA se causa al registrar la venta. Su ventana de detalle lista esas ventas paginadas, y los totales son del rango entero. Con alcance `own`, solo las propias (013).
- «Tiquetes emitidos» cuenta pasajeros por tiquete (1 si no hay pasajeros registrados), incluidos los tiquetes dentro de un paquete. «Pólizas emitidas» cuenta seguros (productos), no asegurados, y se deja así (002 T22; decisión del usuario, 2026-11-20).
- La ventana de «Por cobrar» (`GET /stats/credit-breakdown`) reparte lo pendiente con lo abonado de verdad a cada parte de cada servicio. Los abonos sin repartir se descuentan en proporción a lo que queda, y las tres partes (proveedores, agencia con TA + IVA, sin desglosar) suman siempre el pendiente. Por proveedor da lo que falta y lo ya cobrado en esas ventas (070). También da los clientes que deben (hasta 20, con su mora y créditos) de esas mismas ventas, con el alcance del dashboard: no salen de `/sales/credit`, que se acota con el permiso de ventas. La ventana muestra fijos el total y su reparto, y en pestañas los clientes (enlazan a su crédito si se pueden ver ventas), los proveedores y el reparto.
- Las cifras de dinero de los no admin nunca pasan de `own` (ver [multitenencia y permisos](multitenencia-y-permisos.md)).

## Facturación electrónica

- No está integrada. La spec 037 diseña la facturación por agencia con su software contable (Siigo como primer conector), pero su plan está bloqueado hasta nueva decisión (037).
- Lo único hecho es la fase 0: los proveedores tienen tipo y número de documento (los dos juntos o ninguno), únicos por agencia (037).

## Preguntas abiertas

Ninguna. Las tres que salieron al escribirlo las respondió el usuario el 2026-11-20 y están incorporadas arriba o en el estado de las specs.
