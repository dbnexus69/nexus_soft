# Plan — Spec 064

## Principio

Quitar antes que añadir. Ninguna fase cambia comportamiento, datos, permisos ni la API: solo clases, textos visibles y animaciones. Donde un componente compartido resuelve algo, las pantallas lo usan en vez de repetir clases (como ya hacen `PageHeader`, `ListToolbar` y `DataTable`).

`docs/architecture/interfaz.md` ya dice que las modales van «sin degradados» (spec 006), pero `Modal.tsx` lleva hoy un degradado fijo en su cabecera. Esta spec vuelve a la regla y la amplía.

## Fase 1 — Base

- **`docs/architecture/interfaz.md`:** sección «Estilo» con las diez reglas de la spec y la cita a la 064.
- **`components/ui/Button.tsx`:** `primary` plano (`bg-primary hover:bg-primary-dark text-white`), sin degradado, sombra de color ni `hover:scale`/`active:scale`. `rounded-lg` en todas las variantes. `danger` y `success` sin sombra. `create` toma el aspecto de `primary` y conserva su tamaño (`h-11 w-56`).
- **`components/ui/Modal.tsx`:** cabecera en `bg-primary` plano, sin el `linear-gradient` en línea. `rounded-xl`, una sola sombra de elemento flotante, sin `backdrop-blur` en el velo. El botón de cerrar sin `hover:scale`. La entrada `animate-scale-in` pasa a un fundido corto de 150 ms (responde a la acción de abrir).
- **`Card.tsx` y `StatCard.tsx`:** `rounded-xl`, borde en vez de sombra. `StatCard` sin `shadow-gray-200`, que se ve mal en oscuro.
- **`components/ui/SectionHeading.tsx` (nuevo):** `<h3>` (o el nivel que se pida) con `text-sm font-semibold text-[var(--color-text-main)]`, icono opcional y descripción opcional debajo en `text-xs`. Sustituye a los 65 títulos en mayúsculas.
- **`index.css`:**
  - fuera las animaciones sin uso (`float`, `bounce-subtle`, `shake`) y las de adorno (`confetti`, `slow-zoom`, `pop-in`, `fade-in-up`);
  - las que quedan, sin rebote (`cubic-bezier` con sobrepaso);
  - `animate-fade-in` queda definida, pero su uso se retira fase por fase;
  - un bloque `@media (prefers-reduced-motion: reduce)` que apague las animaciones.
- **`pages/Login.tsx`:** título en color sólido, en vez de texto en degradado, y fondo sin `animate-slow-zoom`.
- **Confeti:** fuera de `Sales.tsx` y `ResponsibleParties.tsx`. El aviso de éxito que ya existe basta.

## Fase 2 — Asistente de venta (piloto)

- `NewSaleWizard.tsx`, `steps/Step1Client.tsx`, `Step2Products.tsx`, `Step3Payment.tsx` y `wizard/ProductFormsModal.tsx`.
- **Los 15 `forms/*.tsx`, más `FinancialSection`, `ClientInfoSection`, `ImagesField` y `VoucherField` (en `VoucherField.tsx`):**
  - títulos con `SectionHeading`;
  - paneles sin tinte, con borde, en `rounded-xl`;
  - campos en `rounded-lg`;
  - fuera los fundidos de entrada;
  - el degradado violeta de `PlanForm.tsx:576`, fuera;
  - rótulos en minúscula normal.
- **`Step2Products`:** la elección del tipo de servicio pasa de tarjetas con foto (`aspect-[4/3]`, `group-hover:scale-110`, velo en degradado) a una rejilla compacta de icono y nombre, con el seleccionado marcado por borde y fondo `highlight-soft`. Las fotos de `PRODUCT_MAP` dejan de usarse en el asistente; si nada más las usa, se borran.
- **Textos que leen las pruebas:** los mensajes de `wizard/validateStep.ts` que nombran campos («Nombre del Plan (máx 50 chars)») cambian a minúscula normal. Hay que revisar `backend/tests/sale-wizard.js`, que compila esa validación, por si compara textos.
- **Cierre:** revisión del usuario en pantalla (claro, oscuro, móvil). Si pide ajustes a las reglas, se cambian aquí y en `interfaz.md` antes de seguir.

