# Spec 060 — Paquetes armados desde un documento de proveedor

**Estado: completada (2026-11-25): migración aplicada en local, `test:paquetes-proveedor`, `test:aislamiento`, `check:prisma` y build correctos, confirmada en el navegador por el usuario.** · **Toca la base compartida:** sí (tabla nueva `documentos_proveedor`, columnas nuevas en `paquetes`, `prod_planes` y `vouchers_venta`) · **Relacionadas:** 015 (paquete como servicio principal), 031 (adjuntos en Storage), 045 (corregir servicios de una venta), 054-057 (secciones del voucher)

> **Reemplazada en parte por la spec 063 (2026-11-25):** se retiró el documento del proveedor del catálogo (`documentos_proveedor`, su selector, la marca de enviable y su casilla en el correo). El paquete «Por proveedor» queda con nombre, destino y proveedor; el voucher con la tarifa se adjunta en la línea de la venta. Siguen vigentes el origen del paquete, el tipo de la línea y el bloqueo de origen.

## Qué y por qué

Hoy, un paquete del catálogo de Configuración (`paquetes`) solo se puede armar llenando a mano cada sección (hotel, vuelo, tarifas, asistencia médica). Cuando un proveedor ya manda la cotización hecha en su propio formato (PDF, imagen, Word, cada proveedor con el suyo), el usuario no quiere transcribirla: el documento se sube una vez, se guarda ligado al proveedor y sirve de base para uno o varios paquetes.

## Lo que ya existe y esta spec unifica

La venta ya tiene un paquete «Por proveedor» a medias: `prod_planes.tipo_paquete` (`own`/`supplier`), `packageType` en el tipo del frontend, una validación propia en el asistente (`validateStep.ts`: sin hotel ni vuelo, con proveedor, costo, ganancia y medio de pago) y una salida propia en el voucher (`voucher/sections.js`: en vez del bloque del paquete por empresa, la rejilla con «Tipo de paquete: Por proveedor»). Pero ninguna pantalla lo activa: el asistente siempre manda `own`. Esta spec no crea un segundo concepto: el origen del paquete del catálogo y el tipo de la línea de venta son el mismo, con los mismos valores `own`/`supplier`.

## Decisiones

