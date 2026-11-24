# Formas de cobro y medios de pago de la agencia

## Problema

En Configuración no se entiende qué sección es para los pagos de los clientes y cuál para los pagos a proveedores o mayoristas.

- «Formas de pago» dice «Cómo se cobra y se paga en el sistema», pero en la venta solo se usa para cobrar al cliente (abonos y método principal) y para liquidar comisionistas.
- «Tarjetas» dice «Tarjetas de crédito y débito de la agencia», pero es lo único que ofrece el campo «Método de Pago Proveedor» de cada servicio (`ProductFormsModal.tsx` le pasa `data.config.cards`, y `HotelForm.tsx` lo lee por su cuenta; el servidor guarda `detalle_venta.tarjeta_proveedor_id`).
- A un mayorista se le paga también por transferencia, consignación o en efectivo. Hoy, para registrarlo, habría que crear una «tarjeta» falsa con ese nombre. El formulario de tarjeta ya lo sugiere: pide una forma de pago y pone de ejemplo «Bancolombia Principal», así que es probable que ya existan cuentas guardadas como tarjetas.
- Al cuadrar cuentas hace falta saber de qué cuenta o tarjeta concreta salió cada pago a un proveedor o a un comisionista.

## Objetivo

- En Configuración hay dos secciones que se entienden sin explicación: «Formas de cobro» (cómo te pagan los clientes) y «Medios de pago de la agencia» (de dónde sale el dinero de la agencia).
- Al registrar un servicio de una venta se elige el medio con el que se pagó al proveedor: una tarjeta, una cuenta bancaria o la caja de efectivo, entre otros.
- Al liquidar a un comisionista se elige el medio de la agencia del que salió el pago.
- Los pagos ya registrados conservan su dato.

## Fuera de alcance

- Registrar a qué cuenta de la agencia entra el dinero de un cliente.
- Conciliación bancaria, saldos de cuentas o cortes de tarjeta.
- Unificar formas de cobro y medios en un solo catálogo con categoría (descartado, ver decisiones).
- La columna vieja `detalle_venta.metodo_pago_proveedor_id`: se deja como está; nadie la escribe desde hace tiempo (solo aparece en los `usos` de `config.service.js`).
- Cambiar el catálogo de formas de cobro (sus datos y su uso en abonos y en el método principal de la venta no cambian; solo su nombre en pantalla).
- Cambiar si el medio es obligatorio en la venta: sigue siéndolo donde hoy lo es (`validateStep.ts`).
- Renombrar la tabla `tarjetas_agencia` (ver riesgos).

## Diseño

**Dos catálogos, uno por dirección del dinero.**

- **Formas de cobro** (tabla `metodos_pago`, sin cambios de datos): cómo paga el cliente. Se usa en `pagos_venta.metodo_pago_id` y `ventas.metodo_pago_principal_id`. En pantalla deja de llamarse «Formas de pago».
- **Medios de pago de la agencia** (tabla `tarjetas_agencia`, ampliada): de dónde sale el dinero. Cada medio tiene un **tipo** (tarjeta de crédito, tarjeta de débito, cuenta bancaria, efectivo u otro), un nombre que ya dice el banco cuando lo hay («Visa empresarial», «Bancolombia ahorros», «Caja oficina»), los últimos cuatro dígitos opcionales, una descripción opcional y su estado activo o inactivo. No se añade una columna `banco`: el nombre y la descripción ya lo cubren, y nada filtra ni informa por banco.

**Datos.**

- Enum nuevo `PaymentSourceType` con los valores `credit_card`, `debit_card`, `bank_account`, `cash` y `other`. Los mismos valores viajan en la API, sin traducción; el frontend pone las etiquetas en español. Sigue el precedente de `UserStatus` (`active`/`inactive`).
- `tarjetas_agencia`: columna nueva `tipo` (`PaymentSourceType`, `NOT NULL`, sin valor por defecto, para que un medio nuevo tenga que declararlo). `ultimos_cuatro` y `descripcion` ya son opcionales en la base, en Prisma y en Zod; no se tocan. `metodo_pago_id` queda solo para los datos existentes: el formulario deja de pedirlo y `reverseTransform` deja de escribirlo (hoy, editar una tarjeta sin forma de pago lo pondría a `null`).
- `liquidaciones_comision`: columna nueva `medio_pago_id` hacia `tarjetas_agencia`, con su índice, su clave ajena simple y la compuesta `(medio_pago_id, empresa_id) → tarjetas_agencia (id, empresa_id)` con `ON DELETE SET NULL (medio_pago_id)`, igual que `detalle_venta.tarjeta_proveedor_id`. `metodo_pago_id` se conserva para las liquidaciones anteriores.
- `schema.prisma`: se declara en `tarjetas_agencia` el `@@unique([id, empresa_id])` que la base ya tiene desde `20260925150000_tarjeta_de_pago_al_proveedor`, y la relación de `liquidaciones_comision` con el medio.
- No hace falta `GRANT`: no se crea ninguna tabla, las columnas nuevas heredan los permisos de la tabla y un enum es usable por `PUBLIC`. Se deja dicho en un comentario de la migración.

