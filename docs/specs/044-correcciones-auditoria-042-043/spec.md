# 044 — Correcciones de la auditoría de cruceros y correo (specs 042 y 043)

Estado: completada (2026-11-16: suites con BD, revisión en navegador y envío real de correo confirmados por el usuario; migración de cruceros en producción, confirmada el 2026-11-20) · 2026-11-16 · origen: auditoría del merge de `feat-dario` en `feat-bayrol`.

## Por qué

La auditoría del merge que trajo cruceros (042) y el envío real de correo (043) dejó, además de los tres bloqueantes ya corregidos (itinerario `port`/`date`, alcance `own` del calendario, días de Bogotá) y del envío de cotización sin medio = sin correo, una lista de fallos menores y uno de seguridad: el correo de bienvenida manda la contraseña del usuario en texto plano. Esta spec junta esas correcciones para hacerlas en un solo paso, sin ampliar el alcance de las funcionalidades.

## Objetivos

1. **Documentación al día.** `042-cruceros/spec.md` dice `{ puerto, fecha }` (decisión 3 y tabla de columnas) y debe decir `{ port, date }`, con `date` como día `AAAA-MM-DD`. `043-correo-transaccional/plan.md` describe `viaEmail` con default `true` y `!== false`; debe describir `sendQuoteSchema` y que solo `true` manda correo.
2. **Validación del crucero en el servidor.** Entrada `cruise` en `EXTRAS` de `backend/src/schemas/products.schema.js` (aplica a venta y, relajada, a cotización): `itinerary` lista de hasta 30 paradas `{ port, date }` (`port` texto de hasta 120 caracteres; `date` un día real `AAAA-MM-DD` o un día y hora `AAAA-MM-DDTHH:mm[:ss]` que se entiende siempre como hora de Bogotá, sin zona ni desfase; las dos opcionales por parada, como hoy en el formulario); `nights` entero 0–365, `adultsCount` entero 1–20, `childrenCount` entero 0–20, también cuando llegan como texto. Una fecha inexistente (30 de febrero, mes 13, 25:00) o con zona (`Z`, `-05:00`) se rechaza. Un dato fuera de regla da 422 con el campo (`cruiseData.0.itinerary.2.date`), nunca un 500 ni un valor inventado.
3. **Adultos.** Por defecto 2 en el formulario (`INITIAL_CRUISE`, ya lo es) y en el servidor cuando no llega el dato (`ventaProductos.js`). El default de la columna (`1`) no se toca: `ventaProductos.js` siempre escribe el valor, así que cambiarlo exigiría una migración sin efecto real. Mínimo 1: un camarote necesita un adulto responsable. `ventaProductos.js` deja de convertir 0 en 1 en silencio (lo rechaza la validación).
4. **Calendario de Itinerarios.** El día de una parada es su parte `AAAA-MM-DD` tal cual (sea día o día y hora de Bogotá), nunca una conversión con la zona del servidor. Si la carga de cruceros falla, se muestra un aviso discreto («No se pudieron cargar los cruceros de este mes») y los vuelos se ven igual; ya no se oculta. Los cruceros cuentan dentro del límite de 3 elementos por día y del botón «+N más». Un crucero con una sola parada aparece una vez (como embarque), no dos el mismo día.
5. **HTML de los correos escapado.** El HTML de las 6 plantillas (voucher, cotización, bienvenida de usuario, aviso de cambio de contraseña, código de recuperación y aviso de check-in) sale de su servicio a funciones puras en un archivo nuevo, `backend/src/utils/emailTemplates.js`, junto con `escapeHtml`, que se aplica a cada dato que entra en el HTML. Así cada plantilla se prueba sin base. El asunto es texto plano y no se escapa. Destinatario y adjuntos no cambian en esta spec y no se prueban aquí.
6. **Sin contraseña en el correo de bienvenida (enfoque A).** La plantilla de `users.service.js::createUser` deja de incluir `data.password`. Dice que la cuenta está lista, con el correo de acceso, y que entre con la contraseña que le dio su administrador o, si no la tiene, con «¿Olvidaste tu contraseña?» en el inicio de sesión.

