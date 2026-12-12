# frontend/CLAUDE.md

Se carga al trabajar dentro de `frontend/`; el `CLAUDE.md` raíz y `.claude/rules/` siguen aplicando. Aquí van solo las reglas que el código no impide romper. Cómo funciona cada pantalla y por qué: `docs/architecture/interfaz.md` (componentes, formularios, paneles, navegación), `overview.md` › Frontend (providers, API, cachés, permisos) y `cotizaciones-y-voucher.md` › En el frontend.

## Componentes compartidos: úsalos, no los dupliques

- Listados: `ui/ListToolbar` (búsqueda y filtros) + `ui/CreateButton` en sus `actions` (nunca en `PageHeader` ni con clases de tamaño propias) + `ui/DataTable` (filas por `children`, sin pasar el total; no recortes una página recibida).
- Encabezado: `ui/PageHeader`. Con pestañas, el contenido va en un panel con `id="<id>-panel"`, `role="tabpanel"`, `aria-labelledby` y `tabIndex={0}`.
- Panel lateral: solo `layout/RightPanel`; qué fila muestra y si edita, `layout/useDetailPanel.ts`. Editar es un modo del panel (barra fija, preguntar antes de descartar, campos bloqueados al guardar, cada edición aislada). Una venta se abre dentro del panel con «Volver» (`sales/SaleDetailContent`), nunca un diálogo sobre otro.
- Formularios de entidad: estado y campos en `X/XForm.tsx` (`useXForm`, `XFields`), compartidos por el panel y la modal de alta. Avatar con `ui/AvatarField`, opcional y solo enviado si hay uno. Acciones secundarias en `ui/RowActionsMenu`. Colores de marca con `empresa/BrandColorPicker`.
- Navegación: una pantalla nueva va en `layout/navigation.ts`, no en `Sidebar.tsx` ni `Header.tsx`; un catálogo nuevo, en `CATALOGS`.
- Dashboard: el rango se lee con `useDashboardRange()`, nunca con un selector propio.

## Datos y API

- Una sola instancia de axios (`api/client.ts`). Para una colección entera usa `api/fetchAll.ts`, nunca un `perPage` grande (el servidor trunca a 100 en silencio).
- Ver o editar parte del ítem completo (`GET /recurso/:id`), nunca de la fila del listado: la fila no trae todo (fotos firmadas, vuelo, hotel, documento, IVA) y guardar desde ella borra datos.
- Pasa al panel la fila de la lista o de `DataContext`, no la copia del clic. Los catálogos internos viven solo en `DataContext` (`data.config`); no crees otra copia.
- Hooks de listas: recargan con los últimos parámetros y descartan respuestas tardías (patrón de `useQuotes`, `useCommissions`, `usePeriodReport`).
- Permisos: lee siempre con `scopeOf`/`canView`/`canCreate`/`canEdit`/`canDelete` de `PermissionsContext`; nunca derives un permiso a mano ni uses `isAdmin` para mostrar u ocultar.
- Un hook cuyo error llega a un formulario relanza el error original (`throw err`), nunca `throw new Error(msg)`: el formulario lee `err.response.data.error.details` y el envoltorio lo pierde. Solo un error que acaba en un banner puede envolverse.
- `src/utils/datosPersona.ts` es una réplica a mano de `backend/src/utils/datosPersona.js`: cambia los dos a la vez.

## Trampas conocidas

- `<fieldset disabled>` no alcanza a `DatePicker` ni a `DateTimePicker` (abren en un portal): pásales también `disabled` con la misma condición.
- `DatePicker`/`DateTimePicker` abren el calendario desde una zona invisible de 32×32 posicionada por `getBoundingClientRect()`, medida al montar y en `resize`/`scroll` de ventana (fix 2026-12-09, ambos archivos: `TicketForm.tsx` y `forms/ticket/DateTimePicker.tsx`). Cualquier otro cambio de layout (un aviso que aparece, un tramo que se agrega o se quita) la deja flotando sobre la posición vieja y abre el calendario sobre lo que haya ahí ahora — bug real, reportado sobre «N° vuelo» en Tiquetería. Un `MutationObserver` del documento, coalescido al siguiente frame, la vuelve a medir ante cualquier cambio del DOM; `jsdom` (las pruebas) no tiene `MutationObserver`, así que está detrás de `typeof MutationObserver !== "undefined"`.
- Cotizar reutiliza los formularios de venta con `cotizando`, que solo envuelve campos en su sitio con `{!cotizando && (...)}`; nunca formularios paralelos. La única excepción es el paquete «Por proveedor» de `PlanForm.tsx`; no la repitas en otra categoría. `ImagesField` es lo único que se muestra solo al cotizar.
- Una categoría de servicio nueva necesita su `incluyeIva` (checkbox con `!== false`, tipo en `types/index.tsx`, `incluyeIva: true` en `wizardData.ts`); el IVA se suma por línea en `useSaleCalculations.ts`.
- En pruebas jsdom compara nodos con `assert.ok(a === b, mensaje)`, nunca con `assert.equal`: al fallar describe el árbol entero y puede agotar la memoria.
- Qué prueba corre para cada componente: `.claude/rules/testing.md`.
- **Pendiente de implementar** — spec 071 (diseño aprobado, nada de código todavía): saldo a favor del cliente. Toca `PaymentAllocationEditor.tsx` (va a admitir dejar algo sin repartir, con un aviso en vez de bloquear) y los tres sitios donde ya se cobra (asistente, `SalePaymentsModal.tsx`, `credit/CollectPaymentDialog.tsx`): un abono podrá salir de saldo de un cliente en vez de plata nueva. Lee `docs/specs/071-saldo-a-favor-del-cliente/` antes de tocar cualquiera de esos archivos.
