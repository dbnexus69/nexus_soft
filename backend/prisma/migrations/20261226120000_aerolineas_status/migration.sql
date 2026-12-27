-- Spec 076 (P1): una aerolínea se puede desactivar, como un proveedor o un aeropuerto. Por defecto, activa:
-- las que ya existen siguen disponibles. Las aerolíneas son un catálogo compartido (sin empresa_id), así que
-- no añade política de RLS.
ALTER TABLE "aerolineas" ADD COLUMN "status" "UserStatus" NOT NULL DEFAULT 'active';
