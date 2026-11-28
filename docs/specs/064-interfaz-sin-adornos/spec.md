# Spec 064 — Interfaz sin adornos

**Estado: fases 1 y 2 implementadas y confirmadas en pantalla (2026-11-25); fases 3 a 7 pendientes.** · **Toca la base compartida:** no · **Relacionadas:** 006 (calendario y modales), 008 (accesibilidad), 050 (tabla de listados), 052 (navegación)

## Qué y por qué

El usuario quiere que la aplicación no parezca un frontend diseñado con IA. Una revisión con la skill `impeccable` (`critique`, 2026-11-25, en un solo contexto, leyendo el código y sin navegador) dio 26/40 en las heurísticas de Nielsen. Lo que delata el diseño generado no es la estructura, que es sólida, sino una capa de adornos por defecto repetida en toda la app.

| Rasgo | Casos (2026-11-25) |
|---|---|
| Títulos de sección en mayúsculas espaciadas (`uppercase tracking-widest`), casi siempre con icono | 65 |
| Cajas `rounded-2xl` | 68 |
| Fondos tintados al 5–10 % (`bg-accent/5`, `border-primary/10`…) | 49 |
| Fundidos de entrada sin acción del usuario (`animate-fade-in`) | 43 |
| Sombras grandes (`shadow-xl`, `shadow-2xl`) | 22 |
| Degradados (`bg-gradient-to-*`) | 12 |
| Desenfoque de fondo (`backdrop-blur`) | 8 |
| `text-accent` (`#8D99AE`, 2,9:1 sobre blanco) como color de texto | 90 |
| Archivos con `react-icons` además de `lucide-react` | 15 |
| Avisos del detector `impeccable detect` | 11 |

Además: el botón principal es un degradado que crece al pasar el puntero, la cabecera del modal lleva un degradado fijo en el código, el asistente elige el tipo de servicio con tarjetas de foto que se amplían, hay confeti al registrar, el favicon es un emoji de café (☕), los rótulos van en Mayúscula Inicial al estilo inglés y el modo oscuro se sostiene con 38 `!important`.

## Decisiones (con el usuario, 2026-11-25)

1. **Se conserva la identidad actual y solo se limpia.** Se mantienen la paleta (`#2B2D42`, `#8D99AE`, el teal `highlight` `#0F7B8A`) y las tipografías (Outfit en títulos, Plus Jakarta Sans en el cuerpo). Lo que se quita son los adornos. El detector marca Plus Jakarta Sans como tipografía sobreusada: se acepta por esta decisión.
2. **Entra todo lo encontrado, por fases.** Primero los componentes base y las reglas; luego cada módulo. Cada fase se revisa en pantalla antes de seguir.
3. **El primer módulo es el asistente de venta**, donde más se trabaja y más adornos hay.

## Las reglas (el contrato visual)

Se documentan en `docs/architecture/interfaz.md` y valen para todo código nuevo o tocado.

1. **Títulos de sección:** en minúscula normal del español («Información del paquete»), 14 px, semibold, en el color del texto. Sin icono, salvo que el icono identifique algo (el tipo de servicio). Nunca `uppercase tracking-*`.
2. **Contraste:** `text-accent` y `text-accent-dark` no se usan para texto de menos de 18 px: no llegan a 4,5:1. El acento queda para bordes, fondos e iconos de adorno.
3. **Superficies:** un panel es blanco (superficie del tema) con borde de 1 px `gray-border`. Sin fondos tintados de adorno. Como mucho dos niveles de caja: una caja dentro de otra, nunca tres.
4. **Radios:** controles (campo, botón, chip) `rounded-lg`; paneles, tarjetas y modales `rounded-xl`; `rounded-full` solo para insignias, avatares e interruptores. Fuera `rounded-2xl` y mayores.
5. **Sombras:** solo en lo que flota: modal, menú, desplegable, aviso. Dentro de la página, borde y no sombra.
6. **Sin degradados** en botones, cabeceras, paneles ni texto.
7. **Un botón principal:** plano en `primary`, `primary-dark` al pasar el puntero, sin escala ni sombra de color. La variante `create` lleva el mismo aspecto y conserva su tamaño (`frontend/CLAUDE.md`).
8. **Movimiento:** solo como respuesta a una acción (abrir, cerrar, desplegar, confirmar), de 200 ms como mucho, con salida suave y sin rebote. Nada entra con fundido por sí solo, nada crece al pasar el puntero y no hay confeti. `prefers-reduced-motion` lo apaga.
9. **Textos:** rótulos, botones y títulos en minúscula normal del español («Número de documento», «Subir vouchers»).
10. **Iconos:** solo `lucide-react`. Se retira `react-icons`; sus `Lu*` son los mismos dibujos de Lucide.

## Fases

1. **Base:** las reglas en `interfaz.md`; `Button`, `Modal`, `Card`, `StatCard` y un componente nuevo `SectionHeading`; limpieza de `index.css` (animaciones sin uso o de adorno); texto en degradado del login.
2. **Asistente de venta (piloto):** `NewSaleWizard`, los tres pasos, `ProductFormsModal`, los 15 formularios con `FinancialSection` y `VoucherField`. La elección del tipo de servicio pasa de tarjetas con foto a una rejilla compacta de icono y nombre. **Revisión del usuario en pantalla antes de seguir.**
3. **Detalle de venta y cobros:** `SaleDetailContent`, `detail/*`, `SalePaymentsModal`, crédito.
4. **Listados y demás pantallas:** Ventas, Cotizaciones, Clientes, Vuelos, Comisionistas, Usuarios, Responsables, Agencias, Dashboard, Mi empresa, Login.
5. **Configuración:** `Config.tsx`, `ConfigForms` y los formularios de catálogo. Adelantado en la spec 065 (2026-11-27): el paquete «Por proveedor» (`SupplierPackageForm`) ya sigue estas reglas, y el botón de crear de cada catálogo dice qué crea («Crear paquete»). El paquete «Propio» (`OwnPackageForm`) lo adelantó la spec 066 (2026-11-27). Falta el resto.
6. **Iconos y restos:** fuera `react-icons`, favicon y título reales, y los rótulos que queden en Mayúscula Inicial.
7. **Modo oscuro por tokens:** los colores pasan a tokens (fondo, superficie, texto, borde) y se retiran los `!important` que repintan clases de Tailwind.

## Preguntas abiertas

- **Favicon y título:** ¿cuál es el nombre que debe verse en la pestaña («DB Nexus», «Nexus Soft» u otro) y qué icono se usa? Bloquea solo la fase 6.

## Fuera de alcance

- Cambiar la paleta o las tipografías (decisión 1).
- El voucher PDF y su plantilla (spec 011): tiene su propio diseño por agencia.
- Atajos de teclado y otros cambios de flujo que señaló la revisión (heurística 7): otra spec si se quieren.

## Cómo se comprobaría

- Al cerrar cada fase, en los archivos de esa fase: cero `uppercase tracking-*`, `rounded-2xl`, `bg-gradient-*`, `animate-fade-in` y `text-accent` en texto pequeño. Al final, en todo `frontend/src`.
- `impeccable detect --json frontend/src` sin avisos, salvo `overused-font` (aceptado por la decisión 1).
- `pnpm build` y las pruebas jsdom de los componentes tocados.
- Revisión del usuario en pantalla al cerrar cada fase, en tema claro y oscuro, en escritorio y en móvil.
