# Spec 068 — Borradores de venta

**Estado: implementada; migración aplicada en local y pruebas en verde (2026-12-05); pendiente la revisión en pantalla.** · **Toca la base compartida:** sí (tabla nueva `sale_drafts`, puramente aditiva; no toca `ventas` ni `SaleStatus`) · **Rama:** `feat-bayrol` · **Relacionadas:** 007 (cotizaciones), 039 H14 (borrador local al cerrar sesión), 047 (fecha anterior), 048 (día y hora de Bogotá)

## Qué y por qué

Se pidió poder guardar una venta a medias, con todos los campos opcionales, y terminarla después. El asistente ya guardaba la venta en curso en el navegador (`localStorage`), pero solo una por usuario y agencia, en un equipo, y sin aparecer en ninguna pantalla. Lo que eso no cubre y se necesita:

- **Varios borradores a la vez**: empezar otra venta no pisa la anterior.
- **Retomarlos desde otro equipo**.
- **Verlos en la pantalla de Ventas**.

## Decisiones

1. **Un borrador no es una venta ni un estado de `SaleStatus`.** Vive en una tabla aparte, `sale_drafts`, con el formulario del asistente en JSONB. La fila de `ventas` nace solo al completarlo, por `POST /sales` con `draftId` y toda su validación. Así no se relajan las columnas NOT NULL de `ventas` y de los productos, y las ~20 consultas que filtran por estado (estadísticas, cartera, comisiones, avisos, vuelos) no tienen que excluir borradores.
2. **Sin número visible.** El número lo recibe la venta al completarse; descartar un borrador es un borrado real y no deja hueco en la numeración.
3. **Solo lo ve y lo completa quien lo creó.** El permiso es el de crear ventas (`sales.create`); no hay acción nueva en la matriz. Suplantando no se guardan borradores: el dueño es obligatorio y el id de quien suplanta es de otra agencia (`.claude/rules/security.md`). En el asistente, «Guardar borrador» se ve deshabilitado con el motivo «Al suplantar no se guardan borradores».
4. **Pestaña «Borradores» en Ventas**, aparte del listado: cliente (o «Sin cliente»), estado, servicios, total, última edición, «Continuar» y «Descartar». Las ventas reales no cambian: paginación, filtros y totales siguen igual. Su panel sigue la spec 064 (blanco con borde, sin fondo tintado, radio de más ni entrada animada).
5. **Botón «Guardar borrador» en el asistente.** Guarda, cierra el asistente y abre la pestaña «Borradores» con el aviso «Borrador guardado». El autoguardado local se mantiene, con una copia por venta en curso: la nueva y cada borrador del servidor (`_d<id>`). Al abrir un borrador gana la copia local solo si se hizo sobre la versión que el servidor sigue teniendo; si alguien lo guardó después desde otro equipo, gana la del servidor.
6. **Los vouchers no se guardan en el borrador.** Se adjuntan al completar la venta, como hoy. Al guardar se avisa si había alguno.
7. **La venta es del día en que se completa.** Una fecha anterior sigue exigiendo `sales.backdate` (spec 047).
8. **Se descartan a mano, con confirmación; no caducan.**
9. **Tope de 20 borradores por usuario** (422 al pasarlo).
10. **Nombres en inglés** para la tabla, sus columnas y el modelo Prisma, por decisión del usuario: es una excepción a «tablas y columnas en español» de `.claude/rules/database.md`. La única columna en español es `empresa_id`, la de tenencia, que sigue la convención de todas las tablas (default, RLS, FK compuestas) y por la que `tests/montaje.js` encuentra las tablas de cada agencia al desmontar.
11. **Diseño SOLID**: módulos con una sola responsabilidad y dependencias inyectadas donde hay acceso a datos (ver `plan.md`).
12. **Un borrador completo puede pasar a ser venta.** Al guardarlo, el asistente lo pasa por la misma validación con la que deja finalizar (`wizard/saleReadiness.ts`) y lo guarda con `isReady` (columna `is_ready`). La pestaña lo marca «Lista para registrar» (texto con icono, no solo color) o «Incompleto», y en los listos ofrece dos caminos:
    - **«Registrar venta»**, con confirmación: crea la venta sin abrir el asistente. Antes vuelve a validar, porque desde que se guardó pueden haber cambiado los catálogos o el día; si algo falta, abre el asistente en el paso que falla. Los vouchers se adjuntan después desde el detalle de la venta.
    - **«Continuar»**: abre el asistente en «Pago», para revisarlo y finalizar (uno incompleto se abre en el primer paso).

    `is_ready` es solo una indicación: `POST /sales` valida todo, y las dos vías arman la venta con la misma función (`wizard/buildSalePayload.ts`).

## Fuera de alcance

- Convertir una cotización directamente en borrador. Si una venta que viene de una cotización se guarda como borrador y se retoma después desde la pestaña, ya no enlaza la cotización.
- Ver o completar el borrador de otro usuario.
- Resolver ediciones simultáneas del mismo borrador en dos pestañas: gana el último guardado.
