# Cotizaciones y voucher

Documento vivo: describe cómo funcionan hoy las cotizaciones, el voucher de una venta, el perfil de la agencia («Mi empresa») y el correo saliente. Cada regla cita la spec de donde sale; la historia y el detalle están en esa spec. Cómo se crea una venta va en [ventas](ventas.md); los importes y el IVA, en [dinero e IVA](dinero-e-iva.md). Separación definida en la [spec 049](../specs/049-documentos-vivos/spec.md).

Fuentes: specs [007](../specs/007-cotizaciones/spec.md) (de Darío), [011](../specs/011-perfil-y-voucher-de-la-empresa/spec.md), [015](../specs/015-servicios-dentro-del-paquete/spec.md), [021](../specs/021-imagenes-en-cotizaciones/spec.md) (de Darío), [023](../specs/023-cerrar-imagenes-en-cotizaciones/spec.md), [039](../specs/039-revision-de-logica-y-permisos/spec.md), [040](../specs/040-imagenes-de-encabezado-y-pie-del-voucher/spec.md), [041](../specs/041-iva-opcional-por-servicio/spec.md), [043](../specs/043-correo-transaccional/spec.md) [044](../specs/044-correcciones-auditoria-042-043/spec.md) [051](../specs/051-filtros-de-cotizaciones/spec.md) [054](../specs/054-voucher-de-paquetes/spec.md) [055](../specs/055-voucher-de-alojamiento/spec.md) [056](../specs/056-voucher-de-tiquetes/spec.md) y [057](../specs/057-encabezado-y-datos-de-la-empresa/spec.md).

## Cotizaciones

- Una cotización usa los mismos formularios por categoría que una venta, con el prop `cotizando`. Al cotizar se ocultan los campos que dependen de una venta que aún no existe: números de tiquete, reserva y vuelo, asiento, identidad de pasajeros y huéspedes, proveedor y método de pago al proveedor. Lo que describe el servicio (tipo de hotel, fechas, cantidades, costo, ganancia) se queda (007, decisión 13 y T12).
- Al cotizar, un paquete «Por proveedor» del catálogo no pide nada: el formulario se cambia por una ficha de solo lectura con nombre, destino, costo, ganancia, IVA y su documento, y un selector para cambiar de paquete (065).
- Nada es obligatorio en una cotización, ni el costo del proveedor. Lo que sí se manda se valida igual que en una venta: un aeropuerto inexistente da 422 (007 C6, C10).
- La pantalla no tiene selector de cliente. El cliente es opcional (`cotizaciones.cliente_id` admite nulo) e informativo hasta convertirla en venta (007). El buscador del listado busca por cliente, por nombre de la cotización y por su número visible (`12` o `#12`, nunca el `id` global), y el listado se filtra por un rango de días de vencimiento, futuros incluidos; como `fecha_vencimiento` guarda la medianoche UTC del día escrito, el rango compara días UTC (051).
- Cada cotización tiene un nombre libre (007 T13), y su número es propio de la agencia, desde 1, como el de las ventas (007 C4).
- La descripción de cada línea se genera sola a partir del servicio, por ejemplo «BOG → CTG (ida y vuelta)» (007).
- El total se calcula con la misma fórmula que una venta: costo + ganancia + IVA, con el IVA opcional por servicio (007 C1, 041).
- Estados: borrador, enviada, aceptada y rechazada. Solo se edita en borrador o enviada; una aceptada o rechazada no se edita, ni se envía, ni se borra (400; un borrador sí, 075). El vencimiento no lo marca un proceso programado: se deriva al leer, comparando `fecha_vencimiento` con hoy, y una cerrada no vence (007 C2).
- Duplicar crea una cotización independiente en borrador, con el mismo detalle por línea, y copia también sus imágenes (007 C3, 023).
- Solo una cotización aceptada se convierte en venta. El asistente abre con el detalle de cada servicio y pide el cliente en su primer paso; la venta se enlaza con `quoteId` dentro del mismo `POST /sales` (007 C7, 039 H19).
- Permisos: módulo `quotes`, con ver, editar y borrar con alcance `all`/`own`/`none` (007 C8, 020; ver [multitenencia y permisos](multitenencia-y-permisos.md)).

