# Spec 057 — Encabezado propio y datos de la empresa en el voucher

Estado: completada (2026-11-21); confirmada en el navegador por el usuario y migración aplicada en la base local. Migración aplicada en producción el 2026-11-22, por orden del usuario, junto con la de la spec 058. Propuestas en `propuestas/encabezado-y-datos.html`; el usuario eligió la **opción B (datos en el pie) con el control en «Mi empresa»**.

## Problema

Con una imagen de encabezado propia (spec 040), el voucher dejaba de imprimir el logo, el nombre, el NIT, la dirección, el teléfono, el correo y la web: la imagen ocupa el lugar de la banda de color que los lleva. Comprobado con un PDF de prueba. Los «Datos de la empresa» de «Mi empresa» no servían para nada si había encabezado.

## Decisión

- Con imagen de encabezado, los datos van al **pie de cada página**: a la izquierda el nombre y el NIT, y la dirección debajo; a la derecha teléfono, correo y web, y el número de página. El texto «Pie del voucher» pasa al final del contenido, después de los términos. La imagen de pie, si la hay, sigue debajo.
- **Control en «Mi empresa»** (solo visible con imagen de encabezado): «Mostrar mis datos en el pie del voucher» o «Mi imagen ya incluye mis datos». La segunda deja el voucher como antes, para no duplicar los datos que la agencia ya diseñó en su imagen. Se guarda en `empresas.voucher_imagen_con_datos` (`false` por defecto: los datos aparecen) y viaja como `voucherImagenConDatos` en `GET`/`PATCH /company-profile` y en la vista previa.
- Junto a los botones de subir, una guía de tamaño: encabezado de 2550 × 450 px y pie de 2550 × 250 px.
- Sin imagen de encabezado nada cambia: los datos siguen en la banda de color. El PDF de la cotización no usa estas imágenes y no cambia.

Las agencias que ya tienen encabezado verán sus datos en el pie desde ahora; si su imagen ya los muestra, marcan «Mi imagen ya incluye mis datos».

## Criterios

- Con encabezado y sin la marca, el pie lleva nombre, NIT, dirección, contacto y número de página, y el texto del pie cierra el voucher.
- Con la marca, el voucher queda como antes. Sin encabezado, como antes.
- La plantilla del voucher sube a la versión 19; el alto del pie se mide maquetándolo, no se estima. Con datos largos, con saltos de línea o con segmentos largos el pie crece y nada queda fuera de la página.
- `test:voucher-plantilla` lo cubre; `test:voucher` (con BD) cubre el perfil.