**Lo que ya existe se traslada solo.** Cada tarjeta actual recibe su tipo según el nombre de la forma de pago a la que está ligada, en minúsculas y sin tildes (`translate(lower(nombre), 'áéíóú', 'aeiou')`), en este orden:

| El nombre de la forma de pago… | Tipo |
|---|---|
| contiene «debito» | `debit_card` |
| contiene «credito» o «tarjeta» | `credit_card` |
| es «efectivo» | `cash` |
| es «transferencia», «consignacion» o «pse» | `bank_account` |
| es otro, o la tarjeta no tiene forma de pago | `other` |

Las ventas siguen apuntando a la misma fila, así que ninguna pierde su dato. La migración añade `tipo` sin `NOT NULL`, la rellena con un `UPDATE` y después aplica `SET NOT NULL`.

**En la venta.** El campo de cada servicio pasa a llamarse «Pagado al proveedor con» y lista los medios ordenados por tipo y nombre, con el tipo en la etiqueta («Bancolombia ahorros · Cuenta bancaria»), que agrupa la lista y deja buscar por tipo en el `Combobox`: los activos, más el que ya tenga elegido el servicio aunque esté inactivo (si no, al corregir una venta el selector no encontraría su valor). Las opciones salen de `utils/paymentSources.ts::paymentSourceOptions`, que usan `FinancialSection` (`VoucherField.tsx`) y los cuatro formularios con bloque financiero propio (`TicketForm`, `HotelForm`, `InsuranceForm`, `PlanForm`). Sigue guardándose en `tarjeta_proveedor_id` con la clave `supplierPaymentMethod`, que ahora apunta a cualquier medio. La validación del servidor (`productValidation.supplierCardId`) no cambia: comprueba que el medio exista y sea de la agencia, y sigue aceptando inactivos porque la corrección de una venta (spec 045) los necesita.

**Al liquidar comisiones.**

- El cuerpo de `POST` de la liquidación lleva `paymentSourceId` (id del medio), **obligatorio**: hay que saber siempre de dónde salió el dinero. Sin él, 422 en `paymentSourceId`. Las liquidaciones anteriores pueden seguir sin medio. Si llega `paymentMethod` (la clave vieja, que traía un id de `metodos_pago`), el schema responde 422 pidiendo recargar la página: ese id podría coincidir con el de un medio de la misma agencia y registrarse con el medio equivocado sin ningún error.
- El servidor valida `paymentSourceId` como hoy valida el método: si no existe o es de otra agencia, 400 con el código `PAYMENT_SOURCE_NOT_FOUND` y `details: [{ field: 'paymentSourceId', … }]`. Acepta medios inactivos; ocultarlos es cosa del formulario.
- La respuesta de crear y de listar lleva `paymentSource`: el nombre del medio o, en las liquidaciones anteriores, el de la forma de pago (`COALESCE` en el SQL de `listSettlements`). Reemplaza a `paymentMethod` en la respuesta.
- `SettleModal` («Pagado con») elige entre los medios activos, ordenados como en la venta. Deja de preseleccionar «Transferencia» por nombre: si la agencia tiene un solo medio activo, lo preselecciona; si tiene varios, lo deja vacío. No deja confirmar sin medio, y si la agencia no tiene ninguno activo (una agencia nueva empieza sin medios) avisa de crearlo en Configuración, con el enlace. Reconoce `PAYMENT_SOURCE_NOT_FOUND` en lugar de `PAYMENT_METHOD_NOT_FOUND`. «Pagos realizados» (`SettlementsHistoryTab`) muestra `paymentSource`.

**Configuración.**

