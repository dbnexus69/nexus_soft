-- Spec 062: el correo del voucher puede llevar los vouchers de la reserva de las líneas (spec 061), si quien envía
-- lo elige. Igual que `incluyo_documentos` (spec 060), queda constancia de si salieron.

ALTER TABLE "vouchers_venta" ADD COLUMN "incluyo_vouchers_reserva" BOOLEAN NOT NULL DEFAULT false;
