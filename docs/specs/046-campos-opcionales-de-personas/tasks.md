# Tareas — Spec 046

Leyenda: `[x]` hecho · `[~]` hecho, con algo por confirmar · `[ ]` pendiente

- [x] T1 Esquemas: opcionales que se borran al editar; documento obligatorio al crear un usuario.
- [x] T2 Servicios: `null` borra correo, teléfono y nacimiento.
- [x] T3 Pantallas: correo y teléfono opcionales en clientes, placeholders, marca del tipo de documento en usuarios.
- [x] T4 Pruebas: `test:validaciones` (348), `test:reglas-espejo`, `check:prisma`, `pnpm build`; con base,
  `test:aislamiento-api` con los casos nuevos.
- [x] T5 Suites de API que crean usuarios, en verde (2026-11-18): `aislamiento-api` (201), `clientes-destinos`, `limite-usuarios`, `revision-039`,
  `correccion-venta-api` y `voucher`. Revisión en pantalla hecha por el usuario.

## Registro

| Fecha | Tarea | Qué pasó |
|---|---|---|
| 2026-11-18 | — | Análisis de campos y decisiones del usuario: documento obligatorio en clientes y usuarios (pantalla y backend); correo y teléfono opcionales en clientes; el correo de usuarios sigue obligatorio (login); un opcional vacío al editar se borra; placeholders. |
| 2026-11-18 | T1–T4 | Implementado. Hallazgo al revisar los llamadores: solo `ClientModal` y `UserModal` editan clientes y usuarios, y los dos mandan el formulario entero, así que un campo vacío en ellos es una decisión de borrar. |
| 2026-11-18 | Revisión | Dos arreglos: (1) un número de documento de solo espacios quedaba vacío al normalizarlo y pasaba como documento (usuarios y también clientes): `numeroDocumento` rechaza el vacío y el opcional trata los espacios como «no puesto»; (2) `mensajeNacimiento` mira solo el prefijo `AAAA-MM-DD`, así que «1990-05-20xyz» llegaba a Prisma como Invalid Date: el esquema valida la cadena entera (día o instante ISO completo, que es lo que reenvía el formulario al editar). Siete casos nuevos en `test:validaciones` (355). |
| 2026-11-18 | T5 | Revisión en pantalla de los dos formularios hecha por el usuario. Spec cerrada. |
