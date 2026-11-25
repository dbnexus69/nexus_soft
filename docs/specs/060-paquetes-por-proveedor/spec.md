# Spec 060 — Paquetes armados desde un documento de proveedor

**Estado: en diseño, sin aprobar — todavía hay que pulirla (2026-11-24).** · **Toca la base compartida:**
sí, cuando se implemente (tabla nueva de documentos + un campo de origen en `paquetes`) · **Relacionadas:**
015 (paquete como servicio principal), 054-057 (secciones de voucher de paquetes/alojamiento/tiquetes,
recién implementadas — esta spec depende de que esas sigan ocultando los pares vacíos)

## Qué y por qué

Hoy, un paquete del catálogo de Configuración (`paquetes`) solo se puede armar llenando a mano cada
sección (hotel, vuelo, tarifas, asistencia médica). El usuario quiere que, cuando un proveedor ya le
manda la cotización hecha en su propio formato (PDF, imagen, Word — cada proveedor con el suyo), no
haya que transcribir esa información de nuevo: el documento se sube una vez, se guarda, y sirve de base
para el paquete.

## Decisiones (de la conversación con el usuario, `/brainstorming`)

1. **Sin lectura automática del documento.** Se descartó que el sistema intente extraer datos del PDF/
   imagen (OCR o similar): no existe esa capacidad hoy en el proyecto, los proveedores de una misma
   agencia mandan formatos distintos entre sí, y construirla sería un proyecto aparte con resultado
   incierto. El documento es solo respaldo/referencia.
2. **Dos orígenes por paquete:** `Propio` (como hoy, todo a mano) o `Por proveedor` (nace de un
   documento). El formulario de Configuración cambia según cuál se elija.
3. **El bloque financiero se llena a mano siempre**, sin importar el origen — costo del proveedor, TA e
   IVA mueven la comisión y la contabilidad en todo el sistema; no hay documento que lo reemplace.
4. **En `Por proveedor`, el resto de las secciones de detalle no se llenan** (hotel, vuelo, itinerario,
   incluido/no incluido, asistencia médica) — esa información vive en el documento adjunto, no
   duplicada en campos. Nombre y destino se siguen pidiendo igual que hoy: hacen falta para buscar el
   paquete en el selector del asistente (`PlanForm.tsx::handleSelectPackage`) y para cualquier reporte
   por destino.
5. **El documento se liga a un proveedor ya existente** del catálogo de Proveedores, y queda guardado
   para reutilizarse: un mismo documento (ej. la hoja de tarifas de un hotel) puede ser la base de
   varios paquetes distintos, sin volver a subirlo cada vez.
6. **Un paquete se liga a un único documento**, nunca a varios — no hay caso de mezclar, por ejemplo, un
   documento del hotel y otro de la aerolínea dentro del mismo paquete.
7. **La subida ocurre dentro del mismo flujo de crear/editar el paquete** (no hay una pantalla aparte de
   "biblioteca de documentos" ni vive dentro de la ficha de Proveedores) — eligiendo el proveedor, se
   puede subir uno nuevo o elegir uno que ya estaba guardado para ese proveedor.
8. **En el voucher, el documento va adjunto aparte, nunca fusionado en el mismo PDF.** Se descartó
   insertar sus páginas dentro del voucher generado: técnicamente es más simple (sirve para cualquier
   formato — PDF, imagen, Word — sin tener que convertir nada) y el resultado es igual de útil para
   quien lo recibe. Las secciones de hotel/vuelo del voucher simplemente no aparecen para esa línea (ya
   hoy esconden los pares vacíos, specs 054-057), y el documento original se agrega como un adjunto más
   al correo/descarga del voucher.

## Lo que falta decidir (pendiente de pulir)

- Modelo exacto de la nueva tabla de documentos (nombre, campos, si el proveedor es obligatorio u
  opcional al subir uno).
- Qué pasa con un paquete ya vendido si se borra el documento que usaba (¿se bloquea el borrado si está
  en uso, o se deja el paquete sin su documento?).
- Cómo se ve en la lista de "Paquetes" la separación entre `Propio` y `Por proveedor` (pestañas, filtro,
  una columna) — no se habló de la interfaz todavía.
- Cómo se entrega el documento adjunto junto al voucher en concreto: ¿el botón "Enviar al Cliente" de
  una venta (`Sales.tsx`) manda los dos archivos en el mismo correo, el botón "Descargar" ofrece elegir
  cuál bajar, o las dos cosas?
- Tipos de archivo y tamaño máximo permitido (lo más simple es reusar el patrón ya existente de
  `VoucherField.tsx`: pdf/jpg/jpeg/png/doc/docx, hasta cierto tamaño).

## Cómo se comprobaría (cuando esté implementada)

- Crear un paquete `Por proveedor`: el formulario no pide hotel/vuelo/tarifas de texto, solo nombre,
  destino, proveedor, documento y el bloque financiero.
- El mismo documento, subido una vez, aparece disponible al crear un segundo paquete distinto para el
  mismo proveedor, sin subirlo de nuevo.
- Una venta con ese paquete: el voucher se genera igual que siempre (sin las secciones vacías), y el
  documento del proveedor llega adjunto aparte al enviarlo o descargarlo.