7. **PDF guardados al día.** Los vouchers y PDF de cotización se reutilizan por una huella que incluye la versión de la plantilla pero no el código que formatea las secciones. Como cambia cómo se pinta el itinerario (ya cambió con la corrección `port`/`date` y vuelve a cambiar con la hora de la parada), se sube la versión de las dos plantillas para que ningún PDF guardado siga mostrando el itinerario viejo.
8. **Nombres en inglés en lo que se toca.** Los 5 archivos de código con nombre en español que esta spec modifica se renombran: `voucher/secciones.js` → `voucher/sections.js`, `voucher/plantilla.js` → `voucher/template.js`, `quotes/plantilla.js` → `quotes/template.js`, `ventaProductos.js` → `saleProducts.js` y `CalendarioVuelos.tsx` → `FlightCalendar.tsx`, con sus imports y los docs vivos (`CLAUDE.md`, `.claude/rules`, `README.md`). Dentro de ellos solo se renombran los identificadores que esta spec modifica (p. ej. `PLANTILLA_VERSION` → `TEMPLATE_VERSION`, el componente `CalendarioVuelos` → `FlightCalendar`), no el resto del archivo. `tests/validaciones.js` y el comando `pnpm test:validaciones` se quedan como están (los usan la CI, las reglas y el equipo). Los registros históricos de otras specs no se reescriben.

## Ajustes acordados tras la implementación

Las noches siguen siendo opcionales: omitir `nights` conserva `null` al guardar; enviar `null`, una cadena vacía o solo espacios devuelve 422, tanto en venta como en cotización. El cero explícito sigue siendo válido. Las paradas aceptan exclusivamente `port` y `date`; cualquier clave adicional devuelve 422. Las cantidades recibidas como texto se recortan con `trim` y deben contener solo dígitos, respetando los límites existentes: `' 02 '` es válido; `'1e1'`, `'2.0'`, `'+2'` y `'1 0'` no. Los vacíos de adultos y menores conservan sus valores por defecto. `parseCruiseStopDate` reside en `backend/src/utils/fechas.js`; esquema, calendario y voucher la importan desde esa utilidad.

## No objetivos

- No cambia cómo se crea un usuario ni el formulario de usuarios: el administrador sigue escribiendo la contraseña.
- No se rehace el envío de correo ni se cambia Resend.
- No se tocan las otras categorías de producto ni su validación.
- No se aplica ninguna migración en producción como parte de esta spec.

## Anti-objetivos

- Que un correo deje de enviarse o cambie de destinatario por el escape.
- Que una venta o cotización válida de hoy empiece a dar 422 (por ejemplo, una parada sin fecha mientras se arma la cotización).
- Que el calendario deje de mostrar los vuelos porque fallaron los cruceros.

## Enfoques considerados (contraseña en el correo)

- **A. Correo sin contraseña** — elegido. Solo cambia el texto de una plantilla y reutiliza el flujo de recuperación que ya existe.
- **B. El usuario define su contraseña desde el correo.** Más seguro (nadie más la conoce), pero cambia el formulario, la obligatoriedad de la contraseña, la duración del código y la cuenta de usuarios activos (spec 029). Queda como mejora posible.
- **C. Obligar a cambiarla al primer ingreso.** Descartado: la contraseña seguiría viajando por correo.

## Restricciones

- La migración `20261116120000_cruceros` no está en producción y se despliega junto con el código; ya se aplicó en una base de desarrollo, así que no se edita (regla de checksums). Esta spec no necesita migración.
- Identificadores nuevos en inglés; los que se toquen en español se renombran con sus referencias.
- Paradas: el formulario guarda `{ port, date }`; la validación no debe exigir campos que el formulario deja vacíos al cotizar.

## Decisiones del constructor (mías, revisables)

- 30 paradas como máximo: holgado para cualquier crucero real y acota el JSON.
- `port` hasta 120 caracteres, como `origin`/`destination` en `SOBRE`.
- El voucher muestra el día de la parada y, si trae hora, la hora tal como se escribió (sin convertir).
- La regla de fecha de parada es propia del crucero; no cambia la validación de fechas de las otras categorías.
- El aviso del calendario usa el mismo estilo que el error de vuelos, en tono informativo.

## Verificación prevista

Sin BD: `pnpm check:prisma`, `pnpm test:validaciones` (se le agregan casos de crucero), `pnpm test:voucher-plantilla`, `pnpm build`. Con BD y permiso: `pnpm test:vuelos-api` o una prueba nueva del calendario de cruceros con alcance `own`.
