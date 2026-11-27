# Tareas — Spec 065

- [x] T1. Fusionar el commit `03d53d3` en `feat-bayrol` (catálogo, cotizaciones, documentos, botón en ventas).
- [x] T2. Migración única `20261126130000_documento_de_proveedor_en_paquetes`, aplicada en la base local (2026-11-26).
- [x] T3. `check:prisma` y `pnpm build` del frontend correctos.
- [x] T4. Actualizar `test:paquetes-proveedor` y los conteos de `test:aislamiento`.
- [x] T5. `test:paquetes-proveedor` y `test:aislamiento` en verde contra la base local (2026-11-26).
- [x] T8. Correcciones de la revisión del 2026-11-26 (spec.md, «Revisión»): conversión de cotización, ficha con los importes de la línea, limpieza al cambiar de paquete, validación de importes y proveedor por id.
- [x] T10. Formulario del catálogo por proveedor (spec.md, «Formulario del catálogo»): `SupplierPackageForm`, resumen del precio de venta, una sola barra de desplazamiento, recuadro de subida con formatos y límite, y «Crear <catálogo>» en el botón. `pnpm build` correcto (2026-11-27). `test:config-sections` vuelve a pasar: desde T1 fallaba al cargar `api/client.ts` (el selector de documento importa `api/index.ts`, que la prueba no simulaba).
- [x] T11. Código muerto de Configuración (2026-11-27): imports sin uso en `ConfigForms.tsx` y `Config.tsx`, y `addConfigItem`/`updateConfigItem`/`deleteConfigItem` de `DataContext` con sus tipos, que nadie usaba (`Config.tsx` guarda con `api/config` y recarga con `fetchConfig`); además `Sale`, `invalidateConfigCache` y `backgroundLoadingRef` sin uso en `DataContext`, y `getCurrentMonth` de `utils/formatters.ts`, que se quedó sin llamador. `pnpm build` y `test:config-sections` correctos.
- [x] T12. Detalle del paquete (spec.md, «Detalle del paquete»): `PackagePriceSummary` compartido con el formulario, IVA sumado y no «Incluido», documento como fila con su error dentro, `subtitle` en `Modal` y botones con `Button`. `pnpm build`, `test:config-sections` y `test:own-package-form` correctos (2026-11-27).
- [x] T13. El proveedor de un paquete por proveedor se guarda aunque no haya documento (spec.md, «El proveedor se guarda aunque no haya documento»): `paquete_proveedor`, `supplierId` en el esquema, detalle, lista y filtro. `check:prisma`, `pnpm build`, `test:config-sections` y `test:own-package-form` correctos; casos nuevos en `test:paquetes-proveedor`, en verde (T9).
- [x] T9. `test:paquetes-proveedor` con las pruebas nuevas de T8 y T13, en verde contra la base local (2026-11-27).
- [ ] T6. Revisión en pantalla: crear un paquete por proveedor con y sin documento, filtrarlo, cotizarlo y venderlo.
- [ ] T7. Aplicar la migración en producción, solo con orden expresa.
