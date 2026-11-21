# Plan — Sidebar de navegación

Los identificadores nuevos van en inglés. Los que están en español en el código que se modifica se renombran con todas sus referencias (p. ej. `salirSuplantacion` en `Layout.tsx`). No se añaden dependencias.

## Componentes

Se reutilizan los compartidos que ya existen y solo se crean los que evitan repetir marcado:

| Componente | Origen | Uso |
|---|---|---|
| `PageHeader` | existente (`components/ui`) | Pestañas Resumen/Estadísticas (paso 8). |
| `Avatar` | existente (`components/ui`) | Avatar del perfil en el pie y en el menú (paso 6). Sustituye al avatar escrito a mano con `getInitials`/`getAvatarGradient`, y, si la foto no carga, vuelve a las iniciales. |
| `ConfirmDialog` | existente (`components/ui`) | Confirmación de cierre de sesión (paso 4). Sustituye a la combinación a mano de `Modal` + dos `Button`, y su `busy` cubre el estado «Cerrando sesión…». |
| `SidebarLink` | nuevo (`components/layout`) | Cada enlace del panel, en los dos grupos, en el riel y en el cajón (paso 4b). |
| `RailTooltip` | nuevo (`components/layout`) | Etiqueta de los iconos del riel (paso 5). |
| `SidebarUserProfile` | existente, reescrito | Perfil con menú (paso 6). |
| `DashboardLayout` | nuevo (`pages`) | Ruta de diseño con las pestañas (paso 8). |

## 1. Fuente única de la navegación

Nuevo `frontend/src/components/layout/navigation.ts`:

- `MAIN_LINKS` y `ADMIN_LINKS` con `to`, `icon`, `label` y `permission`, movidos de `Sidebar.tsx`.
- `getVisibleLinks({ canView, canEdit, role, impersonating })`: devuelve los dos grupos ya filtrados con las reglas actuales (Configuración con `canEdit`, Agencias solo para superadmin sin suplantar). Es lógica pura, sin contextos, para poder probarla.
- `getPageTitle(pathname)`: títulos de todas las rutas de `App.tsx`, incluidas `/quotes`, `/companies`, `/empresa` y `/stats`. Sustituye a `pageTitles`.
- `isLinkActive(link, pathname)`: `/stats` cuenta como Dashboard.

## 2. Hook de refresco

Nuevo `frontend/src/hooks/useRefreshCurrentPage.ts`, con la lógica de `handleRefresh` que hoy está copiada en `Sidebar.tsx` y `Header.tsx`. Devuelve `{ refresh, isRefreshing }`, conserva el retardo visual de 500 ms y el mismo reparto por ruta.

## 3. Estado del panel en `Layout.tsx`

`Layout.tsx` guarda `isCollapsed` (leído y escrito en `localStorage` con try/catch) e `isMobileOpen`, y se los pasa a `Sidebar`. El contenido pasa de `md:pt-24` a un margen izquierdo que depende del ancho: `md:pl-64` expandido y `md:pl-[4.75rem]` contraído, con `transition-[padding]` y `motion-reduce:transition-none`. El banner de suplantación y el encabezado móvil quedan arriba del contenido. Escape cierra el cajón móvil.

## 4. `Sidebar.tsx` reescrito

- Un solo `<aside aria-label="Navegación principal">`. En móvil: `fixed inset-y-0 left-0 w-72` con `-translate-x-full` cuando está cerrado. En `md:` siempre visible, de borde a borde y a toda la altura, con `md:w-64` o `md:w-[4.75rem]` (variante A).
- Cabecera con `marca.logoUrl`/`marca.nombre`, conservando el `invert` solo para el logo de la casa. En móvil, botón de cerrar.
- `<nav>` con desplazamiento vertical: grupo «Operación» y grupo «Administración». Administración es una sección siempre visible con su rótulo; en el riel, un separador.
- Cada enlace es un `SidebarLink` (paso 4b).
- Pie con `useRefreshCurrentPage`, el cambio de tema y `SidebarUserProfile`.
- Botón de borde para contraer/expandir, con `aria-label` y `aria-expanded`, solo en `md:`.
- La confirmación de cierre de sesión pasa a `ConfirmDialog` con `variant="danger"`, `busy={isLoggingOut}`, `confirmLabel="Cerrar sesión"` y un texto que dice qué pasa («Se cerrará tu sesión en este navegador»), no un «¿Estás seguro?», como pide el propio componente.
- Se retiran `isHovered`, `isExpanded`, el desplegable de Administración, el `<header>` horizontal, la modal hecha a mano y los hex `#0b0f19`.

