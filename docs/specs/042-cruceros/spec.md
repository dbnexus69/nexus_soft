# Spec 042 — Cruceros, categoría de producto nueva

**Estado: completada (2026-11-16); migración aplicada en local y en producción (confirmado por el usuario, 2026-11-20).** · **Toca la base compartida:** sí (una migración: un
valor de enum nuevo + una tabla) · **Relacionadas:** 015 (servicios dentro de un paquete), 041 (IVA
opcional por servicio, que esta categoría hereda igual que las demás)

## Qué y por qué

El usuario quiere vender/cotizar cruceros como un servicio más, igual que un tiquete, un hotel o un
tour hoy. Es la 16ª categoría de producto de la aplicación — mismo patrón que las 15 existentes
(`backend/CLAUDE.md`: proveedor, costo, ganancia, IVA opcional, puede colgar de un paquete), con lo
propio de un crucero encima.

## Decisiones (de la conversación con el usuario, `/brainstorming`)

1. **Slug `cruise`, tabla `prod_cruceros`, etiqueta "Crucero"** en el catálogo — mismo patrón que las
   demás categorías (`ticket`→`prod_tiqueteria`, `tour`→`prod_tours`...). El slug queda en inglés para
   seguir la mayoría de los existentes (`ticket`, `hotel`, `tour`...), aunque algunos sí están en
   español (`finca`) — es una convención de nombre de archivo/enum, no afecta lo que ve el usuario.
2. **Un camarote por línea, no varios.** Una reserva de crucero es un camarote con sus pasajeros — como
   un tiquete es un vuelo con sus pasajeros. Una familia que necesita dos camarotes se cotiza como dos
   líneas de crucero, igual que hoy cualquier otro servicio que se repite se cotiza en líneas separadas.
   Se descartó modelar varios camarotes dentro de una sola línea (crucero → camarotes → pasajeros) por
   ser un nivel de anidamiento que ninguna categoría tiene hoy, sin necesidad clara de tenerlo.
3. **El itinerario es una lista de paradas con fecha, en orden** (`[{ port, date }]`), igual de real
   que el folleto de una naviera (confirmado buscando cómo lo modelan GDS/agencias: Sabre, Travelport).
   La primera parada es el embarque y la última el desembarque — implícito por su posición en la lista,
   igual que el primer/último tramo de un tiquete, sin repetir el dato en un campo aparte.
   Corrección de la spec 044: son los nombres que guarda el formulario; `date` es un día real `AAAA-MM-DD` o día y hora `AAAA-MM-DDTHH:mm[:ss]` de Bogotá, sin zona ni desfase.
4. **El itinerario se guarda como JSON, no como tabla aparte.** Nada en el sistema necesita consultar
   una parada suelta (a diferencia de los tramos de vuelo, que sí los usa el asiento por pasajero) — una
   tabla aparte sería trabajo sin beneficio hoy. Si en el futuro hiciera falta algo por parada, se separa
   entonces.
5. **El número de camarote es opcional** — confirmado buscando que es real en la industria reservar
   "garantizado" (la categoría está fija, el camarote concreto lo asigna la naviera más cerca de la
   fecha). Vacío se muestra como pendiente, igual que el número de reserva de un tiquete.
6. **Puede colgar de un paquete** (`canBeChild: true`), igual que casi todas las demás categorías
   (spec 015) — un paquete "Caribe todo incluido" podría incluir el crucero junto con el hotel, el tour,
   etc.
7. **Hereda todo lo que ya tienen las demás 15 categorías sin decisión nueva:** proveedor, costo,
   ganancia (TA), IVA opcional por línea (spec 041, con su interruptor), método de pago al proveedor,
   observaciones, hasta 5 fotos mientras se cotiza (spec 021), y el mismo bloque financiero de siempre.

## Campos de `prod_cruceros` (lo propio del servicio)

| Campo | Tipo | Nota |
|---|---|---|
| `naviera` | texto | Royal Caribbean, Costa... — como "aerolínea" de un tiquete, distinto del proveedor por el que se compró |
| `nombre_barco` | texto | |
| `numero_reserva` | texto, opcional | "Pendiente" si aún no llega |
| `categoria_camarote` | texto | Interior / Exterior / Balcón / Suite — selector de texto libre, sin enum de Postgres (como `vehicleCategory` de autos) |
| `numero_camarote` | texto, opcional | vacío = garantizado, sin asignar todavía |
| `noches` | número, opcional | dato de venta, aunque se pueda inferir del itinerario |
| `itinerario` | JSON `[{ port, date }]` | ver decisión 3 |
| `plan_comidas` | texto, opcional | Todo incluido / Básico / Ninguno |
| `incluye_propinas` | booleano, opcional | línea real y frecuente en una reserva de crucero |
| `adultos_count` / `menores_count` | número | mismo patrón que `tour`/`finca` |
| `telefono_contacto` | texto, opcional | |
| `observaciones` | texto, opcional | |

Pasajeros: lista de huéspedes, igual que `guests` de un tour/finca — no es columna de `prod_cruceros`,
viaja por `pasajeros_detalle` como las demás.

## Qué se guarda

Una fila de `prod_cruceros` por línea de crucero vendido/cotizado (1:1 con su `detalle_venta`, como
`prod_tours`), con RLS y el mismo patrón de aislamiento que toda tabla de negocio.

## Cómo se comprueba

- `/sales` y `/quotes`: aparece "Crucero" como categoría nueva en el asistente, con sus campos propios
  y el bloque financiero de siempre (incluido el interruptor de IVA).
- Guardar una venta con un crucero sin número de camarote no falla — queda pendiente, se ve igual que un
  tiquete sin número de reserva.
- El voucher y el PDF de cotización muestran una sección "CRUCEROS" con el itinerario completo.
- Un crucero puede colgar de un paquete y aparece bajo él en el voucher (`bloquesDeHijos`), igual que un
  tour o un hotel.
- `check:prisma`, `test:validaciones` (si se le agregan casos) y `pnpm build` del frontend en verde.
