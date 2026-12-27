# 076 — Validaciones de tiquetería: mismas reglas en el asistente y en el servidor

## Contexto

El servicio de tiquetería del asistente de venta (`frontend/src/components/sales/wizard/`) y su
equivalente en el servidor (`backend/src/schemas/products.schema.js`, `backend/src/services/productValidation.js`)
no aplican las mismas reglas. Hay campos que el asistente exige y el servidor acepta vacíos, campos que el
servidor exige y el asistente no revisa, y campos que se envían por nombre cuando el usuario los elige de un catálogo.

El hallazgo que motiva la spec es la aerolínea: el servidor la busca por nombre con coincidencia parcial
(`saleProducts.js::rowsContext`, `aerolineaId`) y, si no la encuentra, guarda el tiquete con la aerolínea en `null`
sin error. El asistente solo exige que el campo no esté vacío.

Esta spec fija una sola regla por campo, la aplica en los dos lados y la prueba con datos de mentira.

## Objetivo

Que una venta directa de tiquetería no pueda guardarse con datos que el asistente no dejaría escribir, y que
el asistente muestre, antes de enviar, las mismas exigencias que el servidor.

## Decisiones

Estas decisiones salen de las respuestas del usuario al análisis de los campos.

**D1. Los catálogos se envían por id.** La aerolínea, el proveedor, el pasajero (cliente), el aeropuerto de cada
tramo y el plan de equipaje se envían como id seleccionado de un select. Se eliminan los envíos por nombre
(`airline`, `supplier`, `baggagePlan` como texto) en el cuerpo de `POST /sales` y de los borradores que se convierten
en venta. Los nombres nuevos son en inglés: `airlineId`, `supplierId`, `baggagePlanId`, `clientId` (por pasajero);
los campos existentes del contrato (`origin`, `destination`, `flightNumber`, `passengers`, `legs`) no se renombran.

**D2. Cada catálogo debe existir y estar activo.** Un id que no existe, o que apunta a un registro desactivado, es
un 422 con su campo. Lo que cada catálogo entiende por «activo» se fija en la tabla de la sección de reglas.

**D3. Números en formato colombiano.** Los importes (costo del proveedor, ganancia) aceptan cero o más, con hasta
2 decimales. El punto es separador de miles (grupos de tres) y la coma es separador decimal. Ejemplos válidos:
`0`, `1500`, `1.500`, `1.500.000`, `1500,5`, `1.500,75`. Ejemplos inválidos: `-1`, `1.5`, `1,234`, `1.500,755`,
`abc`, `` (vacío en un campo obligatorio). El servidor también acepta un número JSON no negativo con hasta 2
decimales (`1500.75`), porque el asistente ya envía números; el servidor no interpreta los puntos de un texto
como decimales.

**D4. El pasajero es un cliente.** Cada pasajero de un tiquete lleva `clientId` y el servidor toma nombre,
tipo y número de documento del cliente en el momento de la venta. El asistente muestra esos datos solo de lectura.
Un cliente sin documento es válido: la venta se acepta sin documento.

**D5. Números de tiquete de 6 a 16.** Tanto el tiquete del titular como el del tramo, y el de cualquier otro
pasajero cuando se escribe, aceptan de 6 a 16 caracteres alfanuméricos. El formulario fuerza mayúsculas y elimina
lo que no sea `A-Z0-9`; el servidor rechaza lo que llegue distinto.

**D6. Fechas opcionales, con formato válido.** La fecha de salida y la de llegada de cada tramo son opcionales.
Si se escriben, deben ser una fecha real en formato `AAAA-MM-DD` (`2026-02-30` no vale). Las fechas pasadas se
aceptan.

**D7. El plan de equipaje pertenece a la aerolínea del tramo.** El select del plan se filtra por la aerolínea del
tramo; si el tramo no tiene aerolínea propia, por la del tiquete. El servidor rechaza un plan que no pertenezca a
esa aerolínea. El plan es opcional.

**D8. Obligatoriedad solo en venta directa.** Todas las reglas de «obligatorio» aplican solo a `POST /sales` que no
sea borrador. Un borrador (`sale_drafts`, spec 068) se guarda con lo que tenga. Las cotizaciones siguen con sus
banderas relajadas (`relajado`, `exigirReserva: false`) y no cambian.

**D9. Una sola fuente de reglas, con espejo.** Las reglas viven en un módulo del backend y su réplica a mano en el
frontend, como `datosPersona`: `backend/src/utils/ticketRules.js` y `frontend/src/utils/ticketRules.ts`. Una prueba
de espejo (`test:ticket-rules-mirror`) compara los dos ficheros y falla si divergen. Los nombres nuevos van en
inglés, también los de las pruebas.

## Reglas por campo

Un asterisco (*) marca lo obligatorio en venta directa. Los demás campos son opcionales y solo muestran su nombre.

