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

El diseño final es «Búsqueda al frente»: título pequeño sobre el buscador a la izquierda, acción de creación a la derecha y filtros opcionales debajo. En móvil los bloques se apilan. Tras probar «Búsqueda protagonista» y «Superficie suave», el usuario pidió fondo transparente y línea inferior fina persistente tanto en la búsqueda como en los filtros; la línea cambia al color de énfasis al recibir foco. Los estilos quedan limitados al componente, incluida la corrección del fondo impuesto por las reglas globales del modo oscuro.

Se aplica en Ventas, Cotizaciones, Clientes, Usuarios, Deudores, Comisionistas y Configuración. La búsqueda mide 40 px de alto, con texto e icono de 16 px. `CreateButton` mide 224 × 44 px, con texto blanco e icono común, y respeta el espacio disponible en móvil. En Ventas el título es «Lista de ventas», sin «(Todas)». Las acciones usan lenguaje natural y respetan el género de «Nuevo/Nueva».

Cada módulo conserva sus filtros, permisos, peticiones y esperas, incluyendo la limpieza local/remota de Ventas y los límites de texto. Las vistas de Comisionistas sin buscador siguen admitidas. Las pruebas y el build están comprobados; queda pendiente la revisión visual en navegador.
