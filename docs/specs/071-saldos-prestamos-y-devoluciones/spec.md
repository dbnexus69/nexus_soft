# Spec 071 — Saldos, préstamos entre clientes y devoluciones

**Estado: implementada (rama `feat-luna`, llegó a `feat-bayrol` con el merge); el préstamo desde la T.A (2026-12-15) está implementado y verificado contra la base local, pendiente de revisión en pantalla.** · **Reemplaza el diseño anterior «saldo a favor del cliente»** (aprobado el 2026-12-11 y ya superado: el saldo ya no pertenece al cliente ni existe saldo a favor). · **Toca la base compartida:** sí (tablas nuevas y cambios en `pagos_venta`) · **Rama:** `feat-luna` · **Relacionadas:** 069 (reparto por servicio, cuya regla de cuadre cambia aquí), 070 (por cobrar), 045 (corrección de servicios).

## Qué y por qué

Hoy el sistema no distingue tres cosas: el dinero que **entró** a la agencia, el dinero que se **aplicó** a una venta y el que **sigue libre**. Por eso un abono de $800.000 a una venta de $1.100.000 que se aplica en $500.000 deja la venta con $800.000 «pagados» (o obliga a inventar un segundo abono).

Cuando una venta no tiene plata para pagarle al proveedor, la agencia adelanta ese dinero de la T.A (Tarifa Administrativa, su margen) de la misma venta. Solo si la T.A no alcanza, se usa temporalmente el dinero de un cliente para cubrir la venta de otro. Hoy nada de eso existe, y sin ello el asesor tiene que mover plata por fuera del sistema.

Esta spec separa los conceptos, permite prestar dinero entre ventas de clientes distintos, devolverlo, y revertir o anular cualquier operación sin perder el historial.

## Conceptos

- **Ingreso (dinero recibido):** dinero que entró a la agencia de un cliente, y que queda retenido en una venta hasta que se aplica o se presta.
- **Aplicado:** la parte de un ingreso que paga servicios de una venta, con su reparto entre proveedor y agencia (spec 069). Es lo único que cuenta como pagado de la venta.
- **Sin aplicar:** dinero recibido en una venta que todavía no se aplicó ni se prestó. Pertenece a la venta.
- **Préstamo de la T.A:** dinero que la agencia adelanta para pagarle al proveedor de una venta, con cargo a la T.A de esa misma venta. No sale de ninguna otra venta ni de ningún cliente.
- **T.A disponible para prestar de una venta:** su T.A neta (`ta_total`, sin IVA) menos lo prestado de la T.A a esa venta y pendiente de recuperar.
- **Prestado pendiente de recuperar:** dinero sin aplicar de una venta que se prestó a otra venta y que aún no ha vuelto.
- **Saldo disponible de un cliente:** suma del sin aplicar de todas sus ventas.
- **Pendiente de recuperar de un cliente:** suma del prestado pendiente de todas sus ventas.

## Reglas de dinero

1. **Recibir no es aplicar.** Un ingreso no paga nada por sí mismo. Solo el aplicado reduce el pendiente de la venta.
2. **El saldo pertenece a la venta.** Cada peso de sin aplicar puede rastrearse hasta la venta que lo tiene, y de ahí al cliente que lo pagó.
3. **Tope por venta.** Para cada venta: aplicado + sin aplicar + prestado pendiente de recuperar ≤ total de la venta. Se valida en cada ingreso nuevo, aplicación, préstamo y traslado. Una devolución pasa dinero de «prestado pendiente» a «sin aplicar» de la misma venta y no cambia esa suma.
4. **Sin saldo a favor ni retiros.** Un cliente no puede retirar su saldo en efectivo. El dinero solo sale de una venta aplicándolo a servicios o prestándolo a otra venta.
5. **No se cancela una venta con movimientos.** Una venta con ingresos, aplicaciones o préstamos vigentes no se puede anular.
6. **El saldo no se acredita a otro cliente.** Que la venta de B reciba dinero prestado no le da saldo a B. Su venta solo recibe el aplicado.

## Operaciones

