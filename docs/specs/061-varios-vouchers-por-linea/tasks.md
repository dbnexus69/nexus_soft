# Spec 061 — Tareas

- [x] T1. Migración `20261125130000_vouchers_de_linea` y modelo `vouchers_linea`: SQL comparado con `prisma migrate diff` sin conexión y `prisma validate` correcto (2026-11-25). Sin aplicar.
- [x] T2. Aplicada en local junto con la de la spec 060, `pnpm db:generate` y `pnpm check:prisma` sin problemas (2026-11-25, con permiso).
- [x] T3. Endpoints de vouchers por línea (subir, quitar, listar, bajar) y retiro de `GET /uploads/:fichero`.
- [x] T4. `aislamiento-api.js` y `vuelos-api.js` adaptados a los endpoints nuevos (sin ejecutar).
- [x] T5. Frontend: API, subida de todos los vouchers en el asistente, tope de 5 en Tours y Cruceros, `LineVouchers` en el detalle de la venta. `tsc` correcto (2026-11-25).
- [x] T6. Documentación viva sin `/uploads` ni `PUT …/voucher`.
- [x] T7. `pnpm test:aislamiento-api` (227 comprobaciones, con las de vouchers: tope de 5, quitar, sesión, agencia y alcance) y `pnpm test:vuelos-api` correctas contra la base local (2026-11-25).
- [x] T8. Revisión en el navegador por el usuario (2026-11-25). A raíz de ella, la lista se rotula «Vouchers de la reserva» y la ficha del paquete «Documento del proveedor (catálogo)», para no confundirlos.
- [ ] T9. Migración posterior, una vez desplegado el código de esta spec: borra `detalle_venta.voucher_url`, el disparador `detalle_venta_reflejar_voucher_url` y las funciones `app_reflejar_voucher_url` y `app_tipo_por_extension`.

## Auditoría (2026-11-25)

- [x] A2. Convivencia con el backend anterior tras aplicar la migración: el disparador temporal `detalle_venta_reflejar_voucher_url` refleja en `vouchers_linea` cada cambio de `voucher_url` (quita la fila del archivo reemplazado, que el código viejo borra, y agrega la nueva). Se retira en la T9. Verificado contra la base local con el rol `app_nexus` y la RLS, en una transacción deshecha: una subida del código viejo agrega la fila y un reemplazo quita la anterior y agrega la nueva con su tipo.