1. **Sin lectura automática del documento.** No hay OCR ni extracción: los proveedores mandan formatos distintos y construirlo sería un proyecto aparte con resultado incierto. El documento es respaldo y referencia.
2. **Dos orígenes por paquete del catálogo:** `Propio` (`own`, como hoy, todo a mano) o `Por proveedor` (`supplier`, nace de un documento). El formulario de Configuración cambia según el origen.
3. **Un único concepto en catálogo y venta.** Elegir en la venta un paquete del catálogo `Por proveedor` pone la línea en `supplier`; el formulario del paquete en la venta tiene además el selector Propio / Por proveedor para marcarlo a mano sin catálogo. Una línea `supplier` no pide hotel ni vuelo.
4. **El bloque financiero queda solo en la venta, como hoy.** Costo del proveedor y ganancia (TA) se escriben en cada línea de venta como totales de la línea; el IVA lo sigue derivando el servidor (specs 005, 041). El catálogo no guarda dinero nuevo.
5. **En `Por proveedor`, el catálogo no llena hotel, vuelo, itinerario, incluido/no incluido, tarifas ni asistencia médica**: esa información vive en el documento. Nombre y destino se siguen pidiendo: los usan el selector del asistente (`PlanForm.tsx::handleSelectPackage`) y los reportes por destino.
6. **El documento pertenece a un proveedor ya existente** del catálogo de Proveedores (obligatorio) y queda guardado para reutilizarse en varios paquetes sin volver a subirlo. El paquete `Por proveedor` toma su proveedor del documento: no se puede elegir un documento de otro proveedor. **El documento del paquete es opcional** (cambio del usuario tras probarlo, 2026-11-25, migración `20261125140000_documento_de_paquete_opcional`): un paquete por proveedor puede guardarse sin documento y, entonces, con el proveedor elegido o sin ninguno. Un paquete propio sigue sin poder llevar documento.
7. **Un paquete se liga a un único documento**, nunca a varios.
8. **La subida ocurre dentro del flujo de crear o editar el paquete**: eligiendo el proveedor, se sube uno nuevo o se elige uno ya guardado de ese proveedor. No hay pantalla aparte de documentos.
9. **Un documento no se edita ni se reemplaza**: para cambiarlo se sube uno nuevo. No se puede borrar mientras lo use un paquete vigente o una venta (mismo criterio que `usos` en los catálogos); el borrado es lógico.
10. **La línea de venta guarda qué documento usó.** Al vender un paquete `Por proveedor`, el servidor copia en la línea la referencia al documento del paquete en ese momento. Si después el paquete cambia de documento, las ventas pasadas conservan el suyo.
11. **El voucher de la reserva es opcional en una línea `supplier`.** Hoy el asistente exige adjuntarlo; el documento del catálogo es la referencia y el voucher concreto de la reserva se puede adjuntar o no.
12. **Enviar el documento al cliente es opcional, en cada envío.** En el diálogo del voucher de una venta, «Enviar al Cliente» y «Descargar» tienen una casilla «Incluir documentos del proveedor», desmarcada por defecto. El documento va como archivo aparte, nunca fusionado en el PDF del voucher. Solo PDF, JPG y PNG se pueden enviar; un Word queda como documento interno, visible en el detalle de la venta. Motivo de la casilla: un tarifario de proveedor puede traer tarifas netas, y el voucher deliberadamente no muestra el proveedor al cliente. **Ajuste del usuario tras probarlo (2026-11-25):** el documento puede ser una cotización con las tarifas netas de la agencia o una muestra de lo que incluye el paquete, así que quien lo sube marca si se puede enviar al cliente (`documentos_proveedor.enviable_al_cliente`, por defecto no; se cambia después con `PATCH /config/supplier-documents/:id`). La casilla del diálogo solo ofrece los marcados, se rotula «documento del proveedor (catálogo)» y convive con la de los vouchers de la reserva (spec 062).
13. **El origen de un paquete ya vendido no cambia.** Un paquete sin ventas puede pasar de `Propio` a `Por proveedor` o al revés; al hacerlo se descartan las secciones del origen anterior.
14. **Archivos:** PDF, JPG, PNG, DOC y DOCX de hasta 5 MB, en el bucket privado `adjuntos` (spec 031). Es el límite real del middleware de subida del servidor; el «Máx. 10MB» que muestra `VoucherField` no coincide con él y no se toca aquí.
15. **Permisos sin acciones nuevas:** subir y borrar documentos exige `config.edit`, como los paquetes; listarlos y descargarlos, `config.view` (todos los roles lo tienen para leer los catálogos, y un documento en uso no se borra, así que la venta siempre lo encuentra ahí); listar los de una venta, enviarlos o descargarlos con el voucher, el alcance de ver esa venta (`sales.view`).
16. **Lista de Paquetes:** una columna «Origen» y un filtro Propio / Por proveedor.
17. **Fuera de alcance:** cotizaciones (spec 007, de Darío): una cotización no conoce el origen del paquete ni adjunta su documento. Tampoco se envían al cliente los vouchers de reserva de cada línea (`detalle_venta.voucher_url`), que siguen siendo internos como hoy.

## Cómo se comprobaría

- Crear un paquete `Por proveedor` en Configuración: pide nombre y destino, con proveedor y documento opcionales, y nada de hotel, vuelo, tarifas ni asistencia médica.
- El mismo documento, subido una vez, aparece al crear un segundo paquete del mismo proveedor, y no aparece para otro proveedor.
- Borrar un documento en uso se rechaza indicando dónde se usa; uno sin uso se borra.
- En una venta, elegir ese paquete pone la línea en «Por proveedor», precarga el proveedor y no pide hotel, vuelo ni voucher de la reserva; costo y ganancia se escriben a mano.
- Cambiar el documento del paquete después de venderlo no cambia el documento de esa venta.
- Enviar el voucher sin marcar la casilla manda solo el PDF del voucher; marcándola, manda además los documentos PDF/imagen de las líneas. Descargar con la casilla ofrece los enlaces de esos documentos.
- Un asesor con alcance `own` no puede abrir el documento de una venta ajena, y ninguna agencia ve los documentos de otra.
