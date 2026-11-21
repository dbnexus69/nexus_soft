# Tareas — Tablas compartidas

- [x] Componente `DataTable` sobre las piezas compartidas existentes.
- [x] Integrar Ventas, Cobros, Clientes, Usuarios, Deudores y Cotizaciones.
- [x] Integrar tablas de Configuración y pagos realizados a Comisionistas.
- [x] Pruebas de carga, vacío, recarga, ordenación, paginación y permisos de los envoltorios de Ventas, Clientes y Usuarios.
- [x] Build del frontend.
- [ ] Revisión visual y de interacción en navegador, pendiente de autorización.

## Verificación

2026-11-20: `pnpm test:data-table` y `pnpm build`, correctos. El build conserva el aviso de chunks mayores de 500 kB. No se ejecutaron servicios ni pruebas con BD. Hay otros cambios simultáneos de fechas en el árbol de trabajo que no forman parte de esta tarea.

- [x] `ListToolbar` con la propuesta «Búsqueda protagonista» elegida por el usuario, aplicada en los siete módulos.
- [x] `test:list-toolbar`: composición, escritura, límite de longitud, limpieza personalizada, foco y vista sin buscador.

- [x] Ajuste visual solicitado: probar «Superficie suave» en el componente compartido, con búsqueda de 40 px, texto e icono de 16 px, fondo tenue sin subrayado y botón de creación sin cambios. Pendiente revisión visual del usuario.

- [x] Prueba posterior solicitada: «Búsqueda al frente», con título y búsqueda agrupados a la izquierda, acción a la derecha, filtros debajo y diseño apilado en móvil. Se mantienen las medidas compactas y los callbacks.

- [x] Ajuste final solicitado: búsqueda y filtros con fondo transparente y línea inferior fina persistente, con énfasis al recibir foco. Se corrige la precedencia de los estilos globales del modo oscuro dentro de `ListToolbar`.

Verificación final: `pnpm test:data-table`, `pnpm test:list-toolbar`, `pnpm build` y `git diff --check`, correctos. Sigue pendiente la revisión visual en navegador; el build conserva el aviso de chunks mayores de 500 kB.

## Correcciones de la auditoría (2026-11-20)

- [x] Línea inferior de búsqueda y filtros en `accent-dark`: 3,89:1 en claro y 3,63:1 en oscuro sobre la tarjeta (antes 1,46:1 y 1,86:1 con `accent` al 40 %).
- [x] Foco de 2 px del color de énfasis en búsqueda y filtros; antes la regla de los filtros anulaba su anillo de foco.
- [x] Ventas vuelve a indicar el alcance del listado («Mis ventas» o «Todas las ventas») a partir de `scopeOf('sales', 'view')`.
- [x] `DataTable` cuenta sus filas en vez de recibir `rowCount`, y acepta `minWidth`: Cobros (46rem) y pagos realizados (750 px) conservan su ancho anterior.
- [x] Cada catálogo declara `createLabel`; los mensajes de vacío solo invitan a crear a quien puede hacerlo (Configuración y Cotizaciones).
- [x] Se retira la rama `headers`/`loading` de `Table`, `N_COLUMNAS` de los catálogos y los imports que dejó sin uso la integración; se recupera el comentario de la lista de pagos de Comisionistas.
- [x] Las propuestas visuales pasan de `work/` a `propuestas/` en esta carpeta.
- [x] Segunda revisión: Comisionistas solo invita a crear con `canCreate('commissions')`.
- [x] `catalogos.tsx` pasa a `catalogs.tsx` (`git mv`), con `CatalogDefinition` y `CATALOGS`, cuyas declaraciones se modificaron (regla de nombres de `AGENTS.md`).
- [x] `ListToolbar` devuelve el foco con `useRef`; `test:list-toolbar` lo monta en jsdom (nueva dependencia de desarrollo) y comprueba `document.activeElement`.
- [x] `engines.node` del frontend pasa a `^22.22.2`, el mínimo que exige jsdom 31; el backend sigue en `22.x`.
- [x] Verificación con la memoria limitada a 512 MB (`systemd-run`): `test:list-toolbar`, `test:data-table`, `test:page-header` y `tsc`, correctos. Vite no cabe en ese límite; con 1,5 GB, `pnpm build` completo, correcto (persiste el aviso de chunks mayores de 500 kB).
- [ ] Revisión visual en navegador, pendiente de autorización.
