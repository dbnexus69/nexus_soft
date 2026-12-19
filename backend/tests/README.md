# Pruebas del backend

No hay runner: cada suite es un script de Node que se corre desde `backend/` con `pnpm test:<nombre>`. Qué suite corresponde a cada cambio y qué permisos hacen falta: `.claude/rules/testing.md`.

Las suites con BD corren contra la base y el Storage locales en Docker (spec 038: `pnpm local:up` y `pnpm local:preparar`) y se niegan si no son locales (`scripts/localOnly.js`). Las que levantan servidor usan el montaje común `tests/montaje.js`: su propio servidor en `:3917` (`TEST_PORT`), agencias de prueba con prefijo propio que se desmontan al terminar, y el servidor se cierra aunque la prueba se corte.

## Sin BD ni servicios

- `check:prisma` — valida cada `prisma.<modelo>.<método>({...})` contra el DMMF (camelCase frente a snake_case) y falla si un `$queryRawUnsafe`/`$executeRawUnsafe` interpola algo fuera de la lista permitida; sale con 1 si encuentra algo.
- `test:validaciones` — reglas de datos de personas y el cuadre de precio con y sin IVA.
- `test:reglas-espejo` — compila `frontend/src/utils/datosPersona.ts` y lo compara con la copia del servidor en ~800 entradas.
- `test:voucher-plantilla` (`tests/voucher-template.js`) — qué imágenes puede usar el PDF y dónde quedan, que el paquete no imprima el proveedor, el bloque del paquete por empresa (spec 054), el de alojamiento (055), el itinerario (056), los datos de la empresa en el pie con encabezado propio (057), el número de la venta con cuatro cifras, el nombre del archivo y el máximo de 1000 caracteres por cláusula.
- `test:correccion-venta` — spec 045: el permiso `sales.correct`, la ida y vuelta formulario → filas → formulario de las 16 categorías, las reglas de bloqueo, dinero y diferencias, y que `escribirProductos` guarda lo mismo que `lineRows`.
- `test:sale-wizard` — compila la validación real del asistente con TypeScript del frontend: los ocho servicios históricos, el permiso, ventas sin fecha/de hoy/futuras, el orden de fechas, los seis mínimos conservados por la spec 047 y que un paquete avance sin códigos de reserva, vuelo, tiquete ni confirmación. Requiere las dependencias de ambos paquetes.
- `test:payment-allocations` — reparto de abonos (spec 069): que el reparto sume el monto en céntimos, los topes de proveedor (costo) y agencia (TA + IVA) por servicio contando lo ya abonado, línea ajena o repetida, y la regla de la corrección que no deja un servicio por debajo de lo abonado.
- `test:sale-drafts` — borradores de venta (spec 068): el resumen del listado, el tope de 20, que suplantando no se guarden, el esquema del cuerpo y los casos de uso con un repositorio de mentira (ajeno es 404, el cerrojo antes de contar).
- `test:deactivation-guards` — spec 075, con una base de mentira en lugar de `config/db`: no se desactiva un cliente o un deudor con deuda ni se da de baja un comisionista con comisiones pendientes (bloqueo `FOR UPDATE`, suma y escritura, en ese orden y en la transacción), no se borra una cotización aceptada o rechazada (el estado dentro del mismo `updateMany`), y una venta nueva o editada no usa un cliente o deudor inactivo ni un comisionista de baja, ni le sube la comisión a uno de baja (`lockActiveParties`, `FOR SHARE`); editar otra cosa de una venta así sí. El estado se decide releído con la fila bloqueada y la deuda del cliente suma lo recibido prestado sin reponer (la del deudor no). Un cobro que repone préstamos bloquea sus ventas en orden ascendente y una devolución con saldo no sale de la venta que prestó. También el contrato del estado de un deudor (spec 033): el esquema (422), la respuesta `{ id, status }` y que un PUT con solo el estado no toca la persona. La espera real entre dos transacciones no se prueba: es de PostgreSQL.
- `test:quote-filters` — spec 051: el `where` de búsqueda (cliente, nombre, número visible) y vencimiento, y `listQuotesQuerySchema`.
- `test:roles-schema` — spec 059: lo que acepta `PUT /roles/:rol/permissions` (todos los permisos declarados con su tipo; 422 si falta uno, sobra un módulo o una acción, o un valor no es del tipo) y que el tipo de cada acción coincide con `GET /roles/schema`.
- `test:previous-period` — spec 053: el periodo con el que se compara el informe (mes en curso, mes completo, febrero, bisiesto, cambio de año y rangos sueltos).
- `test:ranking` — spec 053: el agrupado en «Otros métodos» (sin cambios hasta el máximo, total del periodo conservado).
- `test:local-setup` — la protección `localOnly` y la preparación de buckets, sin BD ni servicios.

## Con BD (permiso expreso)

