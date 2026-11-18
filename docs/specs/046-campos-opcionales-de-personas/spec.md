# Spec 046 — Campos opcionales y obligatorios de clientes y usuarios

**Estado:** cerrada (2026-11-18): implementada, probada por la API y revisada en pantalla · **Rama:** `feat-bayrol` · **Toca la base compartida:** no (sin migración) ·
**Relacionadas:** 003 (validación de datos de personas), 024 (persona compartida), 043 (correo por agencia)

## Por qué

La pantalla de clientes exigía correo y teléfono aunque el backend ya los aceptaba vacíos; el documento de un usuario
lo exigía la pantalla pero no el backend; y al editar, borrar un dato opcional (correo, teléfono, fecha de nacimiento)
y guardar no lo quitaba: el esquema convertía el vacío en «no enviado» y el servicio solo escribe lo que llega.

## Qué se quiere (decisiones del usuario, 2026-11-18)

| Campo | Clientes | Usuarios |
|---|---|---|
| Nombres, apellidos | obligatorios | obligatorios (sin cambio) |
| Tipo y número de documento | obligatorios en pantalla y backend (sin cambio) | **obligatorios también en el backend** al crear |
| Correo | **opcional** | obligatorio: es el login, la bienvenida y la recuperación de contraseña |
| Teléfono | **opcional** | opcional (sin cambio) |
| Fecha de nacimiento | opcional (sin cambio) | opcional (sin cambio) |

- Al **editar**, un campo opcional vacío (`''`) **borra** el dato; un campo que no viene no se toca. Aplica al correo,
  teléfono y fecha de nacimiento de clientes, y al teléfono y fecha de nacimiento de usuarios.
- Los campos de los dos formularios llevan placeholder.
- Un correo o teléfono escrito se sigue validando por formato.

## Fuera de alcance

- El correo de usuarios opcional (exigiría rediseñar el login).
- Documento de la persona al editar: sigue sin poder quitarse (es obligatorio).
- El administrador inicial de una agencia nueva (`POST /companies`) no pide documento; no cambia aquí.

## Cómo se comprueba

- `test:validaciones`: correo y teléfono opcionales al crear un cliente; vacío al editar es `null` (borrar);
  usuario sin documento es 422 en `docNumber` y `docTypeId`.
- `test:aislamiento-api` (con base): un usuario sin documento es 422; editar un cliente con correo, teléfono y fecha
  vacíos los quita; editar el teléfono de un usuario a vacío lo quita.
- `pnpm build` del frontend.
