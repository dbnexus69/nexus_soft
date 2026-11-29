-- La dirección de una persona (2026-11-29). La pide el formulario de clientes y antes no había dónde guardarla:
-- el campo viajaba y el servidor lo descartaba. Va en `personas`, junto al teléfono y el correo, porque la persona
-- es una sola por documento y agencia y la comparten todos sus roles (spec 024).
--
-- Opcional y texto libre; el largo (200) lo valida `schemas/clients.schema.js`, igual que el resto de datos de
-- persona. Sin GRANT: `app_nexus` ya tiene sus permisos sobre la tabla.

ALTER TABLE "personas" ADD COLUMN "direccion" TEXT;