### En el frontend

- `pages/Quotes.tsx` usa los mismos `Step2Products`, `ProductFormsModal`, `useSaleCalculations` y `WizardFormData` (`wizardData.ts`) que el asistente de venta, con un borrador sin selector de cliente. Cada `forms/*.tsx` recibe `cotizando?: boolean` (`false` por defecto; `NewSaleWizard.tsx` nunca lo pasa) y envuelve cada campo que oculta con `{!cotizando && (...)}` justo donde ya vivía. Un intento anterior con mini formularios propios para cotizar se revirtió: el producto quería recortar campos, no otro diseño (007).
- `FinancialSection` (`forms/VoucherField.tsx`, compartido por 11 de las 15 categorías) oculta proveedor y «Pagado al proveedor con» al cotizar; `TicketForm`, `HotelForm`, `InsuranceForm` y `PlanForm` tienen su bloque financiero propio y los envuelven igual. «Costo proveedor» y «Ganancia» se ven en los dos casos (007).
- El interruptor «Este servicio lleva IVA» vive en ese mismo bloque. Una categoría nueva necesita su checkbox (`incluyeIva`, con `!== false` para tratar `undefined` como encendido), su `incluyeIva?: boolean` en `types/index.tsx` (las 15 interfaces lo repiten) y `incluyeIva: true` en su ítem inicial de `wizardData.ts`. `useSaleCalculations.ts` suma el IVA por línea (041).
- `forms/PlanForm.tsx` mantiene «Hotel del plan» y «Vuelo/Transporte terrestre del plan» en secciones separadas. Es la única excepción al patrón: con `cotizando && catalogPackage?.origin === 'supplier'` (el paquete pedido con `GET /config/packages/:id` cada vez que cambia `plan.packageId`) hace un `return` propio con la ficha de solo lectura. En una venta sigue el formulario completo, con un botón para ver el documento (`verDocumentoDelPaquete`) (065).
- La vista de solo lectura de una cotización cerrada (`readOnlyView` de `Quotes.tsx`) reutiliza `sales/detail/ServiceRow` y `serviceShapes.tsx`, el mismo detalle plegable de una venta: `lineasPorCategoria` agrupa las líneas y mete `iva`/`subtotal` en el `detalle` de cada una (007).
- `useQuotes` guarda los parámetros de la última petición y recarga con ellos tras cada acción (crear y duplicar vuelven a la página 1), y descarta respuestas viejas. Ver o editar parte de `useQuotes.openQuote` (`GET /quotes/:id`), nunca de la fila: la fila trae las fotos como rutas crudas y solo el detalle las firma (051, 023).
- `ImagesField` (`forms/VoucherField.tsx`) es el único campo que se muestra solo al cotizar (`{cotizando && (...)}`). Necesita `quoteId` y `lineId`: sin línea guardada muestra «Guardá la cotización primero». `Quotes.tsx::openEdit` pone `lineId` en cada producto y `handleSave` lo quita antes del POST, porque cada guardado cambia los ids de las líneas; `ProductFormsModal.tsx` hace de relevo. Subir y borrar llaman a la API en el acto (021).
- El documento de un paquete «Por proveedor» se muestra grande si es una imagen (`document.mimeType?.startsWith('image/')`: pide la URL firmada con `getSupplierDocumentUrl` y pinta un `<img>` a todo el ancho que abre el documento completo); si es PDF o Word, solo un botón. El mismo patrón vive en `forms/PlanForm.tsx`, `pages/Config.tsx` y `sales/detail/PackageDocument.tsx` (vista de solo lectura de una cotización, por `renderItemExtra` de `ServiceRow`) (065).
- En el catálogo de Paquetes, ver y editar parten del ítem completo (`GET /config/packages/:id`), nunca de la fila de la lista, que no trae vuelo, alojamiento, documento ni IVA: el servidor recrea las relaciones al guardar, así que editar desde la fila las borraba. Mientras llega se pinta un esqueleto y «Editar» queda deshabilitado; cada petición lleva un turno (`packageRequest`) y la tardía se descarta. Los fallos van en `packageNotice`, no en `sectionError`. Otro catálogo con `conDetalle` que necesite algo fuera de sus columnas debe seguir el mismo patrón (2026-11-28).

