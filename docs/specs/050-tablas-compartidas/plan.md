# Plan — Tablas compartidas

1. Crear `frontend/src/components/ui/DataTable.tsx` como composición de la base `Table`, sus filas y celdas, `SortIcon` y `Pagination`.
2. Recibir columnas (`key`, `label`, `sortKey` y `align`), filas por `children`, cantidad de filas, carga, mensaje de vacío, ordenación y metadatos de página opcionales. El encabezado debe coincidir con las celdas de cada módulo.
3. Conservar `SalesTable`, `ClientTable` y `UserTable` como envoltorios de dominio, retirando su estructura duplicada. Integrar las tablas escritas directamente en páginas y la tabla de Cobros.
4. Trasladar carga, vacío y paginación al componente donde corresponda. Conservar el paginador de las fichas de Configuración.
5. Probar el componente y los permisos de los envoltorios con las dependencias ya instaladas, sin BD, servidor ni navegador. Comprobar el build del frontend.

Se elige composición de filas para conservar formatos y acciones existentes. No se introduce un motor de tablas, generación de filtros ni configuración de formularios.

## Ampliación elegida por el usuario

`ListToolbar` comparte el diseño final «Búsqueda al frente» en los siete módulos: título pequeño sobre el buscador a la izquierda, `CreateButton` a la derecha y filtros opcionales debajo. Búsqueda y filtros tienen fondo transparente y línea inferior fina persistente, con énfasis al recibir foco. La búsqueda mide 40 px de alto y el botón 224 × 44 px; en móvil se apilan. El módulo entrega `search` y sus filtros como composición; conserva peticiones, límites, limpieza y condiciones de permisos. `test:list-toolbar` verifica ese contrato sin servidor ni navegador.
