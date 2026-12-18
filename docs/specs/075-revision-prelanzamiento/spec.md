# 075 — Revisión previa al lanzamiento: bloqueos faltantes antes de borrar o desactivar

## Contexto

Antes de que ingresen los primeros clientes reales, se revisó la aplicación módulo por módulo
(los diez del menú: Dashboard, Ventas, Cotizaciones, Clientes, Vuelos, Comisionistas, Agencias,
Usuarios, Deudores, Configuración, más Mi empresa) buscando huecos reales, no cosméticos.

El patrón de más valor encontrado, repetido en dos módulos: una acción que borra o desactiva algo
no comprobaba si todavía tenía dinero o compromisos pendientes — a pesar de que el propio proyecto
ya resuelve exactamente este problema en otros dos sitios:

- `responsables.service.js::comprobarSinDeuda` (Deudores) bloquea desactivar un responsable con
  deuda pendiente.
- `config.service.js::deleteItem` (Configuración) bloquea borrar un ítem de catálogo todavía en
  uso, con el conteo exacto de dónde se usa.

## Hallazgos y qué se corrigió

### 1. Clientes: desactivar sin comprobar deuda

`clients.service.js::toggleClientStatus` no tenía ningún equivalente a
`comprobarSinDeuda`. Un cliente con crédito pendiente, abonado o con un préstamo sin reponer
(`status IN ('credito', 'abonado', 'prestamo')`) se podía desactivar sin ningún aviso.

**Corrección**: nueva función `comprobarSinDeuda(id)` en `clients.service.js`, réplica directa de
la de `responsables.service.js` mirando `cliente_id` en vez de `responsable_id`, usando
`app_sale_pending_balance` — la misma función de PostgreSQL que ya usa Deudores. Se llama justo
antes de desactivar (nunca al activar).

Un bug aparte, descubierto al verificar que el aviso realmente llegara a la pantalla:
`frontend/src/pages/Clients.tsx::handleConfirmToggle` leía `err.message` (el genérico de axios,
"Request failed with status code 400") en vez de `err.response.data.error.message`. Sin este fix,
el mensaje de deuda nunca se habría visto — quedó corregido en el mismo cambio.

### 2. Comisionistas: eliminar con comisiones sin liquidar

`commissions.service.js::deleteAgent` no comprobaba comisiones pendientes antes de dar de baja a
un comisionista. El problema no era solo "sin aviso": `createSettlement` exige
`deleted_at: null` para liquidar — un comisionista eliminado con comisiones pendientes se quedaba
**sin ninguna forma de cobrarlas desde la pantalla**.

**Corrección**: `deleteAgent` ahora suma `monto_comision_neto` de sus ventas con
`VENTA_CON_COMISION_PENDIENTE` (la misma condición que ya usan `listAgents` y `createSettlement`)
y bloquea con el monto exacto si hay algo pendiente.

### 3. Cotizaciones: borrar una cotización cerrada

`deleteQuote` era la única escritura de `quotes.service.js` sin el bloqueo `ESTADOS_CERRADOS`
que ya tienen `updateQuote`/`addLineImage`/`removeLineImage`/`sendQuote`. Una cotización
`aceptada` o `rechazada` — incluida una ya convertida en una venta real, porque convertir exige
`aceptada` — se podía borrar sin aviso, perdiendo sus imágenes e historial.

**Corrección**: mismo bloqueo `ESTADOS_CERRADOS.includes(cotizacion.estado)` en `deleteQuote`.
Un `borrador` (el estado inicial, antes de enviar) sigue sin ninguna restricción — se crea y se
descarta libremente, puede reutilizarse, por decisión explícita del usuario.

## Explícitamente descartado

- **Limpieza automática de borradores de venta** (`sale_drafts`): un borrador de venta es
  intencional — vive hasta que el asesor lo borra a mano, porque se puede reutilizar. No es un
  hueco, es el diseño (spec 068). No se toca.
- **Validar el contenido real de los archivos subidos** (`middleware/upload.js::fileFilter`,
  hoy solo por extensión, a diferencia de `imagenUtilizable` para vouchers/cotizaciones): hallazgo
  de endurecimiento de seguridad, no de corrección de datos. No fue pedido en esta revisión; queda
  anotado por si se retoma más adelante.

## Alcance

Sin migración, sin cambio de contrato de API — los tres bloqueos responden como cualquier otro
`BadRequestError` ya documentado (422/400 con `error.message`), con el mismo frontend que ya
sabía mostrarlo (excepto el bug de Clientes, corregido arriba).
