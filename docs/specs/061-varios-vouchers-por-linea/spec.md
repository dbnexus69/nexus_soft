# Spec 061 — Varios vouchers del proveedor por línea, con descarga

**Estado: completada (2026-11-25): migración aplicada en local, `test:aislamiento-api`, `test:vuelos-api` y `check:prisma` correctos, confirmada en el navegador por el usuario; queda la migración que retira `voucher_url` (T9).** · **Toca la base compartida:** sí (tabla nueva `vouchers_linea`, con los vouchers existentes copiados) · **Relacionadas:** 031 (adjuntos en Storage), 022 (alcance de los ficheros), 060 (documentos de proveedor), 062 (enviar vouchers al cliente)

## Qué y por qué

Revisando cómo se guardan los vouchers del proveedor (bucket privado `adjuntos`, spec 031) aparecieron dos fallos:

- **No se podían abrir desde la aplicación.** Solo se servían por `GET /uploads/:fichero`, que vive fuera de `/api`: no está en los rewrites de Vercel ni en el proxy de Vite, y ninguna pantalla la enlazaba. Se guardaban y nadie podía verlos.
- **Se perdían archivos.** Tours y Cruceros dejan elegir varios vouchers en el asistente, pero se subía solo el primero: la línea guardaba uno (`detalle_venta.voucher_url`).

## Decisiones (con el usuario, 2026-11-25)

1. **Hasta 5 vouchers por línea de venta**, de hasta 5 MB cada uno (PDF, JPG, PNG, DOC o DOCX). Cada voucher es una fila de `vouchers_linea`; los que ya existían se copian en la migración sin mover el archivo.
2. **Se adjuntan al crear la venta y desde su detalle.** En el asistente, solo Tours y Cruceros (los que ya tenían el campo), con la misma regla de 5; se suben todos. Desde el detalle de la venta, en cualquier servicio: agregar, bajar y quitar.
3. **Son internos:** no se envían al cliente con el voucher de la venta. El interruptor «Enviar Vouchers al Cliente» de Tours y Cruceros, que hoy no hace nada en el servidor, queda como está y se resuelve en la spec 062. **Cambiado por la spec 062 (2026-11-25):** el diálogo del voucher tiene una casilla propia para enviarlos o bajarlos con él (PDF e imágenes).
4. **Se bajan con URL firmada de 5 minutos** bajo `/api/v1`, con el alcance de ver la venta. Agregar y quitar sigue la regla que ya tenía la subida: crear ventas, y que la venta sea propia o editar ventas en «todas».
5. **`GET /uploads/:fichero` se retira.** Los documentos de check-in, que también pasaban por ahí y tampoco se mostraban en ninguna pantalla, quedan sin descarga hasta que se les dé la suya.
6. **En pantalla se llaman «Vouchers de la reserva»** (decisión del usuario tras probarlo): en una línea «Por proveedor» se ven junto al «Documento del proveedor (catálogo)» de la spec 060, que es otra cosa —del catálogo, compartido entre paquetes y ventas—, y con el mismo nombre se confundían.
7. **`detalle_venta.voucher_url` queda obsoleta pero no se borra** en esta migración: si el código anterior sigue desplegado unos minutos, todavía la escribe. Se borra en una migración posterior.

## Fuera de alcance

- Los servicios incluidos dentro de un paquete se pintan dentro del bloque del paquete, no como fila propia: sus vouchers no se muestran en el detalle (se ven y se agregan si el servicio se abre como fila suelta).
- Descargar los documentos de check-in.

## Cómo se comprobaría

- En Tours o Cruceros, elegir 3 vouchers al crear la venta: los 3 aparecen en el detalle. Un sexto archivo en el asistente se rechaza con aviso.
- En el detalle, en cualquier servicio: bajar un voucher, agregar hasta 5 (el botón se desactiva en 5), quitar uno.
- Un asesor con alcance «propias» no ve ni baja los vouchers de una venta ajena; ninguna agencia ve los de otra.
- Las ventas con un voucher de antes de esta spec lo muestran en su detalle.
