# Spec 073 — Cobro con reposición automática de un préstamo recibido

**Estado: completada (2026-12-15), revisada en pantalla el 2026-12-16 y en producción (2026-12-27).** · **Toca la base compartida:** no (reutiliza `registerPayment` y `registrarDevolucion`, sin tablas ni columnas nuevas) · **Rama:** `feat-bayrol` · **Relacionadas:** 071 (saldos, préstamos y devoluciones), 072 (pagos detallados por proveedor)

## Qué y por qué

Cuando una venta recibió un préstamo (de la T.A de la agencia o, como último recurso, de otra venta, spec 071) y todavía no lo repuso, cobrarle al cliente hoy exige dos acciones sueltas, sin ningún vínculo entre sí:

1. Registrar el abono normal en «Abonos», que solo cubre lo que la venta debe por sus **propios servicios** (`pendiente`). Ese número ya sale más bajo que lo que el cliente de verdad tiene que pagar, porque lo que entró como préstamo ya cuenta como aplicado.
2. Abrir, aparte, «Devolver» sobre el préstamo pendiente (`RepaymentDialog`), con su propio campo de monto, método y referencia — sin ninguna relación con el abono que se acaba de registrar al lado.

Si el cliente transfiere un solo monto que cubre las dos cosas (por ejemplo, $200.000 de lo que falta más $50.000 para reponer el préstamo, $250.000 en total), el asesor tiene que partirlo mentalmente y escribirlo dos veces en dos pantallas distintas. Nada se lo recuerda ni lo obliga: es fácil hacer solo la primera parte y dejar el préstamo pendiente para siempre sin darse cuenta — el mismo tipo de dato que se pierde en silencio que ya se encontró en el asistente de venta (abono sin confirmar con «Agregar»).

## Decisión (usuario, 2026-12-15)

Un solo cobro que reparte solo: el asesor escribe el monto total transferido en el mismo campo de siempre (`amount` de `registerPayment`, o «saldar todo»). El sistema:

1. Primero cubre `pendiente` (lo que la venta debe por sus propios servicios), con su reparto proveedor/agencia de siempre — igual que hoy.
2. Si sobra parte del monto transferido y la venta tiene algún préstamo recibido vigente con algo pendiente (`recibidoPrestamoPendiente > 0`), ese resto se aplica automáticamente como devolución de ese préstamo (en efectivo, con el mismo método y referencia del abono) — sin que el asesor tenga que abrir «Devolver» ni volver a escribir el monto.
3. **No se puede transferir más de lo que la venta debe en total.** El tope de este cobro, cuando hay un préstamo recibido pendiente, es `pendiente + recibidoPrestamoPendiente` (no solo `pendiente`, como hoy) — cualquier exceso por encima de eso se rechaza: ya no hay a dónde aplicarlo dentro de esta venta.

### Suposiciones declaradas (se desprenden de la decisión, no se repreguntaron)

- **«Saldar todo»** pasa a significar `pendiente + recibidoPrestamoPendiente` cuando hay un préstamo recibido pendiente, no solo `pendiente` como hoy: si no, el botón de un clic dejaría el préstamo sin tocar.
- **Varios préstamos recibidos a la vez** (por ejemplo, uno de la T.A. y, más tarde, otro de otra venta): el resto se reparte entre ellos en el mismo orden en que ya los lista `GET /sales/:id/loans-received` (el más antiguo primero), hasta agotar el resto o terminar de reponerlos todos.
- Esto es una regla de **este cobro puntual**, no un cambio general: un abono normal, sin préstamo pendiente de por medio, sigue pudiendo transferirse de más a propósito (eso es lo que genera el «sin aplicar» que la spec 071 permite prestar después) — el tope nuevo solo entra en juego cuando la venta tiene algo que reponer.
- `aplicarIngresoSinUsar` (botón «Aplicar el saldo sin aplicar» de `SalePaymentsModal.tsx`) no reparte dinero nuevo —usa el ya recibido de un ingreso existente— y no está pensado para cubrir lo recién llegado: esta regla no lo toca.
- El asistente de venta nueva (`NewSaleWizard`) no puede verse afectado: un préstamo recibido solo existe una vez que la venta ya fue creada, así que una venta nueva nunca tiene `recibidoPrestamoPendiente > 0` al momento de su primer abono.

## Contrato

- `registerPayment` (`POST /sales/:id/payments`), cuando la venta tiene `recibidoPrestamoPendiente > 0` (de `saldosVenta`):
  - El tope de `amount` (y el monto que calcula `isTotal`) pasa de `pendiente` a `pendiente + recibidoPrestamoPendiente`. Por encima de eso, 400: «No puede transferir más de lo que la venta debe en total, incluido el préstamo pendiente».
  - Tras repartir lo normal hasta cubrir `pendiente`, si queda un resto, se aplica como una o varias devoluciones (`registrarDevolucion({ fuente: 'efectivo', ... })`) contra los préstamos recibidos vigentes de la venta, del más antiguo al más nuevo, hasta agotar el resto o sus pendientes.
  - La respuesta de `registerPayment` suma cuánto (y sobre qué préstamo(s)) se usó para reponer, además de lo aplicado a la venta — para que la pantalla lo muestre en el aviso de éxito.
- Sin préstamo recibido pendiente (el caso de hoy para casi todas las ventas), el comportamiento de `registerPayment` no cambia en nada.

## Decisiones previas (no se repiten aquí)

- Qué es un préstamo, cómo se presta y cómo se devuelve a mano: spec 071.
- Préstamo de la T.A. de la agencia, como primer recurso antes que prestar de otra venta: spec 071 (ajuste del 2026-12-15).
- Cómo se ve el origen del dinero de cada pago: spec 072.
