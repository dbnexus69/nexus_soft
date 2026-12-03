# Tareas — Spec 067

- [x] **T0 Revisión de la spec** con el usuario (2026-12-03): estado obligatorio solo al crear; las filas existentes quedan sin estado.
- [x] **T1 Migración y `schema.prisma`:** `20261203160000_estado_de_politica_de_equipaje`, enum `BaggageAllowance` y tres columnas nulas, sin tocar filas. `pnpm check:prisma` sin problemas. **Pendiente:** aplicarla en la base local (con permiso) y regenerar el cliente de Prisma; producción, con una orden aparte.
- [x] **T2 Servidor:** `BAGGAGE` y `ESQUEMAS_ALTA` en `config.schema.js` (el `POST` usa `ESQUEMAS_ALTA`); `transform` y `reverseTransform` en `config.service.js`; `not_included` guarda el texto en `null`.
- [x] **T3 Tipos del frontend** (`BaggageAllowance`) y `BAGGAGE_ALLOWANCES` en `BaggageForm.tsx`.
- [x] **T4 `BaggageForm.tsx`:** secciones Plan, Qué incluye la tarifa y Notas; obligatorios; `SegmentedControl` por pieza; límites; vista previa; aviso de repetido y errores por campo. `ConfigForms` lo elige; modal `lg` (con `form` quedaba estrecha; el estado va encima de su campo, ajuste del usuario); `handleSubmit` no envía con repetido.
- [x] **T5 Tabla y ficha** con «Estado · detalle» (`describeAllowance`).
- [x] **T6 Modal de eliminar** con el nombre del elemento, sin rebote, sin nota ámbar y con modo oscuro; botón «Eliminar».
- [x] **T7 Acciones de las fichas** visibles sin puntero.
- [x] **T8 Pruebas:** `test:baggage-form` (nueva; falla si «No incluido» no vacía el detalle), `test:config-sections` (ajustada al botón «Eliminar»), `pnpm build` y el detector de Impeccable sin hallazgos. `test:baggage-api` ampliada (estados al crear, 422 por campo, detalle borrado, política sin estado editable); correcta en la BD local (2026-12-03), también el caso de editar sin estado de T11.
- [x] **T9 Documentación:** `frontend/CLAUDE.md`, `docs/architecture/interfaz.md`, `.claude/rules/testing.md`, índice de specs.
- [x] **T10 Revisión del usuario en pantalla** (confirmada el 2026-12-03) (claro, oscuro, escritorio y tablet): formulario nuevo, una fila vieja sin estado, la modal de eliminar y las fichas en táctil.
- [x] **T11 Revisión de código** (2026-12-03), con seis hallazgos corregidos:
  - Al editar, una pieza sin estado en la petición conserva el guardado (`completeUpdate` en `config.service.js`); antes se podía guardar texto en una pieza «No incluido». Cubierto en `test:baggage-api`.
  - `seed-catalogos-vuelos.js` crea los planes con su estado; «No incluido» deja de ir en el texto.
  - El error de cada pieza está conectado a su selector y a su campo (`aria-invalid`, `aria-describedby`). `SegmentedControl` acepta `required`, `error` y `describedBy`. Cubierto en `test:baggage-form`.
  - Lo que hace el formulario pasó de `frontend/CLAUDE.md` a `docs/architecture/ventas.md`.
  - Botones de la tabla y de las fichas con el nombre del plan («Avianca - Classic»); el de ver detalle de un plan decía «undefined».
  - La migración no lleva `GRANT` porque no crea tablas: las columnas heredan los permisos de la suya y el enum es usable por `PUBLIC`. No se anotó en la migración porque ya estaba aplicada en local y cambiarla rompe su checksum.