| Campo | Frontend | Backend |
|---|---|---|
| Aerolínea principal * | Select con las aerolíneas; debe coincidir con una de la lista (`airlineId`). | `airlineId` debe existir. Sin campo de estado: ver P1. |
| Proveedor * | Select de proveedores activos (`supplierId`). | Debe existir y `status = active`. |
| Modo de vuelo * | Enum `one_way` / `round_trip`. | Enum `FlightMode`. |
| Costo del proveedor * | Texto con formato de D3; mayor o igual a 0; hasta 2 decimales. | Igual que el frontend (texto o número JSON). |
| Ganancia (TA) * | Igual que el costo proveedor. | Igual que el costo proveedor. |
| Pasajero titular * | Select de clientes (`clientId`). | Debe existir, con `clientes.deleted_at` nulo, `personas.status = active` y `personas.deleted_at` nulo. |
| Pasajero (otros) | Select de clientes, opcional. | Igual que el titular cuando se envía. |
| Tipo y número de documento | Solo lectura, tomados del cliente. Opcionales. | Se leen del cliente en la base; no se aceptan del cuerpo. |
| Reserva del titular * | 3 a 8 caracteres `A-Z0-9` (mayúsculas). | Igual, obligatoria. |
| Reserva (otros) | Si se escribe, igual que la del titular. | Igual, opcional. |
| Tiquete del titular * | 6 a 16 caracteres `A-Z0-9`. | Igual, obligatorio. |
| Tiquete (otros) | Si se escribe, 6 a 16 caracteres `A-Z0-9`. | Igual, opcional. |
| Asiento por tramo | 1 a 4 caracteres `A-Z0-9`, opcional; un asiento por tramo y pasajero. | Igual; tramo entero de 1 a N, donde N es el número de tramos. |
| Origen y destino de cada tramo * | Select de aeropuertos activos (`originId`, `destinationId`). | Deben existir y `status = active`. |
| Aerolínea del tramo | Select opcional; si no se elige, la del tiquete. | Si se envía, debe existir; si no, se usa la del tiquete. |
| Número de vuelo del tramo * | 3 a 6 caracteres `A-Z0-9`. | Igual. |
| Fecha de salida y de llegada del tramo | Opcionales; si se escriben, `AAAA-MM-DD` real. Se aceptan fechas pasadas. | Igual. |
| Número de tiquete del tramo | Opcional; si se escribe, 6 a 16 caracteres `A-Z0-9`. | Igual. |
| Plan de equipaje (tiquete y tramo) | Select filtrado por la aerolínea de D7; opcional. | Debe existir y pertenecer a la aerolínea del tramo (o del tiquete). |
| Escalas de ida | Si se marca «tiene escalas», al menos un tramo de escala. | Igual, con el campo en `outboundStops`. |
| Vuelo de vuelta | Si el modo es `round_trip`, obligatorio. | Igual. |
| Escalas de vuelta | Si se marca «tiene escalas de vuelta», al menos una. | Igual. |
| Número de pasajeros y tramos | Al menos un pasajero y un tramo. | Límites ya existentes: 60 pasajeros, 24 tramos y 24 escalas. |

## Qué cambia en el cuerpo de la petición

Cada pasajero pasa a llevar `clientId`. Cada tiquete pasa a llevar `airlineId` y `supplierId`. Cada tramo lleva
`originId`, `destinationId` y, si se elige, `airlineId`. El plan de equipaje se envía como `baggagePlanId`. Los
campos por nombre de la versión anterior se dejan de aceptar en venta directa. Un borrador guardado con nombres
sigue cargándose; al convertirlo en venta el asistente debe pedir de nuevo los catálogos y el servidor responde 422 con
el campo afectado.

## Puntos abiertos

**P1. «Desactivar» una aerolínea.** *Resuelto: opción (a), implementada (`tasks.md`, T1, T7 y T8).* La tabla `aerolineas` no tiene columna de estado: no se puede exigir que no esté
desactivada sin añadirla. Opciones: (a) añadir `status` a `aerolineas` con una migración nueva, y un control en su
pantalla de catálogo; (b) no exigir estado a las aerolíneas por ahora. Recomiendo (a). La migración necesita aprobación
expresa para aplicarla, y el control de pantalla queda fuera de esta spec si se elige (b). Hasta decidir, la regla de
«no desactivada» de la aerolínea no se aplica; el resto de la spec no depende de ella.

**P2. Tiquetes ya guardados.** Los tiquetes existentes conservan sus nombres (`airline`, `supplier` en texto) y no se
reescriben. Las reglas se aplican a lo nuevo. Si se edita una venta antigua, se exigen los ids en esa edición.

## Fuera de alcance

Cotizaciones (se mantienen con `relajado` y `exigirReserva: false`), hoteles, seguros, paquetes, check-in y
documentación migratoria. El formato de los importes en el resto de categorías no cambia.

## Pruebas

Las pruebas nuevas no necesitan base de datos. Backend: `backend/tests/ticket-validation.js` con `tests/support/fakeDb.js`,
ejecutada con `pnpm test:ticket-validation`, cubriendo cada fila de la tabla con casos válidos, inválidos y de borde
(vacío, espacios, cero, decimales, formato colombiano, fecha imposible, id inexistente, catálogo desactivado, plan de
otra aerolínea). Frontend: `frontend/tests/ticket-validation.js` en jsdom, con `pnpm test:ticket-validation`, cubriendo
el esquema, los asteriscos, el filtro del plan y el formato de los importes. Espejo: `pnpm test:ticket-rules-mirror`.
Las pruebas con base de datos de las suites existentes que toquen tiquetes (`test:sale-creation`, `test:revision-039`,
`test:correccion-venta-api`) se ejecutan solo con permiso expreso.
