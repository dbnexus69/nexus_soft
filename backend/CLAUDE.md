# backend/CLAUDE.md

Se carga al trabajar dentro de `backend/`; el `CLAUDE.md` raíz y `.claude/rules/` (backend, database, security) siguen aplicando. Aquí van solo las reglas de dominio que el código no impide romper y dónde vive cada una. Cómo funciona cada área: `docs/architecture/` (personas-y-clientes, ventas, dinero-e-iva, fechas, cotizaciones-y-voucher, multitenencia-y-permisos); el porqué, en la spec que cita.

## Personas

- Reglas de datos de persona: `utils/datosPersona.js`, con réplica a mano en `frontend/src/utils/datosPersona.ts`; cambia las dos a la vez (`pnpm test:reglas-espejo`). Campos compartidos en `schemas/personaCampos.js`; el tipo de documento lo resuelve `utils/tipoDocumento.js`.
- Zod descarta lo que el schema no declara y los controllers pasan `req.validatedBody`: añade al schema todo campo que lea el servicio.
- Editar: vacío borra (`clearableEmail`/`clearablePhone`/`clearableBirthDate`/`clearableDireccion`), ausente no toca. Crear: vacío es «no puesto».
- Una fila de `personas` por documento y agencia. Todo alta con documento pasa por `services/personaCompartida.js::reutilizarPersona`; nunca hagas `personas.update` de una persona existente desde un camino de creación.
- Comprueba lo que puede chocar (correo único global con `users.service.js::comprobarCorreoLibre`, rol, límite de usuarios) antes de escribir la persona: un P2002 de un índice parcial no trae el campo y la persona ya quedaría guardada.
- Un 422 lleva `error.details: [{ field, message }]`; cada error de negocio previsible (documento o correo repetido, rol) también lleva su campo.

## Ventas y cotizaciones

- `POST /sales` escribe la venta y sus productos en una sola `transaccion`: `services/saleProducts.js` arma las filas en memoria y hace un `createMany` por tabla; nunca un `create` por fila. Cada lista se valida por elemento con `schemas/products.schema.js`.
- Los archivos no viajan en el JSON: los vouchers del proveedor se suben después, uno por petición (`POST /sales/:saleId/products/:detalleId/vouchers`). `detalle_venta.voucher_url` está obsoleta.
- No se añaden ni quitan servicios de una venta existente: se corrigen con `PUT /sales/:id/products/:lineId` (permiso `sales.correct`), que usa el mismo código que crear. Quien cambie una `fila` de `saleProducts.js` cambia su inversa `lineToForm` al lado (`pnpm test:correccion-venta`). `ventas.version` la sube un disparador; una versión vieja es 409.
- Un borrador no es una venta: vive en `sale_drafts` (`services/saleDrafts/`) y la venta nace en `POST /sales` con `draftId`, que lo borra en su transacción (`consumeSaleDraft`). No añadas un estado `borrador` a `SaleStatus`. `sale_drafts` va en inglés por decisión del usuario (spec 068), salvo `empresa_id`.
- La fecha de la venta es `ventas.creado_at` (puede ser anterior con `sales.backdate`; lo lee `createSale` desde `alcance.canBackdate`). El `date` de cabecera que manda el asistente se ignora.
- IVA: `services/saleTotals.js` (`calcularIva(ta, incluyeIva)`, `datosFinancieros`, `comisionNeta`) lo deriva de la TA, por línea; el cliente nunca envía `iva` ni el neto de una comisión, y nunca hay una bandera global de IVA.
- Días de Bogotá: `dateFrom`/`dateTo` son días `AAAA-MM-DD` que convierte `utils/fechas.js::rangoDeDias`; nunca `toISOString()`. La dirección ida/regreso no se guarda: se deduce. Aeropuertos y equipaje se validan antes de la transacción (`_validarTiquetes`); no existe `UNK`.
- Las 16 categorías tienen un solo nombre en URL, `detalle_venta.categoria` y `catalog/products.js`. Una nueva toca el catálogo (`PRODUCT_INCLUDES`/`PRODUCT_TRANSFORMS`/`META`, de donde sale la validación), el enum y `SECCIONES`; si puede ir dentro de un paquete, `META[slug].canBeChild`.
- Cotizaciones y ventas comparten `schemas/productArrays.js` y `services/productValidation.js`; solo las cotizaciones pasan `{ relajado: true }`/`{ exigirReserva: false }`, que quitan obligatoriedad, no corrección.
- Fotos de cotización: solo las escriben `quotes.service.js::addLineImage`/`removeLineImage`; `updateQuote` no toma imágenes del body tal cual (`imagenesConocidas`). Se guardan rutas del bucket, nunca base64 ni URLs firmadas.
- `updateQuote` reescribe todas las líneas en cada guardado: ningún id de línea sobrevive, por eso el enlace a un paquete viaja como `linkedToPlanIndex` y `lineasDe` da `creado_at` crecientes.
- **Pendiente de implementar** — spec 071 (diseño aprobado, nada de código todavía): saldo a favor del cliente. Relaja la regla de la 069 de que el reparto de un abono tiene que sumar exacto al monto (va a admitir que quede algo sin aplicar); ese sobrante se convierte en saldo del cliente, usable después en la venta de cualquier otro. Lee `docs/specs/071-saldo-a-favor-del-cliente/` antes de tocar `paymentAllocations.js` o `registerPayment`.

## Documentos y correo

- Voucher y PDF de cotización salen de un único módulo de secciones (`services/voucher/sections.js`); nunca dupliques «qué campo va bajo qué etiqueta». Al cambiar el diseño, sube `TEMPLATE_VERSION` de su plantilla.
- Toda imagen que entra a un PDF es PNG o JPG validada por contenido (`voucher/template.js::imagenUtilizable`, vía `voucher/imagenSegura.js`): un PNG dañado tumba el proceso desde un callback de zlib. Lo guardado que no sirve se omite, nunca impide el PDF.
- Todo correo sale por `utils/emailService.js::sendEmail`; el HTML vive en `utils/emailTemplates.js` y todo dato interpolado pasa por `escapeHtml`. Solo `viaEmail: true` manda una cotización por correo. La bienvenida nunca incluye la contraseña.

## Agencias, cuentas y catálogos

- El límite de usuarios de un plan se controla solo en `users.service.js::_comprobarLimiteDeUsuarios(tx)`, dentro de la transacción de toda escritura que deja a alguien activo, tras `SELECT … FOR UPDATE` sobre la agencia.
- Cuentas protegidas: `users.service.js::comprobarEdicion` y `_ensureAnotherActiveSuperadmin` (contado dentro de la transacción, tras bloquear la agencia).
- `proveedores` es por agencia, nunca global. Aerolíneas, aeropuertos, equipaje y tipos de documento son comunes a todas las agencias: cualquiera con `config.edit` los crea, pero solo el superadmin los edita o borra.
- Una venta no se elimina: se anula.
