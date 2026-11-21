# Tareas — Sidebar de navegación

- [x] T1. `navigation.ts`: enlaces, `getVisibleLinks`, `getPageTitle`, `isLinkActive`.
- [x] T2. `useRefreshCurrentPage` con la lógica de refresco, retirada de `Sidebar.tsx` y `Header.tsx`.
- [x] T3. `Layout.tsx`: estado contraído persistente, margen del contenido, Escape en el cajón, renombre de identificadores en español.
- [x] T4. `Sidebar.tsx`: un solo `<aside>` de borde a borde y contraíble, sección Administración siempre visible, pie con herramientas, cierre de sesión con `ConfirmDialog`, sin hex ni estado muerto.
- [x] T4b. `SidebarLink.tsx`: enlace común para los dos grupos, el riel y el cajón.
- [x] T5. `RailTooltip.tsx` en portal para el riel.
- [x] T6. `SidebarUserProfile.tsx`: `Avatar` compartido y menú de perfil accesible (Escape, clic fuera, foco devuelto).
- [x] T7. `Header.tsx` reducido a encabezado móvil con títulos de `getPageTitle`.
- [x] T8. `DashboardLayout.tsx` con pestañas Resumen/Estadísticas en `PageHeader`; ruta anidada en `App.tsx`; encabezado de `StatsView` retirado.
- [x] T9. `tests/sidebar.cjs` y script `test:sidebar`.
- [x] T10. `pnpm test:sidebar`, `tsc` y `pnpm build` correctos. `test:page-header` no hace falta: `PageHeader` no cambió.
- [x] T11. Documentos vivos: `interfaz.md`, `frontend/CLAUDE.md` e índice de specs.
- [ ] T12. Revisión visual en navegador (escritorio, riel, móvil, claro/oscuro, suplantación), pendiente de autorización.

## Verificación

2026-11-21: `test:sidebar` y `tsc -p .` correctos, ambos con la memoria limitada a 512 MB (`systemd-run`). No se levantó la app ni el navegador. Decisiones tomadas al implementar: el énfasis sobre la barra es un token nuevo, `nav-accent` (el teal claro en los dos temas, porque el teal del tema claro no se lee sobre la barra oscura); el menú de perfil es un panel desplegable y no `role="menu"`; el cajón móvil queda `inert` cerrado, recibe el foco al abrirse y lo devuelve al cerrarse; `useMediaQuery` decide escritorio o móvil para que el estado contraído no afecte al cajón.

## Cambio a la variante A (2026-11-21)

El usuario descarta el estilo flotante tras verlo y pide la A, «Oscuro clásico», conservando «Actualizar» y el tema en el sidebar.

- [x] `Sidebar.tsx`: panel de borde a borde (sin margen, esquinas ni sombra en escritorio); Administración como sección siempre visible; se retiran el desplegable, su estado guardado (`nexus.sidebar.adminOpen`) y el efecto que lo abría.
- [x] `SidebarLink.tsx`: activo con fondo `white/8`, icono `nav-accent` y barra de 3 px en el borde del panel.
- [x] `Layout.tsx`: el contenido deja libre `16rem` expandido y `4.75rem` en el riel.
- [x] La carpeta pasa de `052-sidebar-flotante` a `052-sidebar-de-navegacion`.

Verificación: `tsc -p .` y `test:sidebar` correctos con la memoria limitada a 512 MB. Siguen pendientes el build de Vite y la revisión en navegador.

## Submenú de Configuración (2026-11-21)

- [x] `navigation.ts`: `CONFIG_SECTIONS` sale de `CATALOGS`; Configuración lleva `children`; `getPageTitle` usa el primer tramo de la ruta.
- [x] `SidebarSubmenu.tsx`: lista desplegable en expandido y panel flotante en el riel. `SidebarLink` exporta `sidebarItemClass` para que las dos filas se vean iguales. `RailTooltip` acepta `isDisabled` para no tapar el panel abierto.
- [x] `App.tsx`: `/config/:section`, y `/config` redirige al primer módulo. `useRefreshCurrentPage` refresca la configuración en cualquier `/config/…`.
- [x] `Config.tsx`: el módulo sale de la URL (`useParams`), sin pestañas; al cambiar de módulo se vacía la búsqueda.
- [x] `test:sidebar`: módulos iguales a `CATALOGS`, título, activo, despliegue expandido y panel del riel (portal, foco, Escape, elegir).

