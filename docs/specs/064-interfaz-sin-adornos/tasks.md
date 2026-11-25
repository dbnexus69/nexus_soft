# Tareas — Spec 064

- [x] **T1 Reglas.** Sección «Estilo» de `docs/architecture/interfaz.md` con las diez reglas de la spec (subsección «Sin adornos (064)»).
- [x] **T2 Componentes base.** `Button` plano y sin escala; `Modal` sin degradado ni desenfoque; `Card` con borde; `SectionHeading` nuevo. `StatCard` se borró en vez de rediseñarse: se importaba en Ventas, Usuarios y Deudores pero no se pintaba en ningún sitio. En oscuro, `primary` es `#8D99AE` y no sostiene texto blanco: el botón principal y la franja de la modal pasan a `slate-700`/`slate-800`, como ya hacía `create`.
- [x] **T3 `index.css` y adornos sueltos.** Animaciones sin uso o de adorno fuera, sin rebote, `prefers-reduced-motion` (ya existía); login sin texto en degradado ni zoom; fuera el confeti. `animate-scale-in` pasa a `animate-modal-in` (150 ms); el desplegable de `Combobox` deja de entrar con fundido.
- [x] **T4 Asistente de venta.** Pasos, `ProductFormsModal`, los 15 formularios y sus secciones compartidas; rejilla compacta para elegir el servicio; rótulos en minúscula normal (también los mensajes de `validateStep.ts` y las etiquetas de `SALE_PRODUCTS`; los `value` guardados no cambian); `test:sale-wizard` al día y en verde. Las cuatro fotos del asistente y `PRODUCT_IMAGES` se borraron. La barra lateral del asistente deja el falso logo «DB NEXUS» y dice «Nueva venta» (el nombre real queda para la pregunta abierta de la fase 6). De paso: el contador de servicios por tipo solo funcionaba en Tiquetería y la cabecera de `ProductFormsModal` mostraba el id en inglés («insurance»); ahora usan los datos correctos. Tras la revisión de contraste: `success` pasa a emerald-700 (emerald-600 daba 3,8:1), el contador de la rejilla lleva texto oscuro en el tema oscuro (blanco sobre #3FB8C7 daba 2,4:1) y el indicador móvil de pasos baja a 200 ms.
- [x] **T5 Revisión del piloto** (usuario, en pantalla): claro, oscuro y móvil. Ajustar las reglas si hace falta antes de seguir. Confirmado por el usuario el 2026-11-25, tras corregir dos fallos de contraste y una transición de 300 ms (nota de la T4).
- [ ] **T6 Detalle de venta y cobros.**
- [ ] **T7 Listados, dashboard y demás pantallas**, con `utils/formatters.ts`.
- [ ] **T8 Configuración.**
- [ ] **T9 Iconos y restos.** Solo `lucide-react`; favicon y título (pregunta abierta); barrido de rótulos.
- [ ] **T10 Modo oscuro por tokens.** Colores semánticos en Tailwind, pantallas migradas y fuera los `!important` globales.
- [ ] **T11 Cierre.** Recuento a cero en `frontend/src`; `impeccable detect` solo con `overused-font`; `pnpm build` y pruebas jsdom; índice de specs y documentos vivos al día.
- [ ] **T12 Revisión final** (usuario, en pantalla).