### Imágenes de una cotización

- Cada servicio de una cotización admite hasta 5 imágenes, subidas una a una. Se ven en la pantalla y en el PDF. Solo existen al cotizar: el formulario de venta no las muestra, y al convertir en venta no pasan (021).
- Solo una línea ya guardada admite imágenes: una cotización nueva tiene que guardarse primero (021).
- Se guardan en el bucket privado `cotizacion-imagenes` (3 MB por archivo) bajo la carpeta de la agencia; el JSON de la línea guarda la ruta, y al leer se entrega una URL firmada de corta duración (021, 023).
- Solo se aceptan PNG y JPG, porque van al PDF y su motor no entiende WebP; un archivo dañado se rechaza al subir (039 H22, H23).
- Las imágenes huérfanas (de cotizaciones borradas o líneas quitadas) no se limpian solas: es un límite aceptado (021).

### PDF de una cotización

- Lleva la marca de la agencia, como el voucher, y muestra el precio y el detalle completo de cada servicio. Nunca muestra el costo del proveedor ni la ganancia (007 C5, T14).
- Se guarda por huella en el bucket `quotes`; la huella incluye la versión de la plantilla (`TEMPLATE_VERSION` en `services/quotes/template.js`), que se sube cuando cambia el diseño (044).
- Un servicio vinculado a un paquete sale dentro de él, como en el voucher (2026-11-28). Como `updateQuote` reescribe todas las líneas en cada guardado, el enlace viaja como `linkedToPlanIndex` en el `detalle` de la línea (la posición del paquete entre las líneas `plan`) y se resuelve al generar el PDF. Para que esa posición no cambie, `quotes.service.js::lineasDe` da a cada línea un `creado_at` estrictamente creciente.
- Un paquete «Por proveedor» muestra su documento (`quotes/index.js::documentosDePaquetes`, buscado por `packageId` en cada generación): si es imagen, se embebe en la sección de Paquetes con un alto acotado (480 pt) para que quepa en una página; si no, solo su nombre. Su ficha muestra solo el nombre del plan, sin pasajeros ni tipo, porque la cotización no los pide (065).

### Enviar una cotización

- Al pulsar «Enviar» se elige: por correo (manda el PDF al cliente) o por otro medio (solo pasa a «enviada»). Solo `viaEmail: true` manda correo (043, 044).
- Por correo, si el cliente no tiene correo registrado, se bloquea con un mensaje y el estado no cambia (043).
- Por correo, cada paquete «Por proveedor» con documento lo adjunta aparte, junto al PDF (065).
- El correo sale antes de cambiar el estado: si falla, la cotización queda como estaba (043).

## Voucher de una venta

