# 053 — Informe del periodo

Estado: completada (2026-11-21): `test:previous-period`, `test:period-report`, `test:estadisticas-api`, `test:vuelos-api`, `check:prisma`, `tsc` y build correctos; confirmada en el navegador por el usuario.

Fecha: 2026-11-21. Origen: el usuario pide cambiar por completo la pestaña Estadísticas del Dashboard. De las tres propuestas de `propuestas/estadisticas.html` elige la A, «Informe del periodo».

## Problemas de la pestaña actual

1. **Un título engaña.** «Participación por Categoría» cuenta ventas por método de pago principal (`stats.service.js::getCategoryDistribution`), no por categoría de servicio.
2. **No hay rango de fechas.** `/stats/top-clients`, `/stats/asesor-performance` y `/stats/category-distribution` suman toda la historia de la agencia.
3. **Gráfico de dos ejes.** «Líderes de Ventas» pinta ingresos (barras) y cantidad (línea) en escalas distintas.
4. **Colores fuera de la paleta.** Degradados azules y naranjas y seis colores en el anillo; la app usa el teal de `highlight` para el énfasis.

## Diseño elegido

De arriba abajo, dentro de la pestaña Estadísticas:

- **Cuatro cifras clave** del periodo, cada una con su variación frente al periodo anterior: ventas, facturado (suma de `monto_total`), ingresos de la agencia (suma de `ta_total`, la TA) y ticket promedio (facturado ÷ ventas). La variación lleva flecha y texto, no solo color.
- **Asesores**: tabla ordenada por TA, con barra en línea, TA, cantidad de ventas y TA por venta.
- **Clientes que más compran**: tabla ordenada por facturado, con barra en línea, compras y total.
- **Cómo pagan los clientes**: barras horizontales ordenadas, con cantidad y porcentaje por método de pago principal. Las ventas sin método principal (el sistema las permite) van en su propia fila, «Sin método registrado», siempre al final. La lista no pasa de seis filas: si hay más métodos, los primeros y el resto sumado en «Otros métodos». Así los porcentajes salen sobre todas las ventas del periodo.

Un solo color (el teal de `highlight`) para todas las magnitudes, un solo eje por gráfico, sin degradados. Cada valor está escrito en su celda o junto a su barra, así que no hace falta pasar el puntero para leer nada.

## Decisiones del usuario

- **Un solo rango para todo el Dashboard.** El selector de fechas que hoy está en Resumen sube al encabezado del Dashboard y filtra las dos pestañas; cambiar de pestaña conserva el periodo. Se mantiene lo que ya hace: atajos (Hoy, Ayer, Últimos 7 y 30 días, Este mes, Mes pasado), rango a mano y la intención recordada entre visitas (`utils/dashboardRange.ts`).
- **La comparación es con los mismos días.** El periodo se recorta a hoy (día de Bogotá). Si empieza el día 1 de un mes y termina dentro de ese mes, se compara con los mismos días del mes anterior, recortados a su último día: 1–21 de noviembre contra 1–21 de octubre; 1–31 de marzo contra 1–28 de febrero. Si no, se compara con el mismo número de días justo antes: los últimos 7 días contra los 7 anteriores. Sin rango (selector vacío) no hay comparación.

## Criterios

1. Un único endpoint, `GET /stats/report`, con `authorize('dashboard', 'view')` y `validateQuery(dateRangeSchema)` (422 por campo, también para un día que no existe), devuelve en un viaje las cifras del periodo, las del periodo anterior, los dos rangos y los tres rankings.
2. `dateFrom`/`dateTo` son días de Bogotá, ambos incluidos, como en el resto de `/stats/*`. El periodo anterior lo calcula el servidor con una función pura de `utils/fechas.js`, probada sin BD.
3. Las cuentas excluyen ventas borradas y anuladas, y respetan el alcance `own` del asesor (solo sus ventas), igual que hoy. Una agencia solo ve lo suyo (RLS).
4. Una variación sin base (periodo anterior en cero) no muestra porcentaje: muestra «sin datos del periodo anterior».
5. Sin ventas en el periodo, los tres rankings muestran un estado vacío que lo dice y el ticket promedio aparece como «—» (un cero compararía como «−100 %»). Las demás cifras sí son cero de verdad.
6. Cambiar el rango vacía el informe y lo recarga, y descarta las respuestas de peticiones anteriores: ni mientras carga ni si falla quedan en pantalla las cifras del periodo anterior. Un fallo muestra el error con «Reintentar» aunque antes hubiera datos.
7. Se retiran `/stats/top-clients`, `/stats/asesor-performance` y `/stats/category-distribution`, sus servicios y sus envoltorios del frontend: solo los usaba la pestaña anterior.
8. Recharts deja de usarse en Estadísticas; las barras son HTML con los tokens de la app, en los dos temas.

## Fuera de alcance

- Cambiar las cifras de la pestaña Resumen o cómo se calculan.
- Una serie mensual o gráfico de tendencia (era la propuesta B).
- Exportar el informe.