- Las dos secciones llevan una línea que dice para qué sirven: «Cómo te pagan tus clientes» y «De dónde sale el dinero para pagar a proveedores y comisionistas».
- La de medios muestra el tipo como columna ordenable y como filtro, y deja de mostrar la forma de pago. El filtro lo aplica el servidor (`GET /config/cards?type=cash`; un valor desconocido es 422 en `type`): cada sección declara sus filtros en `SECTION_MAP` (`filtros`) y su selector en `CATALOGS` (`filtro`), así que otro catálogo puede tener el suyo sin tocar `Config.tsx`.
- El formulario del medio pide nombre, tipo, últimos cuatro dígitos (opcionales), descripción y estado. Los dígitos vacíos (`''`) se guardan como `null`: hoy un campo escrito y luego borrado manda `''`, que la regex `^\d{4}$` rechaza con 422.
- Un medio con el que ya se pagó a un proveedor o a un comisionista no se borra: `SECTION_MAP.cards.usos` añade `liquidaciones_comision.medio_pago_id` junto a `detalle_venta.tarjeta_proveedor_id`, y `deleteItem` responde 409 `IN_USE` si algún uso tiene filas. La regla vale para todos los catálogos que declaran `usos`: antes solo informaba al detalle, la fila ofrecía borrar siempre y, con `ON DELETE SET NULL`, la venta o la liquidación perdían el dato sin aviso. Las formas de cobro cuentan también las liquidaciones anteriores a los medios (`liquidaciones_comision.metodo_pago_id`). **Límite conocido:** en los catálogos compartidos (aerolíneas, equipaje, tipos de documento) el conteo pasa por la RLS y solo ve los usos de la agencia de quien borra, y varias de sus claves ajenas son `ON DELETE SET NULL`; borrar uno que solo usan otras agencias les deja el dato en `NULL`. Ya pasaba antes de este cambio. Se corrige aparte pasando esas claves a `RESTRICT`, que la base comprueba sin RLS: [borrar un catálogo compartido](borrar-catalogos-compartidos.md).

## Decisiones y alternativas

| Decisión | Elegimos | Descartamos | Por qué |
|---|---|---|---|
| Cómo separar clientes y proveedores | Dos catálogos, uno por dirección del dinero | Un solo catálogo con categoría (clientes, proveedores o ambos) | Los datos ya están separados así; una categoría volvería a mezclar las listas y obligaría a filtrar en cada formulario y en el servidor. |
| Qué elige el pago al proveedor | El medio concreto (cuenta, tarjeta, caja) | Una forma de pago genérica, y aparte qué tarjeta o cuenta | Hace falta saber de qué cuenta salió el dinero; con un solo campo basta para eso. |
| Dónde viven los medios | Ampliar `tarjetas_agencia` con un tipo | Una tabla nueva de medios | Las ventas ya apuntan a esa tabla; ampliarla no obliga a mover datos. |
| Comisionistas | También eligen un medio de la agencia | Seguir con las formas de pago | Es dinero que sale de la agencia, igual que el pago a proveedores. |
| Cuenta de destino de los cobros | Fuera | Registrar a qué cuenta entra cada abono | No se necesita hoy. |
| Columna `banco` | No se crea | Columna de texto opcional | El nombre («Bancolombia ahorros») y la descripción ya lo dicen; nada filtra ni informa por banco. |
| Tipo de las tarjetas existentes | Según el nombre de su forma de pago, con cinco reglas | «Tarjeta Débito» → débito; cualquier otra → crédito | Las cuentas guardadas como tarjetas ligadas a Transferencia o Consignación quedarían como tarjetas de crédito. |
| Medio en la liquidación | Obligatorio en las nuevas | Opcional, como la forma de pago de antes | El objetivo es saber siempre de dónde salió el dinero; una agencia sin medios ve un aviso para crearlo. |
| Borrar algo en uso | 409 `IN_USE` en el servidor, en todos los catálogos con `usos` | Solo ocultarlo en la pantalla, o solo en medios | La fila ofrecía borrar siempre y la clave ajena dejaba el dato en `NULL`; una sola regla para todos. |
| Clave del medio en la liquidación | `paymentSourceId` nueva, y 422 si llega `paymentMethod` | Reutilizar `paymentMethod` con otro significado | Una pestaña con el frontend anterior mandaría un id de forma de pago que podría coincidir con el de un medio. |
| Error de medio inexistente | 400 `PAYMENT_SOURCE_NOT_FOUND` con `details` | 404 | Es un id del cuerpo, no un recurso de la URL; es lo que hacen hoy la liquidación y `supplierCardId`. |
| Medios inactivos | El formulario los oculta salvo el ya elegido; el servidor los acepta | Rechazarlos en el servidor | La corrección de una venta necesita conservar el medio aunque se haya desactivado. |
| Valores del tipo | En inglés, iguales en la base y en la API | En español en la base y traducidos en la API | Evita una capa de traducción; sigue el precedente de `UserStatus`. |

## Riesgos y desconocidos

