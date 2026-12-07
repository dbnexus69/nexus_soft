# Tareas — Spec 070, «Por cobrar» con el reparto real

- [x] T1 `stats.service.js::getCreditBreakdown`: CTE `lineasPendientes` con lo que falta por servicio según el reparto, abonos sin repartir en proporción y `collected` por proveedor. `check:prisma` correcto (fragmento registrado en `FRAGMENTOS_PERMITIDOS`).
- [x] T2 `CreditBreakdownModal.tsx`: «Para la agencia» (TA + IVA), lista «Por proveedor» con lo cobrado y lo que falta, 6 a la vista y «Ver los N proveedores». `pnpm build` correcto.
- [x] T3 Suite con BD `test:credit-breakdown-api`.
- [x] T4 `test:credit-breakdown-api` y `test:estadisticas-api` pasan (usuario, 2026-12-07).
- [x] T5 Revisión en pantalla: comprobada por el usuario (2026-12-07).
