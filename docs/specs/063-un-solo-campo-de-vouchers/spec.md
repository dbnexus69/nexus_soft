# Spec 063 — Un solo campo de vouchers

**Estado: completada (2026-11-25): migración aplicada en local; `test:paquetes-proveedor`, `test:aislamiento`, `test:correccion-venta`, `test:voucher-plantilla`, `test:sale-wizard`, `test:config-sections`, `check:prisma` y `tsc` correctos; confirmada en el navegador por el usuario.** · **Toca la base compartida:** sí (borra `documentos_proveedor` y sus columnas) · **Relacionadas:** 060 (paquetes por proveedor, cuyo documento de catálogo se retira), 061 (vouchers por línea, que pasan a ser el único adjunto), 062 (envío al cliente, que pierde su segunda casilla)

## Qué y por qué

Hoy una venta puede llevar dos adjuntos del proveedor con nombres parecidos. El **documento del proveedor** se sube en el catálogo, en el paquete «Por proveedor» (spec 060). Tiene una marca de «enviable», pasa a la línea al venderse y tiene su propia casilla en el correo. Los **vouchers de la reserva** se suben en cada servicio de la venta, hasta 5 por línea (spec 061), y también tienen su casilla (spec 062). Al usarlo, el usuario no distingue cuál es cuál: «hay demasiado desorden».

En la práctica, lo que el proveedor entrega es **el voucher con la tarifa** de esa reserva. No es algo del catálogo. Por eso queda un solo concepto: los vouchers de la línea de venta.

## Decisiones (con el usuario, 2026-11-25)

1. **Se quita el documento del catálogo.** El paquete «Por proveedor» queda con nombre, destino y proveedor (opcional), sin archivo. Desaparecen la tabla `documentos_proveedor`, el selector de documentos, la marca de enviable, la tarjeta del documento en el detalle del paquete, el chip en el formulario de la venta y la casilla aparte del correo. Se conservan el origen del paquete (`paquetes.origen`) y el tipo de la línea (`prod_planes.tipo_paquete`): siguen decidiendo qué formulario se usa. Las migraciones de la spec 060 no llegaron a producción, así que no hay datos reales que conservar.
2. **Un solo campo de vouchers** (hasta 5 archivos de 5 MB; PDF, imagen o Word) en los formularios de **Paquete** (propio y por proveedor), **Tours** y **Cruceros** del asistente. Los tres usan el mismo componente. Los vouchers se suben al crear la venta, como ya pasa con Tours y Cruceros (spec 061). En cualquier servicio se pueden subir, ver, bajar y borrar después desde el detalle de la venta.
3. **Envío al cliente:** en «Opciones de Voucher» queda **una sola casilla**, «Adjuntar los vouchers de la reserva», desmarcada por defecto, para el correo y para la descarga. El interruptor «Enviar Vouchers al Cliente» del campo sigue enviándolos al crear la venta (spec 062, decisión 6), ahora también desde Paquete. Un Word nunca se adjunta; el tope de 39 MB en Base64 no cambia.
4. **Nombre único en pantalla:** «Vouchers», sin el apellido «de la reserva» ni «del proveedor», porque ya no hay otro adjunto con el que confundirlo. El nombre de la casilla del correo sí dice qué adjunta.

## Lo que no cambia

- Los formularios que ya tienen un campo de un solo voucher (Check-in, Convenciones, Migración, Pasaporte, SIM, Mascotas, Visa, Alquiler de auto, Finca, Restaurante) siguen igual. Lo que suben se trata como cualquier voucher de la línea.
- Hotel, Tiquete y Asistencia médica siguen sin campo en el asistente; sus vouchers se suben desde el detalle.
- Al cotizar no hay vouchers (spec 007).
- `vouchers_linea`, sus rutas, el tope de 5 por línea y la descarga con URL firmada (spec 061) no cambian.

## Fuera de alcance

- Pasar a varios archivos los formularios de un solo voucher.
- La migración que retira `detalle_venta.voucher_url` (spec 061, T9), pendiente del despliegue.
- El interruptor sigue viéndose al corregir un servicio, donde no envía nada (spec 062).

## Cómo se comprobaría

- En Configuración › Paquetes, un paquete «Por proveedor» se crea y se edita sin campo de documento. Su detalle muestra el proveedor, sin tarjeta de documento.
- En el asistente, un Paquete (propio o por proveedor) con dos vouchers: al terminar, la venta queda con los dos en su línea. Con el interruptor encendido, el correo sale con esos dos.
- «Opciones de Voucher» muestra una sola casilla, solo si alguna línea tiene un voucher PDF o imagen.
- La base local, tras la migración, no tiene `documentos_proveedor` ni sus columnas. `test:aislamiento` cuadra con los nuevos totales.