Verificación: `tsc -p .` y `test:sidebar` correctos con la memoria limitada a 512 MB. Siguen pendientes el build de Vite y la revisión en navegador.

## Build (2026-11-21)

`pnpm build` correcto con `MemoryMax=1536M` y `--max-old-space-size=1280`, autorizado por el usuario; persiste el aviso de chunks mayores de 500 kB. El CSS generado contiene todas las clases nuevas: el token `nav-accent`, la barra del activo (`before:-left-3`, `before:bg-nav-accent`), la del módulo activo del submenú, `!border-white/15` del avatar (con `!important`), `min-w-10`, `z-[60]` y los anchos y márgenes del riel (`md:w-[4.75rem]`, `md:pl-[4.75rem]`, `md:pl-64`).

## Sidebar claro en modo claro (2026-11-21)

- [x] Tokens `nav`, `nav-fg`, `nav-muted`, `nav-subtle`, `nav-line` y `nav-accent` en `index.css` (claro y oscuro) y en `tailwind.config.js`. Ya estaban definidos en el árbol de trabajo al empezar esta tarea; se usaron tal cual.
- [x] `Sidebar.tsx`, `SidebarLink.tsx`, `SidebarSubmenu.tsx` y `SidebarUserProfile.tsx` sin colores fijos de tema oscuro (`text-white`, `slate-*`, `white/*`): todo pasa por los tokens. Rol en `amber-700`/`amber-400`, «Cerrar sesión» en `rose-600`/`rose-400`, sombras suaves en claro, logo de la casa con `dark:invert`.
- [x] `RailTooltip.tsx`: tooltip `slate-900` con texto blanco en los dos temas.

Verificación: `tsc -p .` y `test:sidebar` correctos con 512 MB. Tailwind (CLI solo, sin Vite, 512 MB) genera todas las clases nuevas. Contraste sobre blanco: `nav-muted` 7,6:1, `nav-subtle` 4,8:1, `nav-accent` 4,9:1, `amber-700` 5:1. No se repitió el build de Vite; revisión en navegador pendiente.

## Hover visible (2026-11-21)

- [x] `sidebarItemClass` añade `group` y el hover teal; `sidebarIconClass` pone el icono en teal con `group-hover`. Lo usan `SidebarLink` y el botón de `SidebarSubmenu`.
- [x] El mismo hover en los módulos del submenú, el botón y el enlace del perfil, Actualizar, el tema y el botón de cerrar del cajón. Actualizar desactivado no cambia con el puntero.

Verificación: `tsc` y `test:sidebar` correctos con 512 MB; Tailwind genera las clases nuevas. Fondo del hover frente al panel: 1,14:1 en claro (antes ~1,04:1) y 1,26:1 en oscuro; texto sobre el hover 11,8:1 y 15,2:1; icono teal 4,4:1 y 6,5:1.

## Hover más marcado (2026-11-21)

El usuario no notaba el hover en ningún tema. Las reglas se generaban bien y ninguna regla global las pisaba; se refuerza igualmente.

- [x] Tinte `nav-accent` al 15 % en claro y al 20 % en oscuro en todas las opciones, el perfil y los botones del pie.
- [x] En los enlaces y en Configuración asoma con el puntero la barra lateral del activo al 60 %, con transición de opacidad (sin ella si se piden movimientos reducidos).

Verificación: `tsc` y `test:sidebar` correctos con 512 MB; Tailwind genera `hover:bg-nav-accent/15`, `dark:hover:bg-nav-accent/20` y `hover:before:opacity-60`. Fondo del hover frente al panel: 1,23:1 en claro y 1,4:1 en oscuro (un `hover:bg-slate-100` sobre blanco da 1,1:1); texto 11:1 y 13,7:1; icono 4,1:1 y 5,8:1. El `dist/` de las 11:38 es anterior a los cambios de hover: quien mire la app con `pnpm preview` o un build ve la versión vieja.

