# Tareas — Spec 055

- [x] Propuestas A, B y C en `propuestas/alojamiento.html`, con la sección actual para comparar. Elegida la A.
- [x] `sections.js`: `stayRow` y `blockHeader` salen del bloque del paquete para compartirlos; `lodgingBlock`, `guestsCard` y `HOTEL_TYPE_LABELS`. La entrada `hotelData` de `SECCIONES` ya no tiene pares (siempre usa su bloque) y `sectionBlock` lo admite. `bloquesDeHijos` pinta los servicios de un paquete con `sectionBlock`.
- [x] Versiones de plantilla: voucher 13, cotización 9.
- [x] `test:voucher-plantilla`: tipo con su nombre, noches, huéspedes y reserva, reserva vacía, huéspedes al lado o debajo según cuántos, lista y observaciones largas que pasan de página, alojamiento dentro de un paquete y versiones. Los casos que dependen del bloque fallan con el código anterior.
- [x] PDF de muestra (dos huéspedes, diez huéspedes con observaciones y un hotel dentro de un paquete) revisado como imagen.
- [x] Revisión en el navegador: confirmada por el usuario (2026-11-21).
