# Spec 065 — El documento del proveedor vuelve al catálogo de Paquetes

**Estado: implementada (2026-11-26): migración aplicada en la base local; `check:prisma`, build del frontend, `test:paquetes-proveedor` y `test:aislamiento` correctos. Pendiente: revisión en pantalla.** · **Toca la base compartida:** sí (tabla `documentos_proveedor`, `paquetes.documento_proveedor_id` y tres columnas en `paquete_tarifas`) · **Relacionadas:** 060 (paquetes por proveedor), 061 (vouchers de línea), 063 (que había quitado el documento), 043 (envío de cotización por correo)

## Qué y por qué

Darío implementó en `feat-dario` una versión acotada de los paquetes por proveedor (su spec 060, commit `03d53d3`): el documento que manda el proveedor se guarda en el catálogo de Paquetes y sirve de base para el paquete y la cotización. El usuario pidió traer esos cambios a `feat-bayrol` y que esa versión reemplace lo del catálogo de la spec 063, que había retirado `documentos_proveedor` (2026-11-26).

La spec 060 de `feat-bayrol` y la de `feat-dario` son dos diseños distintos con el mismo número; la de esta rama se conserva como historial y este cambio se registra aquí.

## Qué cambia

1. **Catálogo de Paquetes.** Un paquete «Por proveedor» lleva nombre, destino, un documento del proveedor opcional y el bloque financiero de una venta (costo del proveedor, ganancia e IVA en `paquete_tarifas`), en vez de la tarifa por persona de uno «Propio». El documento es reutilizable entre paquetes, está ligado a un proveedor de la agencia y no se borra mientras un paquete lo use (409). El proveedor del paquete es el de su documento: desaparece el selector de proveedor de la 063 (`supplierId`, `paquete_proveedor` en uno `supplier`).
2. **Lista de Paquetes.** Se filtra por el proveedor del documento (no por origen, como en la 063) y muestra las columnas Origen y Proveedor.
3. **Detalle del paquete.** La ventana de detalle se rediseña con el lenguaje del resto del sistema (sin bloques de colores) y permite abrir el documento.
4. **Cotizaciones.** Un paquete «Por proveedor» no pide nada: el formulario se cambia por una ficha de solo lectura con los datos del catálogo y el documento. Al enviar la cotización por correo, el documento va adjunto aparte. Reemplaza la decisión 17 de la 060 de esta rama («una cotización no conoce el origen»).
5. **Ventas.** Se conserva lo de las specs 060 a 063 de esta rama: el tipo de la línea sale del paquete (`prod_planes.tipo_paquete`), una línea `supplier` no lleva hotel ni transporte y el adjunto del proveedor en la venta es el voucher de la línea (`vouchers_linea`). Al elegir un paquete «Por proveedor» se precargan además su costo, ganancia e IVA y su proveedor, y un botón abre el documento. `prod_planes` no guarda el documento.

## Decisiones de la fusión

- **Qué manda en Ventas.** El diseño de Darío no toca Ventas y deja el formulario completo a mano; en esta rama la venta ya tiene su propio flujo «Por proveedor» confirmado en pantalla (060 a 063). El usuario eligió que la versión de Darío reemplace lo del catálogo; Ventas se queda como estaba, con el botón para ver el documento y la precarga del dinero del catálogo (suposición declarada al fusionar, 2026-11-26).
- **Una sola migración.** Las dos de Darío (`20261126120000_paquetes_por_proveedor` y `20261127120000_ajustes_paquetes_por_proveedor`) se juntan en `20261126130000_documento_de_proveedor_en_paquetes`, con el estado final (documento opcional). Con su nombre, la primera se ordenaba antes de la 063 y en una base nueva chocaba con la tabla que crea la 060 de esta rama.
- **`origin` sigue opcional en el esquema** (como en esta rama), para que editar sin `origin` no lo cambie; se añade `documentId`.
- **Documento vacío.** Un paquete «Por proveedor» sin documento guarda `documento_proveedor_id` nulo; en `feat-dario` `Number('')` daba 0 y `Number(undefined)`, `NaN`.

## Fuera de alcance

- Pasar el documento a la línea de una venta o adjuntarlo al voucher de una venta.
- El tope de tamaño de los adjuntos de una cotización por correo (el de la 062 solo cubre el voucher de la venta).