- `test:aislamiento` — monta una 2.ª agencia y comprueba el aislamiento de la RLS; falla en el acto si el rol de `DATABASE_URL` salta la RLS.
- `test:balances` — las funciones de saldo de la spec 071 (`app_saldos_venta`, `app_saldos_cliente`, `app_validar_*`, `app_es_devolucion_mas_reciente`), sembrando filas a mano, sin servidor ni API: ingreso parcialmente aplicado, prestar y devolver entre dos ventas, los `SA400`/`SA409` de cada validación, el límite exacto tras varias devoluciones parciales, cuál devolución es la más reciente, precisión numérica (`0,1 + 0,2` da `0,30` exactos) y que un pago legado (de antes de esta spec) no deje saldo fantasma.
- `test:aislamiento-api` — dos agencias y un superadministrador de prueba; aislamiento por la API real (ids, ficheros, rol asesor, liquidaciones, suplantación) y los contratos de respuesta mínima (spec 034). ~1–2 min.
- `test:vuelos-api` — vuelos y check-in (spec 004): días de Bogotá, dirección, contadores, check-in, vuelos de paquete, concurrencia, documentos reemplazados y el documento de quien viaja.
- `test:notificaciones` — avisos de la campana (spec 058): ventana de check-in (47 h / 49 h, realizado, cancelado, anulada, ya salido), cambio a 72 h, créditos vencidos y por vencer, alcance `own`, asesor sin ver ventas y aislamiento.
- `test:ventas-filtros` — listado de ventas y cartera (spec 016): días de Bogotá, 422 por campo inválido.
- `test:comisionistas-api` — listado de comisionistas: acumulado y mínimo por fila, `meta.summary`, `?ready=true`, búsqueda por documento, paginación, aislamiento del resumen, el resumen tras liquidar, lo que pide el panel (`?commissionAgentId=`, `?agentId=`, 422 por id no numérico) y editarlo (`PUT /commissions/agents/:id`: respuesta mínima, opcionales vacíos borrados, cuenta solo con dígitos y hasta 20, documento ajeno sin cambios, otra agencia 404).
- `test:clientes-destinos` — destinos de preferencia (spec 017): máximo 5, el reciente es el último, filtros, sugerencias.
- `test:voucher` — perfil de la empresa y logo (spec 011); sube bajo `prueba/` en los buckets y la borra al terminar.
- `test:limite-usuarios` — límite de usuarios por plan (spec 029): plan por defecto, 422 en el tope, reactivar, altas simultáneas, sin límite.
- `test:cotizacion-imagenes` — fotos de una cotización (specs 021, 023): dos agencias y un asesor; sube al bucket `cotizacion-imagenes` bajo `prueba/` y la borra.
- `test:revision-039` — lo corregido de la revisión de la spec 039 (alta de agencia, edición atómica, suplantación, paquetes, días del dashboard, convertir cotización); crece al corregir el resto.
- `test:baggage-api` — planes de equipaje y paquetes del catálogo: dos agencias y un superadministrador; nombre de aerolínea único, alta del plan con la aerolínea por id, repetidos sin distinguir mayúsculas (al crear y al editar), 403 para el admin de una agencia, aerolínea y plan del paquete por id (422 con su campo), terrestre sin aerolínea ni plan, renombrar el plan y el 409 al borrarlo mientras lo use un paquete o un tiquete, también de otra agencia; el estado de cada pieza (067: obligatorio al crear, 422 por campo, lo no incluido pierde su detalle, al editar sin estado se conserva el guardado y una política sin estado se lee con `null` y se edita sin él); borra sus planes del catálogo compartido.
- `test:iva-opcional` — IVA opcional por servicio (spec 041): líneas con y sin IVA en venta y cotización, IVA por línea y de cabecera, el total, el interruptor leído de vuelta y el 422 si el total no cuadra.
- `test:correccion-venta-api` — corregir servicios (spec 045) por la API: alcance de `sales.correct`, venta anulada, total y comisión, check-in bloqueado, pasajeros y asientos por tramo, revisada que se desmarca, 409 por versión, paquetes, historial y RLS.
- `test:venta-fecha-anterior` — venta con fecha anterior (spec 047): permiso `sales.backdate`, fecha de la venta y de sus abonos, límites, que cuente en su día en el listado y el registro de la carga real.
- `test:credit-breakdown-api` — «Por cobrar» del dashboard (spec 070): lo pendiente para proveedores y agencia con abonos repartidos, sin repartir (en proporción) y sin abonos; que las partes sumen el pendiente; el detalle por proveedor (falta y cobrado); y que otra agencia no lo vea.
- `test:sale-drafts-api` — borradores de venta por la API (spec 068): guardar, abrir, editar y descartar los propios; que otro usuario u otra agencia no los vean; el tope; suplantación; y completar uno con `POST /sales` + `draftId` (lo borra en la misma transacción, una venta fallida lo conserva, completarlo dos veces es un 409).
- `test:quote-filters-api` — filtros del listado de cotizaciones (spec 051) por la API: búsqueda, rango de vencimiento, 422 por campo, alcance del asesor y aislamiento.
- `test:estadisticas-api` — informe de Estadísticas (spec 053): totales y rankings del periodo, periodo anterior, anuladas fuera, alcance `own`, aislamiento y 422 por fecha.
- `test:roles-api` — guardar los permisos de un rol (spec 059): asesor y freelancer vuelven igual, el recorte a ver, 422 sin tocar la base ni el catálogo `permisos`, y que un permiso no declarado no se devuelve y el guardado lo borra.

## Scripts relacionados

- `db:seed` y `db:reset` ya no existen (spec 036). `pnpm db:seed:vuelos` y `pnpm db:seed:proveedores` escriben datos; `pnpm local:preparar` ya siembra catálogos y agencias de desarrollo (`prisma/seed-local.js`).
- La CI (`.github/workflows/ci.yml`) corre el build del frontend y, en el backend, `prisma generate`, `check:prisma`, `test:validaciones`, `test:voucher-plantilla` y `test:reglas-espejo`; las suites con BD son manuales.
