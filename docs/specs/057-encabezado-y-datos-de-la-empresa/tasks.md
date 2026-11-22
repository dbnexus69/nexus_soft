# Tareas — Spec 057

- [x] Propuestas A, B y C en `propuestas/encabezado-y-datos.html`, con el estado actual. Elegida la B con el control.
- [x] Migración `20261121120000_voucher_imagen_con_datos`: `empresas.voucher_imagen_con_datos BOOLEAN NOT NULL DEFAULT false`. El disparador `app_empresa_solo_perfil` solo bloquea columnas reservadas, así que la agencia puede editarla sin cambiarlo.
- [x] `schema.prisma`, `perfilEmpresa.service.js` (`voucherImagenConDatos`), `companyProfile.schema.js` (booleano) y `voucher/index.js::empresaYConfig` (`config.imagenConDatos`, también desde el borrador de la vista previa).
- [x] `voucher/template.js`: `companyFooter` en el pie con encabezado y sin la marca; el texto del pie al final del contenido. Versión 16.
- [x] `CompanyProfile.tsx`: el control (solo con imagen de encabezado) y la guía de tamaño. `Formulario`, `aFormulario` y `aCambios` pasan a `ProfileForm`, `toForm` y `toChanges`.
- [x] `test:voucher-plantilla`: datos en el pie con encabezado, texto del pie al final, sin duplicar con la marca, sin cambios sin encabezado, esquema booleano y versión. Los dos primeros fallan sin el cambio. `tsc` y `check:prisma` correctos.
- [x] Migración aplicada en la base local y cliente de Prisma regenerado (2026-11-21, con permiso del usuario). Aplicada en producción el 2026-11-22, por orden del usuario, junto con la de la spec 058 (`pnpm db:migrate:produ`); columna comprobada después.
- [x] Revisión en el navegador: confirmada por el usuario (2026-11-21). `test:voucher` con BD no se corrió.

## Correcciones de la revisión (2026-11-21)

- [x] P2: con un correo y una web largos (válidos para el esquema), la columna de contacto ocupaba casi todo el ancho y el NIT y la dirección quedaban fuera de la página, porque la altura del pie era fija. Ahora las dos columnas son iguales, cada dato de contacto va en su línea con cortes suaves tras «@», «.» y «/», y la altura del pie se estima por líneas y se reserva en el margen (y la imagen de pie baja lo mismo). Reproducido con un PDF de muestra y comprobado después, con y sin imagen de pie. Plantilla del voucher: versión 17.
- [x] P3: `perfilEmpresa.service.js` pasa a `companyProfile.service.js` (y la variable `perfilEmpresa` a `companyProfile` en el controlador y en `companies.service.js`); `aPerfil` a `toProfile`; el parámetro `pagina` del pie a `page`.
- [x] `test:voucher-plantilla`: columnas iguales, un dato por línea, reserva mayor con datos largos e imagen de pie desplazada; fallan sin la corrección.

## Correcciones de la segunda revisión (2026-11-21)

- [x] P2: la altura del pie se estimaba por caracteres e ignoraba los saltos de línea; una dirección de 7 líneas (aceptada por el esquema) reservaba 56 pt y se perdía el final. `linesOf` cuenta cada línea escrita por separado.
- [x] P2: un segmento largo sin «@», «.» ni «/» (una web con una ruta de 170 caracteres) desbordaba y no se veía. `softBreaks` también corta cada 24 caracteres seguidos sin espacio, y se aplica al nombre y a la dirección. Comprobado con un PDF: todo el texto dentro del ancho (x ≤ 576) y de la página.
- [x] `test:voucher-plantilla` cubre los dos casos y falla sin la corrección. Plantilla del voucher: versión 18.

## Correcciones de la tercera revisión (2026-11-21)

- [x] P2: la estimación por caracteres subestimaba las líneas reales (letras anchas, cortes suaves) y el número de página caía por debajo del borde con un correo y una web largos válidos. Reproducido con un PDF (el número de página no estaba). La reserva ya no se estima: `template.js::measuredHeight` maqueta el pie una vez con pdfmake, con el número de página más ancho («999 / 999»), y lee la posición de una marca puesta debajo. Después el número de página aparece dentro de la hoja.
- [x] `test:voucher-plantilla`: el margen reserva al menos el alto medido del pie, con letras anchas, datos largos y dirección en varias líneas; el primero falla con la estimación anterior. Plantilla del voucher: versión 19.