## Hover de la variante C (2026-11-21)

El usuario pasa como referencia el hover de la variante C de la propuesta: fondo gris neutro y sólido, texto e icono en el color fuerte, sin teal ni barra.

- [x] Token `nav-hover` (`238 241 246` en claro, `34 36 45` en oscuro, los mismos de la propuesta) en `index.css` y `tailwind.config.js`.
- [x] Todas las opciones, los módulos de Configuración, el perfil, «Mi empresa» y los botones del pie usan `hover:bg-nav-hover hover:text-nav-fg`. Se retiran el tinte teal, la barra lateral con el puntero y el icono teal con `group-hover`; el activo no cambia.

Verificación: `tsc` y `test:sidebar` correctos con 512 MB; Tailwind genera `hover:bg-nav-hover`. Fondo del hover frente al panel: 1,13:1 en claro y 1,24:1 en oscuro; texto 11,9:1 y 15,5:1.

## Logo que lleva al Dashboard (2026-11-21)

- [x] `Sidebar.tsx`: el logo y el nombre de la agencia son un `Link` a `/` con `aria-label` «Ir al Dashboard de <agencia>», hover `nav-hover` y foco visible; en el riel lleva tooltip «Ir al Dashboard» y en el cajón móvil lo cierra al navegar. Las imágenes pasan a `alt=""` porque el nombre del enlace ya las describe.

Verificación: `tsc` y `test:sidebar` correctos con 512 MB.

## Correcciones de la revisión (2026-11-21)

- [x] P1: una eliminación o edición abierta sobrevivía al cambio de `/config/:section` y se confirmaba contra el catálogo nuevo con el id del anterior (p. ej. `deleteConfigItem('paymentMethods', 7)` tras pedir borrar la tarjeta 7). `Config` monta ahora `ConfigCatalog` con `key={section}`, así que cada módulo empieza con su estado limpio. `test:config-sections` lo reproduce en jsdom con la API y los contextos simulados; falla sin la corrección.
- [x] P2: en una ventana baja (móvil en horizontal) el panel del riel podía salirse por abajo. `SidebarSubmenu` limita su altura a la ventana (12 px de margen) y desplaza la lista (`overflow-y-auto`, `overscroll-contain`). `test:sidebar` lo comprueba con una ventana de 360 px; falla sin la corrección.

- [x] P2, segunda revisión: la posición y la altura máxima se calculaban solo al abrir, así que al reducir la ventana con el panel abierto podía volver a salirse (360 → 240 px mantenía `maxHeight: 336px`). El panel se cierra ahora con `resize` y, si el foco estaba dentro, vuelve al botón. `test:sidebar` lo cubre; falla sin la corrección.

Verificación: `tsc`, `test:sidebar` y `test:config-sections` correctos con 512 MB; Tailwind genera `overscroll-contain`. No se repitió el build de Vite.

## Iconos de los módulos (2026-11-21)

El usuario eligió un icono por módulo entre cinco candidatos de Lucide (`propuestas/iconos-sidebar.html`, con los trazos de la versión 1.31.0 instalada, sin dependencias nuevas).

- [x] `navigation.ts`: Dashboard `ChartPie`, Ventas `Receipt`, Cotizaciones `FilePenLine`, Clientes `BookUser`, Vuelos `Earth`, Comisionistas `Handshake`, Usuarios `UserCog`, Configuración `Settings`; Agencias (`Building2`) y Deudores (`HandCoins`) sin cambio.
- [x] Encabezados alineados a petición del usuario: `getLinkIcon(ruta)` en `navigation.ts` da el icono del módulo, y los `PageHeader` de Dashboard, Ventas, Cotizaciones, Clientes, Vuelos, Comisionistas, Usuarios, Deudores y Configuración lo usan, así que sidebar y encabezado no pueden separarse. Se retiran los imports de iconos que quedaron sin uso. `test:sidebar` comprueba que cada enlace da su propio icono.

Verificación: `tsc` y `test:sidebar` correctos con 512 MB.
