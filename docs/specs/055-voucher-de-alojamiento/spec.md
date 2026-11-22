# Spec 055 — Sección de alojamiento del voucher

Estado: completada (2026-11-21); confirmada en el navegador por el usuario. Propuestas en `propuestas/alojamiento.html`; el usuario eligió la **opción A, ficha de estadía**, con el mismo lenguaje que el paquete ([spec 054](../054-voucher-de-paquetes/spec.md)).

## Problema

La sección «Alojamiento» era una rejilla de siete pares con el mismo peso: la entrada y la salida en filas distintas, sin noches, y el tipo de hotel con su valor interno («hotel_turistico»).

## Decisión

Cada alojamiento se pinta con un bloque propio, en el voucher, en el PDF de la cotización y dentro de un paquete (`bloquesDeHijos`):

1. Encabezado con el hotel, el destino y el tipo con su nombre («Hotel Turístico»), y etiquetas con las noches y los huéspedes.
2. Ficha «Estadía»: entrada y salida (día, día de la semana y hora) con las noches en medio, y el número de reserva.
3. Ficha «Huéspedes», un nombre por fila. Hasta 6 va al lado de la estadía; con más, debajo y a todo el ancho, y puede pasar de página (repite su cabecera).
4. Observaciones debajo.

Las noches se calculan de las fechas. Un dato vacío no se pinta (sin reserva, en una cotización, no queda la etiqueta). Solo el encabezado y las fichas de tamaño acotado van juntos: un bloque que no se parte y no cabe en una página desaparece del PDF.

## Criterios

- Voucher, cotización y alojamiento dentro de un paquete usan el bloque; los PDF guardados se regeneran (voucher `TEMPLATE_VERSION` 13, cotización 9).
- El tipo sale con su nombre.
- Muchos huéspedes y observaciones largas no hacen desaparecer el alojamiento.
- `test:voucher-plantilla` lo cubre.
