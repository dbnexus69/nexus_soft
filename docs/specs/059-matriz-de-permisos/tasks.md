# Spec 059 — Tareas

- [x] T1. Propuestas lado a lado con el estado actual, en claro y oscuro (`propuestas/permisos.html`); el usuario eligió la A.
- [x] T2. Reescribir `PermissionsGrid.tsx` con la propuesta A, conservando la lógica de la spec 020.
- [x] T3. `pnpm build` en `frontend/`: correcto (2026-11-22).
- [x] T5. Contraste de «Todas» en oscuro: texto `slate-950` sobre el teal (8,5:1).
- [x] T6. El Panel no ofrece «Todas» a Asesor y Freelancer: `maxScope` en el esquema; build correcto y esquema leído con Node.
- [x] T7. Validación estricta de `PUT /roles/:rol/permissions` con Zod y `getPermissions` sin permisos no declarados; `pnpm test:roles-schema` 47/47 (2026-11-22). Sin prueba con BD.
- [x] T8. Guardado real contra la base local, por la API (`pnpm test:roles-api`, 34/34, 2026-11-22, con permiso del usuario): Asesor y Freelancer vuelven igual tras guardar sin cambios y con cambios; Editar más amplio que Ver se guarda recortado; cinco cuerpos inválidos dan 422 con el campo sin tocar la base ni el catálogo `permisos`; una fila de un permiso no declarado no se devuelve y el guardado la borra. `aislamiento-api` enviaba un cuerpo parcial al rol admin esperando 400: ahora envía el rol completo (uno parcial es 422). `pnpm test:aislamiento-api`: 201 comprobaciones correctas, ninguna fallida.
- [x] T4. Revisión visual en el navegador: aprobada por el usuario (2026-11-22).