**Ingresar dinero (abono).** El asesor registra un ingreso de un cliente para una de sus ventas, con monto, método y referencia. Del ingreso puede aplicar ahora una parte a servicios de esa venta, con reparto por servicio (069). Lo que no aplique queda como sin aplicar de la venta. Antes de guardar, la pantalla muestra cuánto quedará sin aplicar.

**Aplicar saldo sin aplicar.** El asesor aplica dinero sin aplicar de una venta a servicios de esa misma venta, con reparto por servicio. No puede superar el pendiente de la venta ni el sin aplicar disponible.

**Orden para cubrir a un proveedor.** Cuando una venta tiene que pagarle a un proveedor, el dinero sale, en este orden: (1) del sin aplicar de la misma venta; (2) si no hay plata, de un préstamo de la T.A de esa venta; (3) como último recurso, de un préstamo desde otra venta. El sistema bloquea el paso 3 mientras la venta destino tenga T.A disponible para prestar.

**Prestar de la T.A (préstamo principal).** El asesor indica el monto y el reparto por servicio de la venta, solo en la parte al proveedor. El monto no puede superar la T.A disponible para prestar de la venta ni su pendiente. Igual que un préstamo entre ventas, entra como aplicado de la venta y no es un ingreso nuevo. Queda registrado quién lo hizo, cuándo y que salió de la T.A. Se devuelve a mano, como cualquier préstamo (ver «Devolver un préstamo»): el dinero devuelto vuelve a la agencia y no queda como sin aplicar de ninguna venta. Se revierte con las mismas reglas que un préstamo entre ventas.

**Prestar saldo entre clientes (último recurso).** Solo se permite si la venta destino no tiene T.A disponible para prestar. El asesor elige la venta de origen (la que tiene sin aplicar, de cualquier cliente de la empresa) y la venta destino (una venta ya creada). Indica el monto, que no puede superar el sin aplicar de la venta de origen, y el reparto por servicio de la venta destino. El préstamo no es un ingreso nuevo: el dinero sale del sin aplicar de origen y entra como aplicado de la venta destino. Queda registrado quién lo hizo, cuándo, de qué venta salió y a qué venta fue.

**Devolver un préstamo.** El asesor elige el préstamo pendiente que se devuelve. El sistema muestra solo préstamos vigentes con saldo pendiente, con su origen (otra venta o la T.A), monto original, devuelto y pendiente. En un préstamo de la T.A, donde abajo dice «venta de origen» se entiende la agencia: lo devuelto repone la T.A disponible de la venta y no queda como sin aplicar. Puede devolver una parte o todo el pendiente, pero no más. La devolución tiene dos fuentes:

- **Efectivo:** el cliente paga en efectivo o transferencia. Queda registrado como ingreso del cliente que devuelve, con historial «devolución de préstamo». Va al sin aplicar de la venta de origen como recuperación. No cuenta como abono de la venta del cliente que devuelve ni como ingreso nuevo de la venta de origen.
- **Saldo del propio cliente:** el cliente que devuelve tiene sin aplicar en una de sus ventas, y se usa ese dinero. Es un movimiento interno: baja el sin aplicar de su venta y sube el sin aplicar de la venta de origen. Se valida que haya saldo suficiente.

Después de una devolución, la venta de quien devolvió sigue con su pendiente intacto: si debía $500.000 a su venta, sigue debiéndolos aunque haya devuelto $500.000 al préstamo.

**Revertir una devolución.** Permitido solo sobre la devolución más reciente del préstamo. Devuelve el monto al prestado pendiente y lo quita del sin aplicar de la venta de origen. Exige motivo, y la pantalla muestra una advertencia antes de confirmar.

**Revertir un préstamo.** Permitido solo si el préstamo no tiene devoluciones vigentes (primero se revierten, de la más reciente a la más antigua). En una sola operación atómica: el préstamo queda revertido, se quita el reparto por servicio de la venta destino (el pendiente de esa venta vuelve a subir) y el monto regresa al sin aplicar de la venta de origen. Exige motivo, y la pantalla muestra una advertencia antes de confirmar. La advertencia dice que la venta destino volverá a tener ese pendiente.

