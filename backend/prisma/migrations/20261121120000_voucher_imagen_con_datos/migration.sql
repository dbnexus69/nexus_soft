-- Spec 057: los datos de la empresa con imagen de encabezado propia.
--
-- Con imagen de encabezado, el voucher dejaba de imprimir el nombre, NIT y contacto (la imagen ocupa el lugar
-- de la banda de color). Ahora los imprime en el pie de cada página, salvo que la agencia diga que su imagen
-- ya los incluye: entonces el voucher queda como antes. `false` por defecto: los datos aparecen.
--
-- `app_empresa_solo_perfil` solo bloquea una lista de columnas reservadas al superadministrador, así que la
-- agencia puede cambiar esta sin tocar el disparador. Los permisos de `empresas` ya cubren la columna nueva.

ALTER TABLE "empresas" ADD COLUMN "voucher_imagen_con_datos" BOOLEAN NOT NULL DEFAULT false;
