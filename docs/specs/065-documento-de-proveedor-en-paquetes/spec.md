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

## Revisión del 2026-11-26

Auditoría del código traído y de la fusión. Se corrigió:

1. **Convertir una cotización en venta.** La línea cotizada no guarda el tipo del paquete, así que el asistente abría el formulario «Propio», pedía hotel y vuelo, y el servidor los descartaba al guardar la línea `supplier`. Ahora `quotes.service.js::convertToSale` pone en cada paquete el tipo de su paquete de catálogo y, en uno por proveedor, el proveedor del paquete, nunca el que traiga la línea (al cotizar el proveedor está oculto: el de la línea solo puede venir de un paquete propio elegido antes en ella). Ya pasaba en esta rama antes de la fusión (decisión 17 de la 060).
2. **La ficha de la cotización** enseña los importes de la línea, que son los que suman el total y salen en el PDF, no los del catálogo de ese momento.
3. **Cambiar de paquete al cotizar** a uno por proveedor vacía el hotel y el vuelo del anterior y pone el proveedor del nuevo.
4. **Importes del catálogo validados** (`rates`): solo números o cadenas numéricas decimales, no negativos; vacío es «no puesto». Un texto daba 500 y ahora da 422; sin `z.coerce`, que convertía `true`, `false` y los arreglos en números.
5. **El proveedor del documento va por id** (`supplierId`) al listar y al subir, con Zod: una agencia puede tener dos proveedores con el mismo nombre. Uno de otra agencia da 422. En el selector, el valor de cada opción lleva prefijo (`sup:`), para que escribir un número no elija al proveedor con ese id.

Queda para otra revisión: el tipo de contenido de las subidas lo declara el navegador (afecta también a vouchers y check-in), no hay pantalla para borrar un documento, los endpoints de documentos devuelven la ruta interna del archivo y el correo de una cotización no tiene tope de tamaño para sus adjuntos.

## Formulario del catálogo (2026-11-27)

Una crítica con la skill `impeccable` (en un solo contexto, sobre el código y una captura del usuario, sin navegador) encontró en el formulario «Nuevo paquete» por proveedor:

- dos barras de desplazamiento, la de la ventana y una propia del formulario (`max-h-[70vh]`), que dejaban fuera de la vista el selector de origen;
- el precio que resulta sin mostrar;
- el bloque de finanzas a media anchura, con la otra mitad vacía;
- cajas con tinte y rótulos en mayúsculas.

Con el usuario se decidió:

1. **Componente propio.** La versión por proveedor es `frontend/src/components/config/SupplierPackageForm.tsx`. Es un solo panel con tres secciones (Paquete, Proveedor y Precio) y sigue las reglas de la spec 064. `ConfigForms` la devuelve antes del formulario «Propio», que no cambia salvo por la barra de desplazamiento.
2. **Precio de venta a la vista.** Debajo de costo, ganancia y la casilla del IVA, un resumen muestra costo, ganancia, IVA (o «No lleva») y precio de venta. Suma como el servidor (`saleTotals.js::precioProducto`: costo + ganancia + IVA, con `calcularIva`). Es solo una vista previa: lo que se guarda lo recalcula el servidor.
3. **Costo o ganancia en 0 son casos reales:** no se avisa ni se bloquea.
4. **Una sola barra de desplazamiento,** la del cuerpo del `Modal`, también para el paquete «Propio».
5. **Documento.** El aviso «sin documentos» y el botón de subir son un solo recuadro, que dice qué se acepta («PDF, imagen o Word · máx. 5 MB»: lo mismo que `accept` y `middleware/upload.js`). Su texto cambia a «Subir otro documento» si el proveedor ya tiene alguno.
6. **El botón de crear dice qué crea:** «Crear paquete», «Crear aerolínea»… en todos los catálogos de Configuración (`Config.tsx`, con el `singular` de `catalogs.tsx`).

