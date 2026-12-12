# Spec 071 — Saldo a favor del cliente

**Estado: diseño aprobado por el usuario (2026-12-11), sin implementar.** · **Toca la base compartida:** sí (tabla nueva `client_credit_movements`, aditiva) · **Rama:** `feat-luna` · **Relacionadas:** 069 (reparto de abonos, cuya regla principal se relaja aquí), 070 (por cobrar con reparto), 045 (corregir servicios)

## Qué y por qué

Hoy, al repartir un abono entre los servicios de una venta (spec 069), la regla exige que la suma de lo repartido sea **igual** al monto del abono — no se puede dejar nada sin aplicar. Eso no encaja con dos situaciones reales de la agencia:

1. **El cliente transfiere más de lo que esa venta necesita en este momento.** Ejemplo: transfiere $1.000.000 y la venta solo tiene $800.000 de costo proveedor + T.A. Hoy ese abono de más simplemente no se puede registrar completo.
2. **El cliente transfiere lo que debe, pero el asesor no quiere comprometer todo de una.** Ejemplo: una venta para dentro de 5 meses, T.A. $100.000 y costo proveedor $1.000.000; el cliente transfiere $800.000, pero el proveedor da plazo, así que el asesor solo reparte $500.000 al proveedor y nada a la T.A. — quedan $300.000 sin aplicar a propósito.

En los dos casos, lo que no se reparte **no debe perderse ni quedar fuera del sistema**: pasa a ser saldo disponible del cliente, que la agencia puede usar más adelante — en esa misma venta (para terminar de pagarle al proveedor) o en la venta de **cualquier otro cliente**, con trazabilidad de a dónde fue cada peso.

## Decisiones (usuario, 2026-12-11)

1. **El dato "cuánto transfirió el cliente" ya existe** (`pagos_venta.monto`): no se guarda ningún campo nuevo para esto. El excedente que pasa a saldo se calcula, nunca se guarda como un número aparte: `monto del abono − suma de lo repartido`. Mismo principio que ya usa el resto del sistema (lo pagado de una venta sale de sumar sus pagos, nunca de un acumulado aparte que se pueda desincronizar).
2. **Se genera automáticamente, siempre.** En cuanto un abono queda con algo sin repartir (por la razón que sea: de más, o a propósito), ese sobrante se registra como saldo a favor del cliente dueño de esa venta. Sin paso de confirmación aparte ni pregunta al asesor.
3. **El saldo se puede aplicar a la venta de cualquier cliente**, no solo al que lo generó. Cualquier asesor lo puede hacer al momento de cobrar — sin aprobación de un administrador — buscando de qué cliente sale el saldo. Queda registrado quién lo hizo, cuándo, de dónde salió y a dónde fue.
4. **No hay devolución en efectivo en esta versión.** El saldo solo se consume aplicándolo a una venta (nueva o existente). Devolverlo por fuera del sistema queda fuera de alcance; se puede agregar después si hace falta.
5. **Regla de la spec 069 que se relaja:** "la suma de las partes es igual al monto del abono" pasa a "la suma de las partes es menor o igual al monto del abono". Aplica en los dos sitios donde se cobra: al crear la venta y al abonar una ya existente (hoy el reparto parcial — `allowUnallocated` — solo existía para ventas antiguas sin desglose y solo al cobrar, nunca al crear; T10 de la 069). Con esta spec, cualquier venta puede quedar con un abono parcialmente repartido, en los dos sitios.
6. **Pantalla:** al repartir un abono, se muestra en vivo cuánto queda sin aplicar (p. ej. «Sin aplicar: $300.000 → pasará al saldo a favor del cliente») antes de guardar, para que el asesor lo vea venir — no es una sorpresa después de guardar.

## Modelo de datos

Una sola tabla nueva, `client_credit_movements` (nombre en inglés, como `sale_drafts`/`sale_payment_allocations`):

| Columna | Qué guarda |
|---|---|
| `id` | autoincremental |
| `client_id` | de quién es el saldo (FK a `clientes`) |
| `amount` | positivo = se genera saldo; negativo = se consume |
| `origin_payment_id` | FK a `pagos_venta`, nulo salvo en movimientos positivos: el abono que generó el excedente |
| `destination_payment_id` | FK a `pagos_venta`, nulo salvo en movimientos negativos: el abono (en la venta que sea) que consumió el saldo |
| `created_by_id` | quién lo hizo |
| `created_at` | cuándo |
| `empresa_id` | como toda tabla de negocio, con RLS y clave ajena compuesta donde corresponda |

**El saldo disponible de un cliente es `SUM(amount)` de sus movimientos — nunca un contador aparte.** Igual que `pagos_venta`/`monto_pagado_credito` hoy.

**Consumir saldo crea un `pagos_venta` normal** en la venta destino (de cualquier cliente), con su reparto de siempre (spec 069) — solo que ese abono no trae plata nueva, sino que su origen es un movimiento negativo de `client_credit_movements`. Así toda la maquinaria que ya existe (reparto, estado de la venta, cartera, voucher, corrección) sigue funcionando exactamente igual, sin tener que enseñarle a nada más qué es un "pago con saldo".

## Reglas

- La suma de las partes de un reparto es **menor o igual** al monto del abono (antes: igual). La diferencia, si la hay, genera un movimiento positivo de `client_credit_movements` por ese cliente, apuntando a ese abono como origen.
- Aplicar saldo a una venta: el monto no puede superar el saldo disponible del cliente elegido (`SUM(amount)` en ese momento, con la venta bloqueada igual que cualquier cobro). Crea un `pagos_venta` (con su reparto de siempre, obligatorio) y un movimiento negativo de `client_credit_movements` que apunta a ese `pagos_venta` como destino.
- Borrar un abono que generó saldo (`origin_payment_id`) está bloqueado si ese saldo ya se usó — mismo criterio que ya existe para no borrar lo que está en uso en otras partes del catálogo.
- Borrar un abono que consumió saldo (`destination_payment_id`) revierte el movimiento: el saldo vuelve a estar disponible para el cliente original.
- Alcance (`own`/`all`): un asesor con alcance `own` solo puede aplicar o generar saldo dentro de lo que ya puede ver — mismas reglas de visibilidad que ya existen para clientes y ventas, no es un permiso nuevo.

## Fuera de alcance

- Devolver saldo en efectivo/transferencia al cliente (ver decisión 4).
- Que el saldo expire.
- Un panel o pantalla propia de "saldos de clientes": por ahora se ve desde la ficha del cliente y desde el momento de cobrar (ver `plan.md`).
- Tocar `stats.service.js`/dashboard: el saldo no entra en "por cobrar" ni en ninguna cifra existente por ahora.
