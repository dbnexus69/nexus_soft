# Tareas — Spec 049

Leyenda: `[x]` hecho · `[~]` hecho, con algo por confirmar · `[ ]` pendiente

## Estado

Hechos el índice, multitenencia y permisos (T2), ventas (T3) y dinero e IVA (T4). Siguiente: T5 (fechas).

## Tareas

- [x] T1 Índice `docs/specs/README.md`. Estados copiados literal de cada `spec.md`; áreas aprobadas por el usuario (2026-11-20). Por orden del usuario, se corrigió el estado desactualizado de 040, 042 y 047 en su `spec.md` y en el índice: es la única edición de specs que hace la 049.
- [x] T2 `docs/architecture/multitenencia-y-permisos.md`. Preguntas respondidas por el usuario (2026-11-20): el superadmin vive en DB Nexus (corregida la decisión de multitenencia con una nota); los responsables solo se desactivan; el despliegue está hecho (T12 de la 002 marcada con una nota). Fuentes: specs 001, 002, 019, 020, 025, 026, 027, 028, 029, 030, 039 y `docs/decisions/multi-tenant-agencias-independientes.md`.
- [x] T3 `docs/architecture/ventas.md`. Respuestas del usuario (2026-11-20): el check-in sin correo se queda (004 T11); sin botón «Descartar borrador» (014); 016 cerrada; migración de cruceros confirmada en producción (042 completada). Fuentes: 004, 012, 014, 016, 042, 045, 047, y lo de ventas de 002 y 039. Antes, por orden del usuario, la 002 pasó a completada (B10 y B11 cumplidos).
- [x] T4 `docs/architecture/dinero-e-iva.md`. Respuestas del usuario (2026-11-20): el voucher dice «Incluido» (nota en la 041); «Pólizas emitidas» se queda contando seguros (002 T22); C4, C5 y C7 de la 005 cumplidos. Fuentes: 005, 013, 018, 037, 041, y lo de dinero de 002, 026, 039 y 045.
- [ ] T5 Fechas (048, y lo que toque de 004, 044 y 047).
- [ ] T6 Cotizaciones y voucher (007, 011, 015, 021, 023, 040, 043).
- [ ] T7 Personas y clientes (003, 009, 017, 024, 046).
- [ ] T8 Infraestructura y calidad (010, 031, 032, 034, 035, 038), ampliando `overview.md`.
- [ ] T9 Interfaz (006, 008) y transversales (022, 033, 036, 044): repartir lo vigente entre las áreas.
- [ ] T10 Enlace al índice desde `CLAUDE.md`.
