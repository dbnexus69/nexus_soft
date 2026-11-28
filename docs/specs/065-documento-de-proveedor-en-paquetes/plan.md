# Plan — Spec 065

1. Aplicar el commit `03d53d3` de `feat-dario` sin confirmar (`git cherry-pick -n`) y resolver los conflictos con estos criterios: catálogo y cotizaciones de Darío; ventas de esta rama, más el botón del documento y la precarga del dinero.
2. Juntar las dos migraciones de Darío en una posterior a la 063 y aplicarla en la base local.
3. Actualizar `test:paquetes-proveedor` (documentos, documento opcional, filtro por proveedor) y los conteos de `test:aislamiento` (+3 claves compuestas, +1 disparador de número).
4. Comprobar con `check:prisma` y el build del frontend; las suites con BD y la revisión en pantalla, con permiso.
5. Actualizar `backend/CLAUDE.md`, `frontend/CLAUDE.md`, los documentos vivos de ventas y cotizaciones, `testing.md` y el índice de specs.
