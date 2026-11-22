# Plan — Spec 058

## Enfoque

Los avisos no se guardan: se derivan al leer, como el panel «Requiere atención» (`stats.service.js::getAttention`) y el estado «crítico» de los check-ins (`flights.service.js::predCritico`). Guardarlos exigiría un cron y quedarían desincronizados entre pasadas, la misma razón por la que hoy «crítico» no está almacenado. Lo único que se guarda es la configuración de la agencia.

## Base de datos

Migración `2026112X_avisos_de_la_agencia` en `empresas`:

- `aviso_checkin_horas INT NOT NULL DEFAULT 48 CHECK (aviso_checkin_horas BETWEEN 1 AND 168)`
- `aviso_credito_dias INT NOT NULL DEFAULT 3 CHECK (aviso_credito_dias BETWEEN 0 AND 60)`

Revisar que el disparador `app_empresa_solo_perfil` deje a la agencia editarlas (solo bloquea columnas reservadas, como pasó con `voucher_imagen_con_datos` en la 057). Revisar con `EXPLAIN` que existan índices útiles para `tramos_vuelo (checkin_status, salida)` y `ventas (fecha_vence_credito)`; si la consulta hace un barrido completo, agregar el índice en la misma migración. Aplicar en local con permiso; en producción, al pasar `feat-bayrol` a `main`.

## Backend

1. **Ventana de la agencia en un solo lugar.** Una función `agencyWindows()` (en `companyProfile.service.js` o un `utils/avisos.js` pequeño) lee las dos columnas de la empresa del contexto. `predCritico(ahora)` pasa a `criticalPredicate(ahora, horas)` y `HORAS_CRITICAS` deja de ser constante; `GET /flights/checkins?status=critico`, `vuelosDePlan` y `getAttention` reciben las horas de la agencia (S3).
2. **Servicio `notifications.service.js`** con `getNotifications({ scopes, user })`:
   - `checkins`: reutiliza el filtro de `getAttention` (tramos + vuelos de paquete) con la ventana de la agencia; devuelve conteo y hasta 10 filas (venta, cliente, ruta, salida, pasajeros), ordenadas por salida.
   - `credits`: una consulta SQL como la de créditos vencidos de `getAttention`, con dos grupos (`overdue` y `dueSoon`), conteo, importe y hasta 10 filas (venta, número de la agencia, cliente, saldo, vencimiento), ordenadas por vencimiento.
   - Las consultas se lanzan con `Promise.all` dentro de `prisma.transaccion`, como en `getAttention`. Comparten una conexión y un `BEGIN`/`COMMIT`, pero cada consulta sigue siendo su propio viaje a la base: no se agrupan en uno. Lo que sí es uno es la petición HTTP del navegador.
   - Cada sección solo se calcula si el usuario tiene permiso de ver el módulo; el alcance sale de `permisos_rol` como en el resto de rutas.
3. **Ruta `GET /api/v1/notifications`** con `auth`. Como mezcla dos módulos, no usa un único `authorize(...)`: el controlador resuelve el alcance de `itineraries` y de `sales` con el mismo helper que usa `authorize` y pasa `none` a la sección que no corresponda. Confirmar con `.claude/rules/security.md` antes de escribirlo.
4. **Configuración:** `companyProfile.schema.js` acepta `checkinNoticeHours` (entero 1–168) y `creditNoticeDays` (entero 0–60); `companyProfile.service.js` los lee y escribe.
5. **Respuesta** (forma propuesta):

```json
{
  "total": 7,
  "checkins": { "count": 3, "windowHours": 48, "items": [{ "saleId": 1, "client": "…", "origin": "BOG", "destination": "MDE", "departureDate": "2026-11-23", "departureTime": "06:10" }] },
  "credits": { "overdue": { "count": 1, "amount": 500000 }, "dueSoon": { "count": 3, "amount": 1200000 }, "windowDays": 3, "items": [{ "saleId": 9, "saleNumber": 120, "client": "…", "balance": 300000, "dueDate": "2026-11-24", "overdue": false }] }
}
```

Una sección sin permiso no viaja (se omite la clave).

## Frontend

1. **Campana** en una barra superior nueva (propuesta C de `propuestas/campana.html`, elegida por el usuario el 2026-11-22). En escritorio la barra lleva solo la campana a la derecha; en móvil la campana entra a la derecha del encabezado que ya existe (`Header.tsx`, con el menú y el título), así que es un solo componente para los dos tamaños. La spec 052 había dejado sin barra superior el escritorio; esto lo cambia. Contador con el total, rojo si hay un crédito vencido; en 0 no se muestra el número.
2. **Panel desplegable** con dos grupos: «Check-ins próximos» y «Créditos» (vencidos primero, en rojo; por vencer, en ámbar). Un check-in lleva al filtro «crítico» de itinerarios; un crédito, a la cartera con su cliente solo y desplegado (`/sales?tab=credit&client=<id>`), porque no hay una URL que abra una venta. Al pie de cada grupo, «Ver todos» lleva a itinerarios con `status=critico` o a toda la cartera.
3. **Actualización:** se consulta al cargar, al volver a la pestaña (`visibilitychange`) y cada 5 minutos mientras esté visible. Sin WebSockets.
4. **Errores:** un fallo de carga deja el último dato con un aviso discreto y «Reintentar»; nunca muestra «Sin avisos» por un error.
5. **Configuración:** dos campos numéricos en la pantalla de la agencia («Avisar check-in con … horas de anticipación», «Avisar crédito con … días de anticipación»).
6. Accesible: botón con `aria-label` y contador anunciado, panel navegable por teclado, cierre con Escape (spec 008).

## Pruebas

- `test:validaciones`: límites de `checkinNoticeHours` y `creditNoticeDays` (sin BD, permitido).
- Suite nueva `test:notificaciones` con BD (requiere permiso): bordes de la ventana (47 h / 49 h, 3 días / 4 días), cambio de ventana a 72 h reflejado en `status=critico` y en `/stats/attention`, saldo cero, venta anulada, alcance `own`, sin permiso de ventas, otra agencia, check-in hecho y saldo pagado.
- `check:prisma` y `pnpm build` del frontend.
- Revisión en el navegador por el usuario.

## Riesgos

- **Cambiar la ventana de «crítico» afecta pantallas existentes** (itinerarios y dashboard). Es intencional y lo confirmó el usuario (S3, 2026-11-22).
- **Costo de la consulta:** se hace en cada carga y cada 5 minutos por usuario conectado. Por eso es una sola petición HTTP, con límite de filas, y se revisan índices. La consulta automática no renueva la sesión (ver «Correcciones de la revisión» en `tasks.md`).
- **Zona horaria:** «hoy» y los días de crédito se calculan en Bogotá (`utils/fechas.js`), no con `CURRENT_DATE` del servidor si este no está en Bogotá. Revisar que la consulta de créditos vencidos de `getAttention` no tenga ya ese desfase.
