# Plan — Spec 046

1. `schemas/personaCampos.js`: `clearableEmail`, `clearablePhone`, `clearableBirthDate` (vacío → `null`, ausente → `undefined`).
2. `clients.schema.js`: `updateClientSchema` usa los tres. `users.schema.js`: `createUserSchema` exige tipo y número
   (`requireDocument`, como `conDocumento` de clientes); `updateUserSchema` usa `clearablePhone` y `clearableBirthDate`.
3. `clients.service.js::updateClient` y `users.service.js::updateUser`: escribir el campo si viene (`!== undefined`),
   también `null`.
4. `ClientModal.tsx`: correo y teléfono sin «Obligatorio» ni marca, con validación de formato si se escriben y
   placeholders. `UserModal.tsx`: marca de obligatorio en el tipo de documento.
5. Pruebas: `test:validaciones` (esquemas) y `test:aislamiento-api` (por la API). Las suites que crean usuarios por la
   API mandan un documento único (`montaje.js::uniqueDoc`).