El formulario «Propio» (transporte, alojamiento, servicios, asistencia y tarifas) se rediseñará en otra spec o en la fase 5 de la 064 (hecho en la spec 066).

## Detalle del paquete (2026-11-27)

Una segunda crítica con `impeccable`, en las mismas condiciones, revisó la ventana de detalle de un paquete por proveedor (`Config.tsx`). Encontró:

- «IVA: Incluido», que es falso: el IVA va sobre la ganancia y se suma aparte (spec 005);
- que faltaba el precio de venta;
- un nombre de archivo largo como único acceso al documento, que además se cambiaba por «Abriendo...» al pulsarlo;
- un error al abrir el documento que salía en la página, detrás de la ventana;
- un encabezado sin el origen del paquete;
- un «Editar» teal con texto blanco hecho a mano, que en modo oscuro no llega a 4,5:1.

Se cambió:

1. **El precio con el mismo desglose del formulario:** costo, ganancia, «IVA (19 % de la ganancia)» con su importe o «No lleva», y precio de venta. Formulario y detalle usan el mismo componente, `PackagePriceSummary.tsx`, así que no pueden contar cosas distintas.
2. **Dos secciones con `SectionHeading`:**
   - Paquete: destino, proveedor y documento.
   - Precio.
3. **El documento es una fila más de la lista.** Es un botón con el nombre recortado (completo en `title`) y el ícono de enlace externo, y avisa a los lectores de pantalla que se abre en una pestaña nueva. Mientras abre conserva el nombre. Si falla, el error aparece debajo, dentro del detalle.
4. **Encabezado con el origen y el destino** («Por proveedor · Cancún»). Para eso, `Modal` tiene ahora un `subtitle` opcional.
5. **Botones del pie con `Button`:** «Cerrar» (contorno) y «Editar paquete» (principal), también en el detalle de un paquete «Propio».
6. **Tildes en el detalle «Propio»:** Duración, Aerolínea, Régimen, Asistencia médica y días.

## El proveedor se guarda aunque no haya documento (2026-11-27)

Hasta aquí el proveedor de un paquete por proveedor salía solo de su documento. El formulario deja elegir el proveedor y subir el documento después, así que sin documento el proveedor elegido se perdía: en el detalle salía «—» y el filtro por proveedor no lo encontraba. El usuario decidió guardarlo siempre. Así se deshace en parte el punto 1 de «Qué cambia», que había quitado `paquete_proveedor` en uno `supplier`.

1. **Dónde se guarda.** En `paquete_proveedor`, la misma tabla del proveedor de uno propio, así que no hace falta migración. El formulario lo manda por id (`supplierId`, validado con Zod). Uno de otra agencia da 422 en `supplierId`.
2. **Con documento manda el del documento.** El servidor toma el proveedor del documento e ignora `supplierId`, para que los dos no puedan diferir.
3. **Lectura.** El detalle (`GET /config/packages/:id`) trae `supplierId` y `supplierName` en uno por proveedor. Toma el guardado y, si no hay, el del documento, para los paquetes creados antes de este cambio. La lista y su columna Proveedor leen igual.
4. **Filtro por proveedor.** Busca en `paquete_proveedor` o en el proveedor del documento, solo entre los paquetes por proveedor. Para eso los filtros del catálogo aceptan un `where` propio, que va en `AND` para no pisar el `OR` de la búsqueda.
5. **El resto ya leía bien.** La venta y `convertToSale` ya tomaban `paquete_proveedor` cuando faltaba el documento.

`test:paquetes-proveedor` lo cubre: un paquete sin documento con proveedor, el filtro que lo encuentra, el 422 con un proveedor de otra agencia y que con documento manda el del documento. Pasa contra la base local (2026-11-27).

## Fuera de alcance

- Pasar el documento a la línea de una venta o adjuntarlo al voucher de una venta.
- El tope de tamaño de los adjuntos de una cotización por correo (el de la 062 solo cubre el voucher de la venta).
