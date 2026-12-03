# Interfaz

Documento vivo: describe las reglas transversales de la interfaz que siguen vigentes. Las reglas de cada pantalla están en el documento de su área. Cada regla cita la spec de donde sale. Separación definida en la [spec 049](../specs/049-documentos-vivos/spec.md).

Fuentes: specs [006](../specs/006-calendario-y-modales/spec.md), [008](../specs/008-accesibilidad-ui/spec.md), [010](../specs/010-calidad-y-rendimiento/spec.md), [035](../specs/035-sesion-en-el-navegador/spec.md), [050](../specs/050-tablas-compartidas/spec.md) y [052](../specs/052-sidebar-de-navegacion/spec.md), [053](../specs/053-informe-del-periodo/spec.md), [058](../specs/058-notificaciones/spec.md) y [064](../specs/064-interfaz-sin-adornos/spec.md). Para diseñar o revisar pantallas se usa la skill `ui-ux-pro-max` (ver `CLAUDE.md`).

## Estilo

- La interfaz tiene siempre los mismos colores en todas las agencias; solo cambian el nombre y el logo. Los colores de la agencia van al voucher (001).
- Las modales usan tarjetas planas con una franja de color, sin degradados ni iconos gigantes de fondo (006). La franja es `primary` en claro y `slate-800` en oscuro, donde `primary` es un gris claro que no sostiene texto blanco (064).
- El pie de una modal agrupa los botones por lo que hacen y, si no caben, pasan a una segunda línea en lugar de salirse (006).
- El modo oscuro se resuelve de forma global en `index.css`. En superficies claras, el texto gris secundario es como mínimo `-500`, y el tamaño mínimo de texto es 12 px (`text-xs`) (010 T9).
- Las tablas tienen ancho mínimo y desplazamiento horizontal en móvil (010 T11).

### Sin adornos (064)

La interfaz no debe parecer generada: se conservan la paleta y las tipografías (Outfit en títulos, Plus Jakarta Sans en el cuerpo) y se quitan los adornos por defecto. Estas reglas valen para todo código nuevo o tocado; la spec 064 retira los casos existentes por fases.

1. **Títulos de sección:** en minúscula normal del español («Información del paquete»), 14 px, semibold, en el color del texto, con `SectionHeading` (`components/ui/SectionHeading.tsx`). Sin icono, salvo que identifique algo (el tipo de servicio). Nunca `uppercase tracking-*`.
2. **Contraste:** `text-accent` y `text-accent-dark` no se usan para texto de menos de 18 px, porque no llegan a 4,5:1. El acento queda para bordes, fondos e iconos de adorno. El texto secundario usa `slate-500` (claro) y `slate-400` (oscuro).
3. **Superficies:** un panel es blanco (superficie del tema) con borde de 1 px `gray-border`, sin fondos tintados de adorno. Como mucho dos niveles de caja: una caja dentro de otra, nunca tres.
4. **Radios:** controles (campo, botón, chip) `rounded-lg`; paneles, tarjetas y modales `rounded-xl`; `rounded-full` solo para insignias, avatares e interruptores. Nada de `rounded-2xl` ni mayores.
5. **Sombras:** solo en lo que flota (modal, menú, desplegable, aviso). Dentro de la página, borde y no sombra; `Card` no lleva sombra.
6. **Sin degradados** en botones, cabeceras, paneles ni texto.
7. **Un botón principal:** `Button` `primary` es plano (`primary`, `primary-dark` al pasar el puntero; `slate-700` en oscuro), sin escala ni sombra de color. `create` tiene el mismo aspecto y conserva su tamaño.
8. **Movimiento:** solo como respuesta a una acción (abrir, cerrar, desplegar, confirmar), de 200 ms como mucho, con salida suave y sin rebote. Nada entra con fundido por sí solo, nada crece al pasar el puntero y no hay confeti. `prefers-reduced-motion` lo apaga (`index.css`).
9. **Textos:** rótulos, botones y títulos en minúscula normal del español («Número de documento», «Subir vouchers»), no en Mayúscula Inicial.
10. **Iconos:** solo `lucide-react`.

## Accesibilidad e interacción

- Cada campo anuncia qué es y su error, cada botón tiene nombre (también los de solo icono), el foco del teclado se ve y quien pide «reducir movimiento» no recibe animaciones (008).
- Una acción que solo aparece al pasar el puntero o con el foco (`opacity-0 group-hover:opacity-100`) se ve siempre en pantallas sin puntero (`[@media(hover:none)]:opacity-100`): en una tablet no hay «pasar por encima» (067).
- Una confirmación de borrado nombra lo que se borra, no su id, y no repite lo que el servidor ya impide (el 409 sale en la propia modal) (067).
- No se usan `alert()` ni `window.prompt()`: los errores y las preguntas van en la propia app (avisos o modales). Los avisos de error duran 10 s (010 T4).

## Componentes compartidos

- `FormField` marca un campo obligatorio con `required`: un asterisco tras la etiqueta, oculto al lector de pantalla, y `aria-required` en el control conectado (o «(obligatorio)» para el lector si el hijo es un envoltorio). Solo se marca lo obligatorio, nunca lo opcional (066).
- `SegmentedControl` elige una opción entre pocas como un grupo de radios: borde `gray-border` y la elegida en `highlight-soft`, sin tinte por opción. Lo usan el tipo de paquete de la venta, el origen del paquete y Aéreo/Terrestre del catálogo (066).
- Los calendarios de fecha (`DatePicker`, `DateTimePicker`) se dibujan en un portal, para que el scroll de una modal no los recorte, y abren hacia el lado con más espacio. Una dirección forzada (`popoverDirection`) se respeta (006, 042 T9).
- `DateTimePicker` tiene campos separados de día y hora (048; ver [fechas](fechas.md)).

