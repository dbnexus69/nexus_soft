# Spec 054 — Sección de paquetes del voucher

Estado: implementada (2026-11-21); revisión visual en el navegador pendiente. Propuestas en `propuestas/voucher-paquetes.html`; el usuario eligió la **opción A, fichas por servicio**.

## Problema

La sección «Paquetes» del voucher era una rejilla de 14 pares etiqueta/valor con el mismo peso: el plan, el hotel, los cuatro momentos del vuelo y los códigos se leían igual, y el código de reserva del hotel quedaba mezclado con los del vuelo.

## Decisión

El paquete por empresa se pinta con un bloque propio, en el voucher de la venta y en el PDF de la cotización (comparten `services/voucher/sections.js`):

1. Encabezado con el plan, el hotel y la aerolínea, y etiquetas con las noches y los pasajeros (adultos y niños), sobre una línea del color principal de la agencia.
2. Ficha «Hotel»: entrada y salida (día, día de la semana y hora) con las noches en medio, y el código de reserva del hotel.
3. Ficha «Vuelo» («Transporte» en terrestre): ida y regreso en una fila cada uno, con salida, duración calculada y llegada; debajo, vuelo, confirmación y tiquete («Placa», «Reserva» y «Puesto» en terrestre).
4. Pasajeros y observaciones debajo, en la rejilla de siempre.

Las noches y la duración se calculan de las fechas (días y horas de Bogotá); no son campos nuevos. Un dato vacío no se pinta: un código que falta no deja su etiqueta, y si falta una ficha entera, la otra ocupa el ancho. El paquete por proveedor conserva su tarjeta de pares. Nunca se muestra el proveedor.

## Criterios

- El voucher y la cotización muestran el paquete por empresa con las dos fichas; los PDF guardados se regeneran (voucher `TEMPLATE_VERSION` 12, cotización 8).
- Cada código está en la ficha de su servicio; los vacíos no aparecen.
- Terrestre usa sus etiquetas. El paquete por proveedor no cambia.
- `test:voucher-plantilla` lo cubre.
