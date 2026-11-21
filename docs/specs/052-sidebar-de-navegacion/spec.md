# 052 — Sidebar de navegación

Estado: completada (2026-11-21): `test:sidebar`, `tsc` y build de Vite correctos; confirmada en el navegador por el usuario.

Fecha: 2026-11-21. Origen: el usuario pide pasar la navegación de escritorio, hoy una barra horizontal flotante, a un sidebar moderno. De las tres propuestas de `propuestas/sidebar-nexus.html` elige primero la B, «Flotante», y pide corregir en el mismo trabajo los problemas encontrados en el flujo actual de navegación.

## Diseño elegido

Tras ver la B implementada, el usuario la descarta y pide la A, «Oscuro clásico», con «Actualizar» y el cambio de tema dentro del sidebar (la A de la propuesta los llevaba a una barra superior, que no se implementa).

Panel vertical oscuro (`bg-nav`) de borde a borde, pegado al lado izquierdo de la ventana y a toda su altura. De arriba abajo tiene el logo y el nombre de la agencia, la sección «Operación», la sección «Administración» (siempre visible, sin desplegable), un pie con «Actualizar» y el cambio de tema, y el perfil del usuario con su menú («Mi empresa» y «Cerrar sesión»). El enlace activo lleva fondo blanco translúcido, el icono en teal y una barra teal de 3 px pegada al borde del panel.

En escritorio el panel se contrae a un riel de 76 px con un botón en su borde. En el riel solo se ven los iconos, cada uno con tooltip al pasar el puntero o recibir foco, y la sección de Administración queda tras un separador. En móvil el mismo panel funciona como cajón que se abre desde un encabezado compacto con el botón de menú y el título de la pantalla.

## Sidebar claro en modo claro

Pedido por el usuario sobre la variante A: en modo claro el sidebar también cambia, como en la variante C («Claro integrado»): fondo blanco, borde derecho fino, texto oscuro y el énfasis en el teal de `highlight`. En modo oscuro se queda como estaba (`#0b0f19`, texto claro, teal claro). Esto sustituye a la regla anterior de `--nav-rgb`, que dejaba la barra oscura en los dos temas.

- Todo el color sale de tokens que cambian con el tema: `nav` (fondo), `nav-fg` (texto fuerte y base de los fondos de hover y activo), `nav-muted` (enlaces), `nav-subtle` (rótulos), `nav-line` (bordes) y `nav-accent` (énfasis).
- El rol del perfil y «Cerrar sesión» usan un tono más oscuro en claro (`amber-700`, `rose-600`) para no quedarse sin contraste sobre blanco.
- El logo de la casa solo se invierte en oscuro; en claro ya es oscuro sobre fondo claro.
- Los tooltips del riel siguen oscuros en los dos temas.
- Al pasar el puntero, cada opción toma un gris neutro y sólido, `nav-hover` (`#eef1f6` en claro, `#22242d` en oscuro), y el texto y el icono pasan a `nav-fg`, como el hover de la variante C que el usuario dio de referencia. Antes se probaron `nav-fg` al 5 % y un tinte teal con barra lateral; el usuario no los notaba y pidió este.

El logo y el nombre de la agencia, arriba del sidebar, llevan al Dashboard.

## Submenú de Configuración

Pedido por el usuario después de la variante A: «Configuración» es un menú desplegable con todos sus módulos (Tarjetas, Formas de pago, Tipos de documento, Aerolíneas, Proveedores, Aeropuertos, Equipaje y Paquetes). Decisión del usuario: se quitan las pestañas de la página de Configuración, y el submenú es el único selector de módulo.

- Cada módulo tiene su URL, `/config/<sección>`, con la misma sección que ya usa la API (`payment-methods`, `airlines`…). `/config` sola lleva al primer módulo.
- Los módulos del submenú salen de `CATALOGS` (`components/config/catalogs.tsx`), no de una lista aparte.
- Expandido, el botón despliega la lista debajo, con `aria-expanded`/`aria-controls`. Arranca abierto dentro de un módulo y plegado fuera de ellos.
- Cambiar de módulo descarta lo que estuviera abierto en el anterior (una eliminación, una edición, un detalle): cada módulo es un montaje propio.
- En el riel, el botón abre un panel flotante a la derecha, en un portal para que el desplazamiento del `<nav>` no lo recorte. Al abrirse, el foco entra en el primer módulo; se cierra con Escape (y el foco vuelve al botón), con un clic fuera, al sacar el foco del panel y al elegir un módulo. Su altura nunca pasa de la ventana: si no cabe, la lista se desplaza; y se cierra al redimensionar la ventana, porque sus límites se calculan al abrirlo.

