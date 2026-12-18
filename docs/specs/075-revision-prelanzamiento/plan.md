# Plan — 075

Tres correcciones puntuales, cada una siguiendo un patrón ya existente en el proyecto. Sin
migración, sin endpoints nuevos, sin cambios de contrato.

1. **Clientes** (`backend/src/services/clients.service.js`): agregar `comprobarSinDeuda(id)`
   (réplica de `responsables.service.js`) y llamarla desde `toggleClientStatus` antes de
   desactivar. Corregir `frontend/src/pages/Clients.tsx::handleConfirmToggle` para leer
   `err.response.data.error.message`.
2. **Comisionistas** (`backend/src/services/commissions.service.js`): agregar el mismo chequeo de
   `VENTA_CON_COMISION_PENDIENTE` (ya existente en el archivo) dentro de `deleteAgent`, antes del
   soft-delete.
3. **Cotizaciones** (`backend/src/services/quotes.service.js`): agregar el chequeo
   `ESTADOS_CERRADOS` (ya existente en el archivo) dentro de `deleteQuote`, antes del soft-delete.
   `borrador` queda sin restricción.

Verificación: `node --check` en los tres servicios backend, `pnpm check:prisma`, `pnpm build`
(frontend), y una consulta de solo lectura contra la base local para confirmar que la consulta de
Clientes encuentra deuda real.