## 4b. `SidebarLink`

Nuevo `frontend/src/components/layout/SidebarLink.tsx`. Recibe `link`, `isCollapsed` y `onNavigate`. Pinta un `Link` con `aria-current="page"` calculado por `isLinkActive`, y las clases de activo de la variante A (fondo, icono teal y barra lateral), el icono y la etiqueta. Contraído, la etiqueta pasa a `sr-only` y el enlace va envuelto en `RailTooltip`. Así los estilos de activo, el nombre accesible y el tooltip se definen una sola vez. No es `NavLink` porque `/stats` tiene que activar Dashboard.

## 5. Tooltip del riel

Nuevo `frontend/src/components/layout/RailTooltip.tsx`. Envuelve un enlace o botón del riel y, al pasar el puntero o recibir foco, pinta la etiqueta en un portal con `position: fixed` calculada con `getBoundingClientRect`, para que el desplazamiento del `<nav>` no la recorte. La etiqueta también queda como texto `sr-only` dentro del enlace, así que el nombre accesible no depende del tooltip.

## 6. `SidebarUserProfile.tsx` con menú

`Avatar` (`src={perfil.avatar}`, `name={perfil.nombre}`), nombre corto y rol, que abren un menú hacia arriba (hacia la derecha en el riel) con «Mi empresa» y «Cerrar sesión». Lleva `aria-haspopup="menu"` y `aria-expanded`, se cierra con Escape (devolviendo el foco con `useRef`) y con un clic fuera (`mousedown` en `document`). «Cerrar sesión» sigue abriendo la modal de confirmación que vive en `Sidebar.tsx`. `bg-[#0e1424]` pasa a un tono derivado de `bg-nav` (`bg-white/[0.03]`). `Avatar` trae `border-gray-200` en la imagen; sobre el fondo oscuro se le pasa un borde translúcido por `className`, y si las dos clases chocan se comprueba en el build qué regla gana antes de tocar el componente compartido.

## 7. `Header.tsx` solo como encabezado móvil

Queda con el botón de menú y `marca.nombre / getPageTitle(pathname)`. Pierde su copia de `handleRefresh`, los botones de refresco y tema, la fecha y las pestañas Dashboard/Estadísticas.

## 8. Pestañas de Dashboard y Estadísticas

Nuevo `frontend/src/pages/DashboardLayout.tsx`: ruta de diseño en `App.tsx` que agrupa `index` (Dashboard) y `stats` (StatsView). Pinta un `PageHeader` con `id="dashboard"` y dos pestañas, «Resumen» y «Estadísticas», cuyo `onSelect` navega. `activeTab` sale de la URL, y el `<Outlet />` va en el panel `id="dashboard-panel"` con el contrato de `PageHeader`. Se quita el bloque de encabezado de `StatsView.tsx`; su descripción pasa al `PageHeader`.

## 9. Pruebas sin servidor ni BD

Nuevo `frontend/tests/sidebar.cjs` (`pnpm test:sidebar`), con el mismo montaje que `page-header.cjs`:

- `getVisibleLinks`: admin, perfil sin administración, Configuración con ver pero sin editar, superadmin con y sin suplantación.
- `getPageTitle` cubre todas las rutas de `App.tsx`, e `isLinkActive` marca Dashboard en `/stats`.
- `SidebarLink` con `MemoryRouter`: `aria-current="page"` en la ruta activa y nombre accesible igual en expandido y contraído.
- `SidebarUserProfile` en jsdom: `aria-expanded`, Escape que cierra y devuelve el foco, clic fuera. Los nodos se comparan con `assert.ok(a === b)`, nunca con `assert.equal`.

Comprobación final: `pnpm test:sidebar`, `pnpm test:page-header` y `pnpm build`, con la memoria limitada mediante `systemd-run`. La revisión visual en navegador necesita permiso expreso.

## 10. Documentación

- `docs/architecture/interfaz.md`: regla de la navegación (un `<aside>`, riel, permisos, tooltips), citando la 052.
- `frontend/CLAUDE.md`: párrafo corto sobre `navigation.ts` como fuente única de enlaces y títulos, y sobre `useRefreshCurrentPage`.
- `docs/specs/README.md`: estado de la 052.