## Problemas del flujo actual que se corrigen

1. **Estadísticas no tiene enlace en escritorio.** `/stats` solo se alcanza desde unas pestañas de `Header.tsx`, que `Layout.tsx` muestra solo en móvil. Decisión del usuario: Dashboard y Estadísticas pasan a ser pestañas de `PageHeader` dentro de la página, en todos los tamaños.
2. **Dos navegaciones en un componente.** `Sidebar.tsx` pinta un cajón `<aside>` para móvil y un `<header>` horizontal para escritorio, con los enlaces repetidos. Pasa a haber un solo `<aside>`.
3. **Desbordamiento de la barra horizontal** entre 768 y ~1280 px. Desaparece con la navegación vertical, que se desplaza si no cabe.
4. **Lógica de refresco duplicada.** `handleRefresh` está copiado en `Sidebar.tsx` y `Header.tsx`. Pasa a un solo hook.
5. **Menús sin teclado ni ARIA.** Los desplegables de Administración y perfil no tienen `aria-expanded` ni se cierran con Escape. Administración pasa a ser una sección siempre visible, sin nada que desplegar, y el menú de perfil se cierra con Escape y devuelve el foco a su botón.
6. **Estado muerto y colores fijos.** `isHovered` nunca cambia. Quedan `bg-[#0b0f19]` (dos veces en `Sidebar.tsx`) y `bg-[#0e1424]` (en `SidebarUserProfile.tsx`), aunque existe `bg-nav`.
7. **Títulos incompletos en móvil.** `pageTitles` de `Header.tsx` no tiene `/quotes`, `/companies`, `/empresa` ni `/stats`, que aparecen como «Nexus». Los títulos salen de la misma lista de enlaces que usa el sidebar.

## Criterios

1. Existe un solo `<aside>` de navegación. Sigue siendo `<aside>` porque `index.css` excluye `aside *` de las reglas globales del modo oscuro.
2. Los enlaces se filtran exactamente como hoy: `canView` por módulo, `canEdit('config')` para Configuración, y Agencias solo para el superadministrador cuando no está suplantando. El sidebar nunca decide por `isAdmin` (spec 025).
3. El enlace activo lleva `aria-current="page"`. Un submódulo cuenta como activo para su enlace (`/stats` activa Dashboard).
4. El estado contraído se recuerda en el navegador. Si `localStorage` falla, el panel arranca expandido sin error.
5. La sección de Administración se ve siempre que el usuario tenga al menos uno de sus enlaces; no hay que desplegarla.
6. En el riel cada icono tiene nombre accesible y tooltip visible con el puntero y con el foco. El tooltip no lo recorta el desplazamiento del panel.
7. El menú de perfil es un botón que despliega un panel (`aria-expanded`/`aria-controls`; no `role="menu"`, que exigiría navegación con flechas), se cierra con Escape y al pulsar fuera, y Escape devuelve el foco a su botón.
8. El cajón móvil se cierra con Escape, al pulsar el fondo y al navegar.
9. El contenido nunca queda debajo del panel: su margen izquierdo sigue el ancho expandido o contraído, con la misma transición.
10. El banner rojo de suplantación queda arriba del contenido. La confirmación de cierre de sesión usa el `ConfirmDialog` compartido y el avatar, el `Avatar` compartido; no se escribe a mano lo que ya existe en `components/ui`.
11. Dashboard y Estadísticas comparten un `PageHeader` con dos pestañas que cumplen su contrato (`role="tabpanel"`, `aria-labelledby` y foco). Cambiar de pestaña cambia la URL, así que la flecha atrás funciona.
12. Ningún color de la navegación queda escrito como hex: todo sale de los tokens de `index.css`/Tailwind.
13. Se respeta `prefers-reduced-motion` en el contraer/expandir y en el cajón.

## Fuera de alcance

- Cambiar permisos, rutas protegidas, endpoints o contratos de datos.
- El refresco de Cotizaciones, que hoy cae en `refreshData()` porque su lista vive en `useQuotes`. Se mantiene igual; si se quiere refrescar de verdad, será otra tarea.
- Rediseñar el contenido de Dashboard o Estadísticas. Solo se quita el encabezado propio de `StatsView`, que pasa a ser la descripción de su pestaña.

## Decisiones por defecto (a confirmar en la revisión)

- La fecha que hoy muestra el encabezado móvil desaparece. La barra de escritorio actual tampoco la muestra.
- En móvil, «Actualizar» y el tema viven en el pie del cajón, igual que en escritorio. El encabezado móvil queda con el menú y el título.
- El estado contraído se guarda por navegador, no por usuario ni agencia.
