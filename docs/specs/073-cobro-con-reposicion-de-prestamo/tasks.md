# Tareas — Spec 073, cobro con reposición automática de un préstamo recibido

- [x] T1 `registerPayment`: tope combinado (`pendiente + recibidoPrestamoPendiente`) cuando hay algo que reponer; `isTotal` lo cubre también.
- [x] T2 `registerPayment`: tras repartir el abono, reponer el resto contra los préstamos recibidos vigentes de la venta, del más antiguo al más nuevo, con `registrarDevolucion({ fuente: 'efectivo' })`.
- [x] T3 La respuesta de `registerPayment` suma lo usado para reponer y sobre qué préstamo(s) (`loanRepayment: { amount, loans: [{ prestamoId, monto }] }`, `null` si no reponió nada).
- [x] T4 Frontend: `SalePaymentsModal.tsx` y `credit/CollectPaymentDialog.tsx` muestran el tope combinado y el aviso de cuánto repuso el préstamo. `SalePaymentsModal.tsx` también necesitó que `canAddPayment` deje de exigir `remainingBalance > 0` cuando hay un préstamo pendiente: si no, con la venta ya paga en lo suyo la sección de abono desaparecía y no quedaba forma de cobrar solo la reposición.
- [x] T5 Pruebas: casos 42-45 en `tests/prestamos-api.js` (reposición parcial, reposición total con «saldar todo», tope rechazado con 400 sin escribir nada, dos préstamos recibidos repuestos del más antiguo al más nuevo). `pnpm build` del frontend. Las 45 comprobaciones pasan, sin regresión en `test:revision-039`, `test:correccion-venta-api`, `test:aislamiento` (84/84) y `test:aislamiento-api`.
- [ ] T6 Revisión en pantalla (necesita permiso para levantar los servidores y el navegador; pendiente de pedirlo).

## Hallazgo sin resolver, fuera de esta spec

`ventasCartera.js` filtra `WHERE NOT liquidada` (sus propios servicios ya pagados del todo) para listar los créditos de un cliente. Una venta que quedó en `prestamo` con sus propios servicios ya cubiertos (el escenario exacto que esta spec resuelve) nunca aparece ahí, aunque siga debiendo la reposición — no se puede llegar a ella desde Cartera con `CollectPaymentDialog`, solo desde «Abonos» en Ventas (que si la muestra, con el fix de `canAddPayment` de T4). Es una decisión de diseño de Cartera (créditos propios de la venta, no préstamos) más que un bug de esta spec, así que no se tocó — decidir si corresponde cambiarlo queda para quien lo pida.