- Lo genera el servidor con `pdfmake`: texto real, sin navegador (011).
- Muestra cabecera de la agencia (logo, nombre comercial, NIT, contacto, web) en su color principal, datos del cliente, una sección por servicio, el resumen de pago, las cláusulas de la agencia (o las cuatro por defecto) y el pie (011).
- Los colores de la agencia van al voucher y no a la interfaz (001, decisión de marca).
- El resumen de pago muestra un solo total con el IVA dentro, y la línea IVA dice «Incluido» (005, 041).
- Nunca muestra el costo del proveedor (028), ni el proveedor de un paquete (2026-11-21).
- El paquete por empresa tiene su propio bloque, igual en el voucher y en la cotización: encabezado con el plan, noches y pasajeros; una ficha del hotel con su código de reserva y otra del vuelo (o transporte) con ida, regreso, duración y sus códigos. Noches y duración se calculan; un dato vacío no se pinta. El paquete por proveedor conserva su tarjeta de pares (054).
- El alojamiento usa el mismo lenguaje, también dentro de un paquete: encabezado con el hotel, destino, tipo (con su nombre), noches y huéspedes; una ficha de la estadía con su número de reserva y otra de huéspedes, al lado hasta 6 y debajo con más, donde puede pasar de página (055).
- El itinerario de un tiquete usa el mismo lenguaje: encabezado con la ruta, aerolínea, reserva y equipaje; una ficha de vuelos por sentido (ida y regreso según el sentido guardado o, en tramos de antes, partidos por el mayor hueco), con la escala y su espera entre tramos; y una ficha de pasajeros con un asiento por tramo. La duración de un tramo solo se calcula entre aeropuertos de Colombia, porque la base no guarda el huso y las horas son locales (056).
- Muestra el número de la venta con cuatro cifras (#0005), y el archivo se llama con el cliente y ese número («Ana Perez - 0005.pdf») al descargarlo o adjuntarlo (2026-11-21).
- Un servicio vinculado a un paquete sale dentro de ese paquete, en la sección de su categoría; vale para todas las categorías salvo el propio paquete, y el hijo no se repite en su lista suelta (015).
- Una venta anulada se descarga con la marca ANULADA, y enviarla da 400 (011).
- Se guarda por huella (contenido de la venta, configuración, logo y `TEMPLATE_VERSION` de `services/voucher/template.js`) en el bucket `vouchers`, y se reutiliza mientras nada cambie. Cada cambio de diseño sube la versión, para que no se sirva un PDF viejo (011, 015, 044).
- Descargar entrega una URL firmada de 5 minutos. Enviarlo adjunta el PDF al correo del cliente y deja una fila en `vouchers_venta` solo si el correo salió; un cliente sin correo da 400 (011).
- Enviar el voucher de una venta solo exige poder verla (025).
- Una imagen dañada se revisa antes de que la vea el motor del PDF y se omite si no sirve, para que no tumbe el servidor (039 H22).

### Imágenes de encabezado y pie

- La agencia puede subir su propia imagen de encabezado y de pie desde «Mi empresa»; el superadmin no las sube desde `/companies` (040, decisión 6).
- El encabezado reemplaza la banda de color con logo y nombre, y se repite en cada página. El pie se añade debajo del texto de pie, que se sigue viendo (040; 039, tercera tanda).
- Con encabezado propio, los datos de la empresa (nombre, NIT, dirección, teléfono, correo, web) van al pie de cada página, junto al número de página, y el texto de pie pasa al final del voucher. Si la agencia marca «Mi imagen ya incluye mis datos» (`voucher_imagen_con_datos`), no se imprimen (057).
- Las dos van de borde a borde de la hoja, y su alto sale de la proporción real de la imagen, con un mínimo y un máximo (040, decisiones 4 y 5).
- Se pueden quitar con «Quitar» (039 H24). Solo PNG o JPG (039 H23).
- Cuerpo, tramos, pasajeros, precios y términos los genera siempre el sistema: no se acepta un PDF propio de la agencia, para que el voucher refleje siempre la venta real (040, decisión 1).

## Mi empresa

- Quien no edita ve los datos de la agencia en solo lectura, sin pestañas. Editar es solo del admin y del superadmin suplantando; no hay permiso aparte en la matriz (011).
- Para quien edita, `pages/CompanyProfile.tsx` reparte el perfil en tres pestañas de `PageHeader` (Datos de la agencia, Voucher y Avisos) sobre un solo formulario (`components/companyProfile/profileForm.ts`: `toForm`, `toChanges`, `changedCount`). `SaveBar` aparece con cambios sin guardar y guarda todo junto; un 422 lleva a la pestaña del campo (`TAB_OF_FIELD`). El logo y las imágenes del voucher se guardan al subirlos, no con la barra. Datos es un solo panel en filas de ajustes (`SettingsRow`); el nombre de la agencia se muestra, pero lo cambia el superadmin. Los colores se editan en la pestaña Voucher junto a `VoucherPreview`, una aproximación en vivo (el PDF real sale de `api.previewVoucher`) que pinta el número de la venta con el acento y su estado con el realce. Las cláusulas se pliegan por título, una nueva se abre sola y al moverlas el foco sigue al botón; los avisos llevan su unidad al lado (2026-11-27).
- En Configuración se editan NIT (con su dígito de verificación), dirección, teléfono, correo de contacto, sitio web, nombre comercial, logo, tres colores (principal: banda, nombre y títulos; acento: número de la venta y vuelos; realce: estado; se eligen con `BrandColorPicker`, que acepta el código en hexadecimal; en Mi empresa están en la pestaña Voucher, junto a su vista previa), las cláusulas del voucher (hasta 15, que se agregan, quitan y reordenan, con «Restaurar los de por defecto»), el texto de pie, las imágenes de encabezado y pie (con una guía de tamaño) y, con encabezado, si la imagen ya incluye los datos de la empresa. Antes de guardar se puede ver una vista previa del voucher (011, 040).
- En Configuración, la tarjeta «Avisos» fija con cuántas horas antes del vuelo avisa un check-in (1 a 168, también la ventana de «crítico») y con cuántos días antes un crédito por vencer (0 a 60). Solo el admin; fuera de rango, 422 en el campo ([058](../specs/058-notificaciones/spec.md)).
- El nombre legal, el slug, el remitente de correo y el plan siguen siendo del superadmin, en `/companies` (011, 029, 043).
- El logo vive en el bucket privado `logos`, en la carpeta de la agencia; se entrega con URL firmada de 1 hora. Solo PNG o JPG (011, 039 H23).
- Toda ruta de Storage sale de la empresa de la sesión, nunca de la URL ni del cuerpo, y la arma un solo helper (`utils/almacenamiento.js`). Solo el backend habla con Storage, con la clave de servicio (011).

## Correo saliente

- Hay una sola puerta, `utils/emailService.js`, con Resend. Salen por ella el voucher, la cotización, la recuperación de contraseña, la bienvenida de usuario, el aviso de cambio de contraseña y el aviso de check-in (043).
- El remitente por defecto del sistema (`EMAIL_FROM` en Render) es neutral: ya no apunta al dominio de una agencia (ajustado; confirmado por el usuario, 2026-11-20).
- El remitente es de cada agencia (`empresas.email_remitente` y `email_nombre`), y lo edita solo el superadmin; sin él, se usa `EMAIL_FROM`/`EMAIL_FROM_NAME` (`marcaDeCorreo()`). Su dominio tiene que estar verificado en la misma cuenta de Resend (resend.com/domains): Resend rechaza por dominio, así que escribir cualquier dirección no basta. Si el dominio ya tiene correo (p. ej. Google Workspace), conviene verificar un subdominio (`mail.midominio.com`) para no tocar sus MX/SPF, y dejar apagado «Enable receiving» (043, decisiones 1 y 2).
- `EMAIL_SIMULADO=1` convierte el envío en un no-op; solo para `tests/montaje.js`.
- El HTML de las seis plantillas sale de funciones puras en `utils/emailTemplates.js` y escapa cada dato; el asunto es texto plano (044).
- El correo de bienvenida no lleva la contraseña: dice que entre con la que le dio su administrador o con «¿Olvidaste tu contraseña?» (044).

## Preguntas abiertas

Ninguna. Las tres que salieron al escribirlo las respondió el usuario el 2026-11-20 y están incorporadas arriba o en el estado de las specs.