- **El nombre de la tabla.** `tarjetas_agencia` pasa a guardar cuentas y cajas. Renombrarla exige migración y coordinación; se deja el nombre y se documenta en el schema. Si confunde en el código, se revisa en otro cambio.
- **Tarjetas mal clasificadas al migrar.** Una forma de pago con un nombre propio de la agencia deja la tarjeta como `other`. Antes de escribir la migración conviene contar cuántas tarjetas hay por forma de pago (`SELECT mp.nombre, count(*) FROM tarjetas_agencia t LEFT JOIN metodos_pago mp ON mp.id = t.metodo_pago_id GROUP BY 1`), en local y, con orden expresa, en producción. Tras migrar se revisa la lista y se corrige editando el tipo.
- **`migrate diff` trae de más.** Como en `20260925150000_tarjeta_de_pago_al_proveedor`, el diff incluye `ALTER COLUMN "empresa_id" SET DEFAULT ... , 1)`, porque el schema conserva el respaldo a la empresa 1 que la spec 001 (T4) quitó de la base. Solo se toman el enum, las columnas, el índice y las claves ajenas.
- **Búsqueda por nombre en `supplierCardId`.** Para borradores antiguos busca el medio por nombre, y `nombre` no es único en `tarjetas_agencia`. Con más medios crece la posibilidad de elegir el que no es. El riesgo es bajo y no se cambia aquí.
- **Informes que lean `metodo_pago_proveedor_id`.** Hoy ninguno lo hace (`stats.service.js` usa `metodo_pago_principal_id`), pero cualquier informe futuro de pagos a proveedores debe leer `tarjeta_proveedor_id`.
- **Corregir una venta (spec 045).** `lineToForm` y `lineRows` ya llevan `supplierPaymentMethod` ↔ `tarjeta_proveedor_id`; hay que comprobar que la ida y vuelta sigue igual (`test:correccion-venta`).
- **Cotizaciones.** Ocultan el medio de pago al proveedor (`cotizando`); no cambian.
- **Permisos de ejecución.** `pnpm db:generate` es obligatorio tras tocar `schema.prisma` y en este proyecto requiere permiso, igual que aplicar la migración y las pruebas con base.

## Plan de implementación

1. **Migración:** enum `PaymentSourceType`, columna `tipo` en `tarjetas_agencia` con su relleno y `SET NOT NULL`, `medio_pago_id` en `liquidaciones_comision` con índice y claves ajenas simple y compuesta; en `schema.prisma`, el enum, la columna, la relación y el `@@unique([id, empresa_id])` de `tarjetas_agencia`. Verificable con `prisma migrate diff` (descartando el respaldo de `empresa_id`), y con permiso, `db:generate` y la migración en la base local.
2. **Backend de Configuración** (`config.service.js`, `config.schema.js`): crear, editar y listar medios con `type`; validar el tipo; dejar de escribir `metodo_pago_id`; `''` → `null` en los dígitos; añadir `liquidaciones_comision.medio_pago_id` a los `usos`; 409 `IN_USE` en `deleteItem` si algo lo usa. Verificable con `check:prisma` y, con permiso, una prueba nueva de la API con base.
3. **Backend de comisiones** (`commissions.service.js`, `commissions.schema.js`): `paymentSourceId` obligatorio en `createSettlement`, 422 si falta o si llega `paymentMethod`, 400 `PAYMENT_SOURCE_NOT_FOUND`, y `paymentSource` en la respuesta de crear y en `listSettlements`. Verificable con `check:prisma` y, con permiso, ampliando `test:comisionistas-api` o `test:aislamiento-api` (liquidar con un medio; con uno de otra agencia → 400; con `paymentMethod` → 422).
4. **Configuración en el frontend** (`catalogs.tsx`, `ConfigForms.tsx`, tipos): renombrar las secciones, la línea de para qué sirve cada una, el tipo como columna ordenable y como filtro, y el formulario del medio sin forma de pago. Verificable con `pnpm build` y, con permiso, en el navegador.
5. **Asistente de venta** (`VoucherField.tsx` y los cuatro formularios con bloque propio): el campo «Pagado al proveedor con», agrupado por tipo, con los activos más el ya elegido. Verificable con `pnpm build`, `test:sale-wizard` y `test:correccion-venta`.
6. **Comisionistas** (`SettleModal.tsx`, `SettlementsHistoryTab.tsx`): elegir el medio, la preselección cuando hay uno solo, no confirmar sin medio, el aviso si no hay ninguno, el código de error nuevo y `paymentSource` en la tabla. Verificable con `pnpm build` y la prueba del paso 3.
7. **Documentación:** `docs/architecture/dinero-e-iva.md` (liquidaciones y pago al proveedor), el comentario de la tabla en `schema.prisma` y la nota de comisionistas de `frontend/CLAUDE.md`.
