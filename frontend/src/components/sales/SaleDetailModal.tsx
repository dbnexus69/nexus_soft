import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { formatSaleId } from "../../utils/formatters";
import { Sale } from "../../types";
import { SaleDetailContent } from "./SaleDetailContent";

interface SaleDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedSale: Sale | null;
}

/**
 * Detalle de una venta en un diálogo (pantalla de Ventas). El contenido vive en
 * `SaleDetailContent`, que también usa el panel del detalle de un usuario.
 */
export default function SaleDetailModal({ isOpen, onClose, selectedSale }: SaleDetailModalProps) {
  if (!selectedSale) return null;
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Venta #${formatSaleId(selectedSale.numero ?? selectedSale.id)}`}
      size="lg"
      contentClassName="!p-0"
      footer={<Button variant="outline" onClick={onClose}>Cerrar</Button>}
    >
      {/* `key`: con cada venta el contenido empieza de cero (categorías abiertas, historial…). */}
      {isOpen && <SaleDetailContent key={selectedSale.id} selectedSale={selectedSale} />}
    </Modal>
  );
}