- `DataTable` comparte cabeceras, ordenación accesible, carga, vacío y paginación. Cada módulo conserva sus filas, columnas, acciones, permisos y consultas; el componente no filtra, ordena ni recorta datos, y cuenta las filas que recibe para decidir entre carga y vacío (050).
- `ListToolbar` coloca el título pequeño sobre el buscador a la izquierda, la creación a la derecha y los filtros debajo; en móvil se apilan. La búsqueda mide 40 px de alto, con texto e icono de 16 px. Búsqueda y filtros usan fondo transparente y línea inferior fina persistente con contraste de al menos 3:1; con foco, la línea pasa a 2 px del color de énfasis, también en modo oscuro (050).
- `CreateButton` unifica las acciones «Nuevo/Nueva»: 224 × 44 px, limitado al espacio disponible, texto blanco e icono común. Se usa en Ventas, Cotizaciones, Clientes, Comisionistas, Usuarios, Deudores y Configuración, dentro de `ListToolbar` y respetando los permisos del módulo (050).
- `RightPanel` (`components/layout/RightPanel.tsx`) es el panel lateral derecho de la aplicación, el espejo del sidebar: mide 480 px y va a toda la altura; desde `xl` (1280 px) empuja el contenido, cabecera incluida, en vez de taparlo, y más estrecho se superpone (a 1024 px, con el sidebar abierto, a la página le quedaban unos 290 px; 2026-11-27). `Layout` lo pinta y reserva su ancho (`xl:pr-[30rem]`); una pantalla solo pone `<RightPanel open label="…">` y su contenido se monta con un portal, así que conserva el estado y el teclado de la pantalla. Quien lo abre gestiona Escape y el foco al cerrar. Lo usa el detalle del día del calendario de vuelos.

## Navegación

- La navegación es un único `<aside>` (`Sidebar.tsx`): en escritorio es un panel de borde a borde que se contrae a un riel de iconos con tooltip; en móvil es un cajón que abre el encabezado. Sigue al tema: blanco con texto oscuro en claro y `#0b0f19` con texto claro en oscuro, y todo su color sale de los tokens `nav`, `nav-fg`, `nav-muted`, `nav-subtle`, `nav-line` y `nav-accent` de `index.css`. Sigue siendo `<aside>` porque las reglas globales del modo oscuro excluyen `aside *` y no deben repintarlo. Los tooltips del riel son oscuros en los dos temas (052).
- Los enlaces, quién los ve y el título de cada pantalla salen de `navigation.ts`; las reglas de visibilidad son las mismas que las guardas de ruta, nunca `isAdmin` (025, 052). Estadísticas es una pestaña del Dashboard (`/stats`) y marca Dashboard como activo (052).
- El estado contraído se recuerda por navegador; Administración es una sección siempre visible.
- El Dashboard tiene un solo rango de fechas, en su encabezado, que filtra Resumen y Estadísticas (`useDashboardRange`). Estadísticas es el informe del periodo: cuatro cifras frente al periodo anterior («los mismos días», calculado por el servidor) y rankings de asesores, clientes y métodos de pago en tablas y barras de un solo color (053).
- Hay una barra superior en los dos tamaños (`Header.tsx`). En móvil lleva el menú, el título y la campana; en escritorio, solo la campana a la derecha, y no se pinta si el usuario no ve itinerarios ni ventas. Cambia lo decidido en la spec 052, que dejó el escritorio sin barra (058, propuesta C, elegida por el usuario).
- La campana de avisos (`NotificationBell.tsx`) cuenta los check-ins críticos y los créditos vencidos o por vencer; el contador es rojo si hay un crédito vencido, «99+» desde 100 y no se pinta en 0. Su nombre accesible es «Avisos: N pendientes» y un cambio se anuncia con `role="status"`. El panel no es modal: Escape, un clic fuera o seguir un enlace lo cierran y devuelven el foco. Un fallo conserva lo último cargado y ofrece «Reintentar» (058).
- La campana se lee al entrar, al abrir el panel, al volver a la pestaña y cada 5 minutos con la pestaña visible. Las dos últimas son automáticas y no renuevan la sesión, igual que el refresco del dashboard cada 5 minutos (ver [multitenencia y permisos](multitenencia-y-permisos.md)) (058).
- La matriz de permisos por rol (`PermissionsGrid.tsx`) tiñe la opción de alcance elegida según lo que concede: «Todas» en teal sólido, «Propias» con contorno teal y «Ninguna» neutra, siempre con icono y texto. Las acciones sí/no son interruptores, los módulos se agrupan en Operación y Administración (lo no listado cae en «Otros») con el icono del sidebar, y una acción que no existe deja la celda en blanco (059).
- Configuración es un submenú desplegable con sus módulos, que salen de `CATALOGS`; cada módulo tiene su URL (`/config/<sección>`) y la página ya no tiene pestañas. En el riel, el submenú es un panel flotante (052). El menú de perfil y el cajón se cierran con Escape y devuelven el foco (052).


- Cada pantalla se carga al entrar en ella (`React.lazy` con `Suspense`), y la imagen del login va en WebP (010 T3). El asistente de venta ya no usa fotos: elige el servicio en una rejilla de icono y nombre (064).
- Las imágenes que se pintan cumplen la CSP: del propio sitio, `data:`, DiceBear o Supabase (035).
