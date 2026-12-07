# Tareas — Spec 070, «Por cobrar» con el reparto real

- [x] T1 `stats.service.js::getCreditBreakdown`: CTE `lineasPendientes` con lo que falta por servicio según el reparto, abonos sin repartir en proporción y `collected` por proveedor. `check:prisma` correcto (fragmento registrado en `FRAGMENTOS_PERMITIDOS`).
- [x] T2 `CreditBreakdownModal.tsx`: «Para la agencia» (TA + IVA), lista «Por proveedor» con lo cobrado y lo que falta, 6 a la vista y «Ver los N proveedores». `pnpm build` correcto.
- [x] T3 Suite con BD `test:credit-breakdown-api`.
- [x] T4 `test:credit-breakdown-api` y `test:estadisticas-api` pasan (usuario, 2026-12-07).
- [x] T5 Revisión en pantalla: comprobada por el usuario (2026-12-07).
- [x] T6 Rediseño de la ventana (2026-12-07, decisión del usuario): título «Por cobrar»; total y frase «Lo deben N clientes… De eso: proveedores / agencia / sin desglosar» fijos arriba; pestañas Clientes · Proveedores · Reparto. Proveedores muestra los 20 sin el toggle «Ver los N». Cada cliente enlaza a su crédito en la cartera (`/sales?tab=credit&client=<id>`, spec 058). `pnpm build` correcto.
- [x] T7 Revisión de código: los clientes de la ventana salen de `getCreditBreakdown` (`clients`, `clientsCount`: mismas ventas, rango y alcance del dashboard) y no de `/sales/credit`, que se acota con el permiso de ventas y sin él tumbaba la ventana. Se retira el filtro de fechas que se había añadido a `/sales/credit`. Casos en `test:credit-breakdown-api`. `check:prisma` y `pnpm build` correctos.
- [x] T8 Con los cambios de T7 pasan `test:credit-breakdown-api` (con los clientes del desglose) y `test:estadisticas-api` (usuario, 2026-12-07).
- [x] T9 Revisión en pantalla de la ventana con pestañas: comprobada por el usuario (2026-12-07).
