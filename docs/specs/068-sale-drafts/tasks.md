# Tareas — Spec 068, borradores de venta

- [x] T1 Migración `20261205120000_sale_drafts` y modelo `sale_drafts` en `schema.prisma`.
- [x] T2 Backend `services/saleDrafts/` (repositorio, resumen, reglas, servicio, consumo), controlador, esquema y rutas.
- [x] T3 `createSale` consume el borrador con `draftId` en su transacción.
- [x] T4 Suite sin BD `test:sale-drafts` y suite con BD `test:sale-drafts-api`.
- [x] T5 Frontend: API, copia local por borrador (`saleDraftStorage.ts`, sustituye a `borradoresVenta.ts`), pestaña «Borradores», «Guardar borrador» en el asistente.
- [x] T6 Suite `test:sale-draft-storage` (pasa) y `pnpm build` (pasa).
- [x] T7 Documentación: esta spec, `docs/architecture/ventas.md`, `backend/CLAUDE.md`, `.claude/rules/testing.md` y los README de pruebas.
- [x] T8 Migración aplicada en local y `pnpm db:generate` (2026-12-05).
- [x] T9 `test:sale-drafts-api`, `test:aislamiento` y `test:revision-039` pasan (2026-12-05). `test:sale-drafts-api` comparaba el formulario como texto y JSONB reordena las claves: ahora compara el contenido. `test:aislamiento` sube a 74 las claves ajenas compuestas esperadas (`sale_drafts`→usuario).
- [x] T11 Mejoras tras la primera revisión (2026-12-05): «Guardar borrador» cierra el asistente y abre la pestaña; deshabilitado con motivo al suplantar; estado «Lista para registrar»/«Incompleto» (migración `20261205130000_sale_drafts_ready`, columna `is_ready`) con «Registrar venta» desde la pestaña y «Continuar» en «Pago»; el cuerpo de la venta sale de `wizard/buildSalePayload.ts` en las dos vías; panel de la pestaña según la spec 064; títulos en minúscula normal («Nueva venta», «Completar borrador» también en la barra de pasos); pie del asistente con salto de línea. Crítica de diseño `/impeccable` (dos evaluaciones aisladas, solo código, sin navegador): 23/40; el detector no encontró nada.
- [x] T12 `20261205130000_sale_drafts_ready` aplicada en local, `pnpm db:generate` y `test:sale-drafts-api` pasa con las comprobaciones de la marca de listo (2026-12-05).
- [x] T10 Revisión en pantalla: comprobada por el usuario (2026-12-05). De ella salió que el menú `⋯` de la tabla quedaba recortado dentro de la fila: `ui/RowActionsMenu.tsx` lo pinta ahora fuera de la tabla, fijo junto al botón.
- [x] T13 Migraciones en producción (2026-12-05, por orden del usuario): `pnpm db:migrate:produ` aplicó `20261205120000_sale_drafts` y `20261205130000_sale_drafts_ready`, las dos únicas pendientes. Comprobado después: RLS habilitada y forzada con su política, `INSERT` para `app_nexus`, sin acceso para `anon` y la columna `is_ready`. `migrate status` sigue mostrando migraciones de otras ramas que solo están en producción (spec 058, T de producción; spec 060, `NOTA.md`); no se tocaron.
