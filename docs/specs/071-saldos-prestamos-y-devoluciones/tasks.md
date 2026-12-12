# Tareas — Spec 071, saldos, préstamos entre ventas y devoluciones

Plan de implementación en `plan.md`, con el detalle de cada tarea. Ninguna tarea empezada. Requiere permiso expreso para migrar, levantar servicios o correr pruebas con BD, como siempre. Los commits solo si el usuario los pide.

- [ ] T1 Migración, esquema Prisma y funciones almacenadas de saldo y validación (`check:prisma`).
- [ ] T2 Pruebas de las funciones contra la base (`test:balances`: escenarios de la spec y los cinco puntos de Review Focus). **Con permiso.**
- [ ] T3 Envoltorios del backend sobre las funciones (`services/balances.js`).
- [ ] T4 Ingresos, devoluciones en efectivo y con saldo, anulaciones y reversión de devoluciones (`services/cashReceipts.js`).
- [ ] T5 Préstamos entre ventas y su reversión (`services/balanceLoans.js`).
- [ ] T6 Alta y cobro con ingreso y aplicación separados; `checkAllocations` a `suma <= monto`; quitar `DELETE` de abono.
- [ ] T7 Lectores de `pagos_venta` filtrados por `vigente`; endpoints, esquemas y rutas nuevos; esquemas en `test:balances`.
- [ ] T8 Pruebas con BD: `test:prestamos-api` nuevo, y ajustes de `test:revision-039` y `test:correccion-venta-api`. **Con permiso.**
- [ ] T9 Frontend: paneles de venta y cliente, diálogos de préstamo, devolución y reversión, adaptación de los tres sitios de cobro; `test:payment-allocation-rules` y `pnpm build`.
- [ ] T10 Verificación con permiso, revisión en pantalla y documentación viva. Producción solo con orden expresa.

## Registro

| Fecha | Qué pasó |
|---|---|
| 2026-12-11 | Diseño anterior («saldo a favor del cliente») aprobado por el usuario. Sin implementar. |
| 2026-12-12 | El usuario resolvió los huecos y aprobó el diseño nuevo («Listo»). La spec se reescribió en esta carpeta, que reemplaza el diseño anterior. Plan de implementación escrito en `plan.md` con las cuatro decisiones abiertas tomadas con la propuesta. Sin implementar. |
