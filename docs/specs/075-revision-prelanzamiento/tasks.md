# Tareas — 075

- [x] T1. Clientes: `comprobarSinDeuda` + bloqueo en `toggleClientStatus`.
- [x] T2. Clientes: fix de `Clients.tsx::handleConfirmToggle` (leía `err.message`, no
      `err.response.data.error.message`) — sin esto, T1 no se habría visto en pantalla.
- [x] T3. Comisionistas: bloqueo en `deleteAgent` con `VENTA_CON_COMISION_PENDIENTE`.
- [x] T4. Cotizaciones: bloqueo `ESTADOS_CERRADOS` en `deleteQuote`.
- [x] T5. Verificación: `node --check` (los tres servicios), `pnpm check:prisma`, `pnpm build`
      (frontend) — todo en verde. Consulta de solo lectura contra la base local: cliente #21 con
      deuda real de $59.500, la consulta de Clientes la encuentra correctamente.
- [ ] T6. Revisión en pantalla (no hecha: no se desactivó un cliente con deuda real, ni se borró
      un comisionista o una cotización cerrada desde la interfaz). En producción desde el
      2026-12-27; estos tres casos siguen sin probarse en pantalla.

Explícitamente fuera de alcance (ver `spec.md` › «Explícitamente descartado»): limpieza de
borradores de venta, validación de contenido real de archivos subidos.
