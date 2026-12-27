# 076 — Plan de implementación

## Qué se toca y por qué

**Reglas compartidas.** Un módulo puro con las reglas de formato y de importe, en el backend (`backend/src/utils/ticketRules.js`) y su espejo en el frontend (`frontend/src/utils/ticketRules.ts`). Lo que decide si un valor vale vive ahí; los esquemas y los formularios solo lo usan. El espejo se compara con `test:ticket-rules-mirror`, igual que `test:reglas-espejo` para `datosPersona`.

**Base de datos.** Una migración nueva añade `status` (`UserStatus`, por defecto `active`) a `aerolineas`. Es la única columna nueva; `proveedores`, `aeropuertos`, `clientes` (vía `personas.status`) ya tienen su estado.

**Servidor.**
- `schemas/products.schema.js`: el esquema de `ticket` acepta los ids (`airlineId`, `supplierId`, `baggagePlanId`, por tramo `originId`, `destinationId`, `airlineId`, `baggagePlanId`, por pasajero `clientId`), los importes con la regla de D3 y los números con su formato. Lo de formato va aquí; lo de existencia y estado, en `productValidation.js`.
- `services/productValidation.js`: `precargarCatalogos` trae también estado y ids; `validarTiquetes` aplica las obligatoriedades (solo con `exigirReserva`, que es venta directa), la existencia y el estado de cada catálogo, el plan de la aerolínea y las escalas y la vuelta.
- `services/saleProducts.js`: escribe los ids cuando llegan (aerolínea, proveedor, aeropuertos, plan, pasajero como persona del cliente). Los nombres se conservan solo como respaldo para cotizaciones y datos viejos, y la inversa `form` (corrección, spec 045) devuelve ids.
- `services/config.service.js`: `airlines` y `suppliers` exponen y guardan `status`, para que se pueda desactivar desde Configuración.

**Asistente.** `TicketForm.tsx` pasa de nombres a ids en aerolínea, proveedor, aeropuertos, planes y pasajeros; el importe usa el formato de D3; el documento del pasajero es de solo lectura; los asteriscos marcan lo obligatorio en venta directa. `ticketSchema.ts` pasa a usar `ticketRules.ts`. `buildSalePayload.ts` manda ids y números.

## Decisiones de implementación (no estaban en la spec)

1. Pasajeros no titulares: una fila sin cliente es un error en venta directa («elige el cliente o quita el pasajero»). Así no se guardan filas vacías. En cotizaciones se ignora.
2. La reserva y el tiquete del titular se leen de la misma fila del titular; si no hay titular marcado, el primero (como hoy).
3. Un importe que llega como número JSON se acepta con hasta 2 decimales; uno que llega como texto sigue D3 (punto de miles, coma decimal).
4. Las fechas de salida y llegada se validan por formato y por calendario; no se comparan entre sí ni con hoy (D6).
5. `hasStops` y `returnHasStops` viajan en el cuerpo como hoy; el servidor los usa para exigir tramos de escala.
6. Los tiquetes guardados con nombres se siguen leyendo. Al corregirlos (045) se exigen los ids (P2).
7. El estado de proveedor y de aerolínea se edita en Configuración con un selector Activo/Inactivo, igual que `tarjetas_agencia`.

## Orden

1. Migración y `schema.prisma` (`aerolineas.status`), aplicada solo en local.
2. `ticketRules.js` y sus pruebas mock (sin base de datos).
3. Esquema del servidor y `validarTiquetes` con catálogos de prueba.
4. `saleProducts.js` (escritura por id y la inversa `form`).
5. Configuración: estado de aerolíneas y proveedores.
6. Espejo `ticketRules.ts`, `ticketSchema.ts`, `TicketForm.tsx`, `buildSalePayload.ts`, `wizardData.ts`.
7. Pruebas: mock backend, mock frontend, espejo, y las suites con base de datos que toquen tiquetes (con permiso).

## Verificación

Cada paso se prueba antes del siguiente. Al final: `check:prisma`, `test:ticket-validation`, `test:ticket-rules-mirror`, `test:sale-creation`, `test:correccion-venta`, `test:sale-correction-flow`, `test:reglas-espejo` y `pnpm build` en frontend. Las suites con base de datos (`test:revision-039`, `test:correccion-venta-api`, `test:aislamiento-api`) corren solo con permiso expreso; no se ejecutan sin él.