**Anular un ingreso sin utilizar.** Cualquier asesor puede anular un ingreso que no tenga aplicaciones ni devoluciones vinculadas, siempre que la venta siga con sin aplicar ≥ 0 sin él. Exige motivo. Queda en el historial como anulado, con quién y cuándo.

**Regla general de corrección.** Nada se borra. Toda corrección es una reversión o una anulación y queda en el historial. Un ingreso o préstamo que ya se usó no se anula directamente: primero se revierten las operaciones que lo usaron, en orden inverso, y después se anula.

## Permisos y registro

- Cualquier asesor de la empresa puede ver y operar con cualquier cliente y venta de su empresa. No hay permisos por cliente.
- El backend valida que la venta, el cliente y el asesor pertenezcan a la misma empresa.
- Cada operación registra el asesor que la hizo y la fecha. Las reversiones y anulaciones exigen motivo.
- Esta regla reemplaza la de alcance `own`/`all` para estas operaciones. Borrar un abono deja de existir como operación: lo sustituyen la anulación y la reversión.

## Precisión y concurrencia

- Todos los montos tienen dos decimales. Las sumas se hacen con redondeo a centavos, en la base y en el backend.
- Cada operación bloquea las ventas que toca, en orden de id para evitar bloqueos cruzados. Dos asesores no pueden usar el mismo dinero al mismo tiempo.
- Cada operación es atómica: si una parte falla, no queda nada a medias.
- Un reintento por doble clic o error de conexión no registra el movimiento dos veces.

## Fuera de alcance

- Retiros de saldo en efectivo o transferencia.
- Expiración de saldos.
- Cancelar una venta con movimientos.
- Pagos a proveedores: el sistema sigue sin registrar cuándo se le pagó a un proveedor. Se trabaja en una spec aparte. Por eso una reversión no se bloquea por ese motivo, y la responsabilidad de revisarlo con el proveedor queda en el asesor.
- Una pantalla propia de saldos de clientes. Por ahora se ve desde la ficha de la venta y del cliente.
- Dashboard y «por cobrar»: no cambian en esta spec, salvo que dependan de sumas de pagos que ahora deben contar solo lo aplicado.

## Decisiones tomadas

- 2026-12-12: el saldo pertenece a la venta, no al cliente.
- 2026-12-12: lo recibido para una venta nunca supera su total, y no hay saldo a favor ni retiros.
- 2026-12-12: el tope por venta incluye lo prestado pendiente de recuperar.
- 2026-12-12: la devolución en efectivo se registra como ingreso de quien devuelve y va al sin aplicar de la venta de origen; no cuenta como abono de la venta de quien devuelve.
- 2026-12-12: la devolución puede hacerse con el saldo sin aplicar de quien devuelve.
- 2026-12-12: cualquier asesor puede anular un ingreso sin utilizar y revertir préstamos y devoluciones, con motivo.
- 2026-12-12: un préstamo solo se puede prestar a ventas ya creadas, y se reparte por servicio en la venta destino.
- 2026-12-12: no hay permisos por cliente; solo la validación de empresa.
- 2026-12-12: no se crea registro de pagos a proveedores en esta spec.
- 2026-12-12: la spec 071 anterior se reemplaza por esta; no se crea una spec nueva.
- 2026-12-15: el préstamo principal es de la T.A de la agencia, con cargo a la T.A de la misma venta, cuando la venta no tiene plata para pagarle al proveedor.
- 2026-12-15: el préstamo entre ventas de clientes queda como último recurso y el sistema lo bloquea mientras la venta destino tenga T.A disponible para prestar.
- 2026-12-15: el préstamo de la T.A se devuelve a mano, como los demás (efectivo o saldo del cliente).

## Suposiciones del 2026-12-15, confirmadas por el usuario el mismo día

- La T.A que se presta es la neta (`ta_total`), sin el IVA, porque el IVA no es dinero de la agencia (spec 005).
- El préstamo de la T.A solo cubre la parte al proveedor del reparto (069), no la parte a la agencia.
- Lo devuelto de un préstamo de la T.A libera cupo: la T.A disponible para prestar cuenta solo lo pendiente de recuperar, no el monto original.
