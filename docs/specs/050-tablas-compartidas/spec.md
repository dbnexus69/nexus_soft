# 050 — Tablas compartidas

Fecha: 2026-11-20. Origen: el usuario pide un componente común para las tablas, como `PageHeader` para los encabezados.

## Alcance

- Compartir la estructura, cabeceras, ordenación accesible, carga, vacío y paginación de las tablas de listado.
- Conservar en cada módulo sus columnas, filas, formatos, acciones, comprobaciones de permisos y obtención de datos.
- Integrar Ventas y Cobros, Clientes, Usuarios, Deudores, Cotizaciones, las tablas de Configuración y los pagos realizados a Comisionistas.
- Conservar los calendarios, listas de check-in, fichas, formularios, tablas de detalle y matriz de permisos: son vistas distintas de los listados que se unifican aquí.

## Criterios

1. Existe un solo `DataTable`, sin dependencias nuevas, que reutiliza `Table`, `SortIcon` y `Pagination`.
2. Durante una carga sin filas se muestran filas fantasma y no aparece a la vez el mensaje de vacío.
3. Durante una recarga con filas se conserva el contenido y se deshabilita la paginación.
4. El módulo entrega las filas que hay que pintar: `DataTable` no filtra, ordena, pagina ni calcula totales de negocio.
5. La ordenación usa botones nativos y `aria-sort`; el callback sigue perteneciendo al módulo.
6. Los controles y las filas desplegables existentes conservan sus condiciones y comportamiento.

No se modifican endpoints, permisos, contratos de datos ni servicios. La revisión visual necesita autorización para navegador y aplicación.

## Barra de herramientas aprobada

Tras comparar dos grupos de propuestas, el usuario eligió «Búsqueda protagonista». `ListToolbar` reúne título y acción de creación en la fila superior, búsqueda amplia subrayada debajo y filtros propios del módulo al final. Se aplica en Ventas, Cotizaciones, Clientes, Usuarios, Deudores, Comisionistas y Configuración. Se conserva `CreateButton` (224 × 44 px) y se respetan las vistas de Comisionistas que no tienen buscador. La búsqueda no incorpora peticiones ni esperas propias: conserva las del módulo, incluyendo la limpieza local/remota de Ventas y sus límites de texto.