## Fases 3 a 5 — Resto de pantallas

Mismo tratamiento, módulo a módulo:

- **3:** `SaleDetailContent`, `detail/*`, `SalePaymentsModal` (y su barra lateral azul de la línea 420), `credit/*`.
- **4:**
  - `pages/Sales.tsx`, `Quotes.tsx`, `Clients.tsx`, vuelos (`itineraries/*`), `CommissionAgents` y `components/commissions/*`, `Users` y `components/users/*`, `ResponsibleParties`, `Companies`, `Dashboard` y `components/dashboard/*`, `CompanyProfile`;
  - `utils/formatters.ts`, que devuelve clases con degradados violeta de estado.
- **5:** `pages/Config.tsx` y `components/config/*`; la animación con rebote de `Config.tsx`.

## Fase 6 — Iconos y restos

- Los 15 archivos con `react-icons/lu` y `react-icons/rx` pasan a `lucide-react` con el mismo nombre sin el prefijo `Lu`. Se quita `react-icons` de `package.json` y del lock.
- `index.html`: favicon y `<title>` según la respuesta del usuario (pregunta abierta de la spec).
- Barrido final de rótulos en Mayúscula Inicial.

## Fase 7 — Modo oscuro por tokens

- Tokens de superficie y texto ya existen en `index.css` (`--color-bg-card`, `--color-text-main`, `--color-text-muted`, `--color-border-main`). Se exponen en `tailwind.config.js` como colores semánticos: `surface`, `ink`, `ink-muted` y `line`.
- Las clases `bg-white`, `text-gray-*` y `border-gray-*` de las pantallas pasan a esos colores, módulo a módulo.
- Al final se retiran las reglas `.dark .bg-white:not(aside *)` y compañía, y los `!important` que ya no hagan falta. Los del selector de fechas (`react-tailwindcss-datepicker`) se quedan si no hay otra forma.
- Es la fase con más riesgo de romper el modo oscuro: se revisa en pantalla pantalla por pantalla.

## Comprobaciones por fase

- **Recuento:** el mismo de la spec, sobre los archivos tocados, que tiene que llegar a cero:

  ```bash
  rg -c 'uppercase tracking-|rounded-2xl|bg-gradient-|animate-fade-in|backdrop-blur|shadow-(xl|2xl)' <archivos>
  ```

- **Detector:** `.agents/skills/impeccable/scripts/impeccable detect --json frontend/src`, sin avisos nuevos.
- **Build:** `pnpm build` en `frontend/` con el tope de memoria de la regla del proyecto. Pedir permiso antes de subirlo.
- **Pruebas jsdom** de los componentes tocados, con `systemd-run` y `MemoryMax`:
  - `test:page-header`, `test:data-table` y `test:list-toolbar` (base y listados);
  - `test:sidebar`;
  - `test:config-sections` (fase 5);
  - `test:quotes-hook`;
  - `test:period-report` (dashboard).
- **Backend:** `pnpm test:sale-wizard` si cambian los textos de `validateStep.ts`.
- **Revisión del usuario en pantalla.** Requiere permiso para levantar los servidores si quiere que la haga yo.

## Riesgos

- **Pruebas jsdom que buscan por texto:** cambiar la Mayúscula Inicial de un rótulo puede romper una prueba que lo busque. Se corre la prueba de cada componente tocado.
- **Modo oscuro:** las reglas globales repintan `bg-white` y `text-gray-*`. Si un panel cambia de clase antes de la fase 7, hay que comprobarlo en oscuro.
- **El voucher PDF no se toca** (fuera de alcance), aunque comparte colores de marca.
