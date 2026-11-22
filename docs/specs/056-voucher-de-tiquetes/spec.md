# Spec 056 — Itinerario de vuelo del voucher

Estado: completada (2026-11-21); confirmada en el navegador por el usuario. Propuestas en `propuestas/itinerario.html`; el usuario eligió la **opción A, fichas como el paquete**, con la escala en gris neutro (el aviso amarillo de la propuesta parecía una alerta).

## Problema

El itinerario eran pares y dos tablas: la reserva se repetía en cada pasajero y la aerolínea en cada tramo, la conexión no se veía y los asientos se apilaban con la ruta en una sola celda.

## Decisión

Cada tiquete se pinta con un bloque propio (`ticketBlock`), en el voucher, en la cotización y dentro de un paquete:

1. Encabezado con la ruta por ciudades («BOGOTÁ – SANTA MARTA», la de la ida), aerolínea, reserva y equipaje, y etiquetas: solo ida o ida y regreso, escalas (o directo) y pasajeros.
2. Ficha «Vuelos»: por cada sentido, una fila con su nombre y fecha; una fila por tramo con vuelo, código y ciudad de cada aeropuerto, horas y duración; entre dos tramos seguidos, «Escala en Medellín · 2 h entre vuelos». La llegada repite la fecha solo si es otro día; la aerolínea de un tramo solo aparece si no es la del tiquete.
3. Ficha «Pasajeros»: documento, tiquete y un asiento por tramo (una columna por tramo hasta cuatro; con más, una columna con todos). La columna de reserva solo aparece si algún pasajero tiene una distinta a la del tiquete. Una columna sin ningún dato no se pinta.

Un ida y vuelta guardado se parte en ida y regreso por el mayor hueco (`utils/flightDirections.js`, el mismo criterio del calendario); el formulario de una cotización ya los trae partidos.

**Duración entre husos.** La base no guarda el huso de cada aeropuerto y las horas son las locales. La duración de un tramo solo se calcula si sus dos aeropuertos están en Colombia (un solo huso); la espera de una escala, siempre (sus dos horas son del mismo aeropuerto). Sin horas no se calcula nada. `voucher/index.js::airportInfo` (antes `ciudades`) devuelve ciudad y país de cada código.

Solo el encabezado va junto; los vuelos (una tabla con la cabecera repetida) y los pasajeros pueden pasar de página. `bloqueTiquete` pasa a `ticketBlock`; `ruta` y `hora12` dejan de usarse y se quitan.

## Criterios

- Voucher, cotización y tiquete dentro de un paquete usan el bloque; los PDF guardados se regeneran (voucher `TEMPLATE_VERSION` 15, cotización 11).
- Escala con su espera; duración solo dentro de Colombia y con horas.
- Asientos por tramo en columnas; reserva del pasajero solo si difiere.
- `test:voucher-plantilla` lo cubre.
