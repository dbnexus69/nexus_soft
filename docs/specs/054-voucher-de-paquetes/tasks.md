# Tareas — Spec 054

- [x] Propuestas A, B y C en `propuestas/voucher-paquetes.html`, con la sección actual para comparar. Elegida la A.
- [x] `sections.js`: `packageBlock` (encabezado, fichas de hotel y vuelo), `nightsBetween`, `durationLabel` y `sectionBlock`, que pinta el bloque propio de una sección o, si no lo tiene, sus pares en una tarjeta. La entrada `planData` de `SECCIONES` lleva el bloque como cuarto elemento; sus pares quedan para el paquete por proveedor.
- [x] Voucher y cotización pintan cada servicio con `sectionBlock`; versiones de plantilla 12 y 8.
- [x] `test:voucher-plantilla`: noches, duración, fichas y códigos, código vacío sin etiqueta, terrestre, paquete por proveedor y versiones.
- [x] PDF de muestra del voucher (aéreo, terrestre sin códigos y por proveedor) y de la cotización, revisados como imagen.
- [x] Revisión en el navegador con una venta real: confirmada por el usuario (2026-11-21).

## Correcciones de la revisión (2026-11-21)

- [x] P2: un paquete largo (60 pasajeros y 1999 caracteres de observaciones, que el esquema acepta) desaparecía entero del PDF, porque todo el bloque era `unbreakable` y no cabía en una página. Ahora solo el encabezado y las fichas van juntos; pasajeros y observaciones pueden pasar de página. Reproducido con un PDF de muestra (el texto no estaba) y comprobado después (aparecen el último pasajero y el final de las observaciones).
- [x] P2: sin horas, la duración se calculaba desde la medianoche supuesta («24 h» entre el 24 y el 25). Solo se calcula si los dos extremos tienen hora.
- [x] P3: `terrestre` pasa a `isLandTransport`.
- [x] `test:voucher-plantilla` cubre los dos fallos y falla sin las correcciones.
