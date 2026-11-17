# Tareas — Spec 044

Leyenda: `[x]` hecho · `[~]` hecho, con algo por confirmar · `[ ]` pendiente

**Estado (2026-11-16).** Cerrada. Implementación T1–T6 terminada y en commits; comprobaciones sin BD correctas; pruebas con BD (incluido el alcance `own`), revisión en navegador y envío real de correo hechas por el usuario. Queda solo aplicar en producción la migración `20261116120000_cruceros` (spec 042) al pasar a `main`.

## T1 · Documentación de 042 y 043 `[x]`

`spec.md` de la 042 pasa a `{ port, date }`; `plan.md` de la 043 describe `sendQuoteSchema` y que solo `viaEmail: true` manda correo.

## T2 · Renombre de archivos al inglés `[x]`

`voucher/secciones.js` → `sections.js`, `voucher/plantilla.js` y `quotes/plantilla.js` → `template.js`, `ventaProductos.js` → `saleProducts.js`, `CalendarioVuelos.tsx` → `FlightCalendar.tsx` (y el componente), con sus imports y los docs vivos. Sin cambios de comportamiento.

## T3 · Validación del crucero y adultos por defecto `[x]`

`EXTRAS.cruise` en `products.schema.js` (itinerario ≤ 30 paradas con fecha real, día o día y hora de Bogotá; noches 0–365, adultos 1–20, menores 0–20); `cruiseRow` exportada de `saleProducts.js` usa 2 adultos si no llega el dato y no convierte 0 en 1. Casos de esquema y de fila en `test:validaciones`.

## T4 · Calendario de cruceros `[x]`

`cruiseCalendarEvents` pura y probada (una parada = un evento; el día es la parte `AAAA-MM-DD` escrita, probado en UTC y en Bogotá); el voucher muestra la hora sin convertir; `TEMPLATE_VERSION` sube (voucher 7, cotización 4) para que ningún PDF guardado conserve el itinerario viejo; aviso si los cruceros no cargan; los cruceros cuentan en el límite de 3 por día.

## T5 · Correos: HTML escapado y bienvenida sin contraseña `[x]`

Las 6 plantillas salen a `utils/emailTemplates.js` con `escapeHtml`, cada una probada con datos con `<`, `&` y comillas; la bienvenida ya no lleva la contraseña (enfoque A).

## T6 · Cierre `[x]`

`backend/CLAUDE.md`, registros de 042/043/044 y todas las comprobaciones sin BD.

## Registro

| Fecha | Tarea | Qué pasó |
|---|---|---|
| 2026-11-16 | — | Spec escrita y aprobada tras la auditoría del merge de `feat-dario` en `feat-bayrol` (vía `/brainstorming`). Enfoque A para la bienvenida: correo sin contraseña, el usuario usa la que le dio su administrador o «¿Olvidaste tu contraseña?». Los tres bloqueantes (itinerario `port`/`date`, alcance `own`, días de Bogotá) y el envío de cotización sin medio = sin correo se corrigieron antes de esta spec y están en los registros de la 042 y la 043. |
| 2026-11-16 | — | Plan corregido tras una revisión externa (5 observaciones, todas verificadas). Decisiones del usuario: la fecha de parada acepta día o día y hora de Bogotá, siempre una fecha real; límites funcionales (noches 0–365, adultos 1–20, menores 0–20); las 6 plantillas de correo salen a `emailTemplates.js` para probarlas sin base. Destinatario y adjuntos no se prueban aquí porque no cambian. Se agregó la prueba de la fila guardada (`cruiseRow`). |
| 2026-11-16 | — | Segunda revisión del plan: se suben las versiones de las dos plantillas de PDF (la huella no incluye el código de `sections.js`, así que un PDF guardado seguiría mostrando el itinerario viejo) y se agrega T2, renombre al inglés de los 5 archivos de código que la spec toca. Decisiones del usuario: `tests/validaciones.js` y `pnpm test:validaciones` se quedan; dentro de cada archivo solo se renombra lo que se modifica. |
| 2026-11-16 | T1 | Documentación de 042/043 alineada con `port`/`date` y envío solo con `viaEmail: true`. |
| 2026-11-16 | T2 | Cinco archivos renombrados e imports/docs vigentes actualizados; módulos, voucher y Prisma comprobados. Se conserva el árbol actual y se usa este registro como ledger para preservar los cambios previos; sin commits ni subagentes según autorización. |
| 2026-11-16 | T3 | Pruebas primero: 26 fallos antes de implementar; después 211 comprobaciones y check:prisma correctos. Fechas y enteros limitados solo para cruceros; fila con dos adultos por defecto. Build de T2 correcto, con aviso de tamaño de chunks. |
| 2026-11-16 | T4 | RED→GREEN de eventos y versiones PDF; 232 comprobaciones correctas, voucher y Prisma correctos, build correcto. Calendario con aviso recuperable y límite combinado de tres. Sin revisión en navegador ni BD. |
| 2026-11-16 | T5 | RED→GREEN: 264 comprobaciones correctas. Seis plantillas puras escapadas, bienvenida sin contraseña; destinatarios, asuntos y adjuntos conservados. |
| 2026-11-16 | T6 | check:prisma correcto; test:validaciones 264 comprobaciones; test:voucher-plantilla correcto; test:reglas-espejo 785 comparaciones; build correcto (aviso de chunks > 500 kB). Sintaxis de 12 archivos, imports y diff --check correctos. Revisión propia sin subagentes; transporte conservado por comparación estática con el estado inicial. Sin BD, servidor, navegador, envíos reales ni migraciones. |
| 2026-11-16 | Ajuste aprobado | Según criterios explícitos del usuario: noches vacías y claves extra de paradas → 422; cantidades de texto con trim y solo dígitos; parser de fecha compartido en utils/fechas.js (traslado ya presente, conservado). Pruebas primero: 34 fallos; después 337 comprobaciones correctas, Prisma y voucher correctos. Omitir noches sigue válido. Sin BD, servidor ni envíos. |
| 2026-11-16 | Cierre | El usuario confirma hechas las pruebas que necesitaban permiso: suites con BD (alcance `own` del calendario de cruceros incluido), revisión en navegador y envío real de correo. Cambios en cuatro commits de `feat-bayrol`: auditoría y spec 044 (`367e82a`), CORS (`21d9c1d`), montaje local (`2c3420f`) y rango del dashboard (`e4dfb05`). Pendiente fuera de esta spec: la migración de cruceros en producción, que no se aplica sola (`render.yaml` solo corre `prisma generate`). |

## Decisiones de ejecución y límites

Se ejecutó en el árbol existente `feat-bayrol`, conservando los cambios previos; no se creó otro checkout ni se hicieron commits. Este registro sirve como ledger de las tareas. El helper nuevo se llama `integer` (en lugar de `entero`) para cumplir la regla de identificadores en inglés. Se respetaron las excepciones de nombres de pruebas y comandos. La revisión final fue propia: no se delegó a subagentes. No se verificó en ejecución el alcance `own`, la interfaz ni el envío real de correo.
