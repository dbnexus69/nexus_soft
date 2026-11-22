# Spec 058 — Notificaciones de check-in y crédito

**Estado:** completada (2026-11-22): `test:notificaciones`, `test:ventas-filtros`, `test:aislamiento-api`, `check:prisma` y build correctos; migración aplicada en local; confirmada en el navegador por el usuario; migración aplicada en producción el 2026-11-22 por orden del usuario · **Rama:** `feat-bayrol` · **Relacionadas:** [004](../004-vuelos-y-checkin/spec.md), [018](../018-cartera-asesor-y-contacto/spec.md), [020](../020-alcance-de-editar-y-borrar/spec.md), [048](../048-fechas-dia-y-hora/spec.md), [052](../052-sidebar-de-navegacion/spec.md)

Qué tiene que pasar y cómo se comprueba. El *cómo* está en `plan.md`; lo hecho y lo pendiente, en `tasks.md`.

## Problema

Hoy un asesor solo se entera de un check-in próximo o de un crédito que vence si abre el dashboard (panel «Requiere atención», `GET /stats/attention`) o la pantalla de itinerarios o de cartera. Ese panel tiene dos límites: la ventana del check-in es fija (48 h, `HORAS_CRITICAS` en `flights.service.js`) y el crédito solo aparece cuando **ya venció**, nunca antes. No hay un aviso visible desde cualquier pantalla ni una anticipación que la agencia pueda ajustar.

## Qué será posible al terminar

1. Desde cualquier pantalla, una campana con contador muestra cuántos avisos hay, y al abrirla se ven los check-ins pendientes próximos y los créditos por vencer (y vencidos), cada uno con un enlace a donde se resuelve.
2. Cada agencia fija en Configuración con cuántas horas de anticipación se avisa un check-in y con cuántos días un crédito.
3. Un aviso desaparece solo cuando se resuelve: el check-in se hace (o se cancela) o el crédito queda pagado (o la venta se anula).
4. Cada usuario ve solo los avisos de lo que su rol le deja ver, con el mismo alcance (`all`/`own`/`none`) que ya aplica a itinerarios y ventas.

## Decisiones del usuario (2026-11-22)

1. **Canal: campana en la app.** Sin correo ni WhatsApp. Se calcula al leer, como el panel actual: sin cron, sin proceso programado y sin infraestructura nueva en Render.
2. **Anticipación configurable por agencia**, con valores por defecto: 48 h para el check-in y 3 días para el crédito.
3. **Sin «leída» ni «descartar».** No hay tabla de notificaciones; el aviso vive mientras exista el problema.
4. **Destinatario según el alcance del rol.** Con `own`, el asesor o freelancer ve solo sus ventas; con `all`, toda la agencia; con `none` en un módulo, no ve esa sección.

## Supuestos confirmados por el usuario (2026-11-22)

- **S1. Los créditos ya vencidos también salen en la campana**, en su propio grupo y antes que los por vencer. Pedir solo «por vencer» dejaría fuera justo los más urgentes.
- **S2. Un check-in cuya salida ya pasó no se avisa.** Ya no se puede hacer; queda en la pantalla de itinerarios como hoy.
- **S3. La ventana de la agencia reemplaza las 48 h fijas en todas partes**: el filtro «crítico» de itinerarios, el panel del dashboard y la campana usan el mismo número. Tener dos ventanas distintas haría que la campana y el filtro «crítico» no coincidan.
- **S4. Un crédito sin fecha de vencimiento (`fecha_vence_credito` nula) no se avisa**, igual que hoy en el panel.
- **S5. Lo configura el admin** (y el superadmin), en la pantalla de Configuración de la agencia, como el resto del perfil.

## Reglas

- **Check-in por avisar:** tramo de tiquete o vuelo de paquete con check-in pendiente (`pendiente` o nulo), de una venta vigente (no anulada ni borrada), cuya salida esté entre ahora y ahora + `aviso_checkin_horas`. Cancelados y realizados no cuentan. Es la misma regla de `predCritico` con la hora de la agencia.
- **Crédito por vencer:** venta vigente a crédito o abonada, con saldo mayor que cero y `fecha_vence_credito` entre hoy y hoy + `aviso_credito_dias` (días de Bogotá; la fecha es un día sin hora, spec 048). **Vencido:** la misma venta con `fecha_vence_credito` anterior a hoy (S1).
- **Alcance:** la sección de check-in exige ver `itineraries`; la de crédito, ver `sales`. Cada una aplica su alcance (`own` filtra por `usuario_id`). Sin permiso de ver, la sección no se calcula ni se devuelve.
- **Límites de configuración:** check-in de 1 a 168 horas (una semana); crédito de 0 a 60 días. Fuera de rango, 422.

## Criterios de aceptación

- Con la anticipación por defecto, un tramo pendiente que sale en 47 h aparece; uno que sale en 49 h no; uno realizado, cancelado o de una venta anulada no.
- Al cambiar la anticipación del check-in a 72 h, el tramo de 49 h aparece en la campana **y** en el filtro «crítico» de itinerarios y en el panel del dashboard (S3).
- Un crédito con saldo que vence en 3 días aparece como «por vence»; en 4 días no; uno con saldo cero no; uno vencido ayer aparece como «vencido».
- Un asesor con alcance `own` no ve avisos de ventas de otro asesor; uno sin permiso de ver ventas no recibe la sección de crédito.
- Otra agencia no ve avisos ajenos (RLS).
- Hacer el check-in o pagar el saldo quita el aviso en la siguiente consulta.
- La campana se actualiza sola sin recargar la página (ver plan) y un fallo de carga no se muestra como «sin avisos».

## Fuera de alcance

- Correo, WhatsApp o notificaciones push del navegador (decisión 1). Si se piden después, se agregan sobre el mismo servicio con un proceso programado.
- Marcar como leída, descartar o posponer (decisión 3).
- Avisos de otros tipos (vencimiento de pasaporte, cotizaciones por vencer, ventas sin revisar). El servicio queda preparado para agregarlos, pero no se implementan.
