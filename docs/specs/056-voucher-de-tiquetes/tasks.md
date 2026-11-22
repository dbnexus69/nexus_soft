# Tareas — Spec 056

- [x] Propuestas A, B y C en `propuestas/itinerario.html`, con la sección actual para comparar. Elegida la A, con la escala en gris.
- [x] `sections.js`: `ticketLegs` (tramos en orden, clave de asiento y sentido; venta guardada o formulario), `ticketBlock` y `passengersCard`. `bloqueTiquete` pasa a `ticketBlock` con sus referencias (voucher, cotización, `bloquesDeHijos`); se quitan `ruta` y `hora12`, sin uso.
- [x] `voucher/index.js`: `ciudades` pasa a `airportInfo` y devuelve ciudad y país; la duración de un tramo solo se calcula entre aeropuertos de Colombia.
- [x] Versiones de plantilla: voucher 14, cotización 10.
- [x] `test:voucher-plantilla`: encabezado, duración y escala, asientos por tramo, columna de reserva, ida y regreso guardado y de cotización, internacional sin duración, sin horas, más de cuatro tramos y tiquete largo que pasa de página. El caso internacional y el largo fallan sin su protección. `check:prisma` correcto.
- [x] PDF de muestra (el de la captura, un ida y regreso con otra aerolínea y otra reserva, y uno de cotización a Cancún) revisado como imagen.
- [x] Revisión en el navegador: confirmada por el usuario (2026-11-21).

## Correcciones de la revisión (2026-11-21)

- [x] P2: hasta ocho tramos iban en un bloque que no se parte; con imágenes altas de encabezado y pie no cabía y el itinerario desaparecía. La ficha de vuelos es ahora una sola tabla con la cabecera repetida, que pasa de página entre filas; solo el encabezado va junto.
- [x] P2: una conexión al día siguiente no mostraba su fecha. La salida de un tramo muestra la fecha si no es el día del sentido.
- [x] P2: la cotización no mostraba aerolínea ni equipaje: el formulario los trae en `airline`/`baggagePlan`. Se admiten las dos formas; un id numérico (venta guardada) no se imprime.
- [x] P2: los aeropuertos de un tiquete dentro de un paquete no se consultaban y sus vuelos nacionales salían sin duración. `sections.js::ticketsOf` junta los tiquetes sueltos y los de `planData[].includedProducts.ticket`.
- [x] Versiones de plantilla: voucher 15, cotización 11. `test:voucher-plantilla` cubre los cuatro casos y falla con el bloque anterior.
