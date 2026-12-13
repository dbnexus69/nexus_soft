import { useState, useRef } from "react";
import { Eye, FileDown, Pencil, Ban, ChevronDown, CheckCircle2 } from "lucide-react";
import { RxUpdate } from "react-icons/rx";
import { TableRow, TableCell } from "../ui/Table";
import { DataTable, type DataTablePagination } from "../ui/DataTable";
import { Button } from "../ui/Button";
import { Badge } from "../ui/Badge";
import { formatCurrency, formatDate, formatSaleId, getAvatarGradient } from "../../utils/formatters";
import { Sale } from "../../types";

/**
 * Las etiquetas del listado, las mismas que el filtro de `Sales.tsx`. El `Record` obliga a dar una a cada
 * estado del tipo: un estado nuevo sin etiqueta no compila. Si aun así llega uno desconocido, se ve tal cual;
 * antes caía en «En Crédito» y se mostraba como deuda.
 */
const ETIQUETA_ESTADO: Record<Sale["status"], string> = {
  credito: "En Crédito",
  abonado: "Abonado",
  pagado: "Finalizado",
  prestamo: "Préstamo pendiente",
  anulado: "Anulado",
};

interface SalesTableProps {
  sales: Sale[];
  onViewDetail: (sale: Sale) => void;
  onDownloadVoucher: (sale: Sale) => void;
  onManagePayments: (sale: Sale) => void;
  onDelete: (sale: Sale) => void;
  canManagePayments: (sale: Sale) => boolean;
  isAdmin: boolean;
  /** Anular la venta, según el alcance de borrar (spec 020). */
  canVoid: (sale: Sale) => boolean;
  onReviewStatusChange?: (saleId: number, isReviewed: boolean) => void;
  /** Filas fantasma mientras llegan los datos. */
  loading?: boolean;
  pagination?: DataTablePagination;
}

export default function SalesTable({
  loading = false,
  pagination,
  sales,
  onViewDetail,
  onDownloadVoucher,
  onManagePayments,
  onDelete,
  canManagePayments,
  isAdmin,
  canVoid,
  onReviewStatusChange,
}: SalesTableProps) {
  const [openDropdownId, setOpenDropdownId] = useState<number | null>(null);

  // La paginación es del servidor: `sales` YA es la página a pintar.
  // Volver a cortarla aquí escondía la mitad de las filas recibidas.
  const currentSales = sales;

  return (
    <DataTable
      label="Ventas"
      loading={loading}
      pagination={pagination}
      emptyMessage="No se encontraron ventas. Prueba ajustando los filtros."
      columns={[
        { key: 'id', label: '#' },
        { key: 'client', label: 'Cliente' },
        { key: 'agent', label: 'Asesor' },
        { key: 'commissionAgent', label: 'Comisionista' },
        { key: 'total', label: 'Total' },
        { key: 'date', label: 'Fecha' },
        { key: 'status', label: 'Estado' },
        { key: 'actions', label: 'Acciones', align: 'right' },
      ]}
    >
      {currentSales.map((sale) => {
        return (
          <TableRow key={sale.id}>
            <TableCell>{formatSaleId(sale.numero ?? sale.id)}</TableCell>
            <TableCell>
              <div className="flex items-center gap-3">
                <div className="flex flex-col">
                  <span className="font-medium text-slate-800 dark:text-slate-100 leading-tight">
                    {sale.clientName}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {sale.clientEmail || "Sin correo"}
                  </span>
                </div>
              </div>
            </TableCell>
            <TableCell>
              <div className="flex items-center gap-2.5">
                <div className="flex flex-col">
                  <span className="font-medium text-slate-800 dark:text-slate-100 leading-tight">
                    {sale.asesorName || "Sin Asesor"}
                  </span>
                </div>
              </div>
            </TableCell>
            <TableCell>
              <div className="flex flex-col">
                <span className="font-medium text-slate-800 dark:text-slate-100 leading-tight">
                  {sale.commissionAgentName || "-"}
                </span>
              </div>
            </TableCell>
            <TableCell>
              <div className="flex flex-col">
                <span className="font-bold text-slate-800 dark:text-slate-100">
                  {formatCurrency(sale.total)}
                </span>
              </div>
            </TableCell>
            <TableCell className="text-xs text-slate-500 dark:text-slate-400">
              {formatDate(sale.date)}
            </TableCell>
            <TableCell>
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-1">
                  <Badge variant={sale.status} className="uppercase text-xs font-black">
                    {ETIQUETA_ESTADO[sale.status] ?? sale.status}
                  </Badge>
                  {/* El sello se ve siempre; marcar, solo quien puede revisar (spec 025, H1). */}
                  {sale.status === "pagado" && (sale.isReviewed || onReviewStatusChange) && (
                    <div className="relative inline-flex items-center">
                      {sale.isReviewed ? (
                        <span className="flex items-center justify-center w-5 h-5 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-100" title="Revisado">
                          <CheckCircle2 size={12} />
                        </span>
                      ) : onReviewStatusChange && (
                        <div
                          className="relative flex items-center justify-center w-5 h-5 rounded-full hover:bg-gray-100 text-gray-500 hover:text-primary transition-colors border border-transparent hover:border-gray-200"
                          title="Marcar como revisado"
                        >
                          <select
                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                            value="Pendiente"
                            onChange={(e) => {
                              if (e.target.value === "Revisado") {
                                onReviewStatusChange(sale.id, true);
                              }
                            }}
                          >
                            <option value="Pendiente" disabled>Opciones...</option>
                            <option value="Revisado">Marcar Revisado</option>
                          </select>
                          <ChevronDown size={14} className="pointer-events-none" />
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {sale.status === "credito" && sale.creditDueDate && (
                  <span className="text-xs text-rose-500 font-medium whitespace-nowrap">
                    Vence: {formatDate(sale.creditDueDate)}
                  </span>
                )}
              </div>
            </TableCell>
            <TableCell>
              <div className="flex items-center justify-end gap-2">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => onViewDetail(sale)}
                  title="Ver detalle"
                >
                  <Eye size={14} />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => onDownloadVoucher(sale)}
                  title="Descargar Voucher"
                >
                  <FileDown size={14} />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => onManagePayments(sale)}
                  disabled={!canManagePayments(sale)}
                  title={canManagePayments(sale) ? "Gestionar abonos" : "Sin abonos que gestionar"}
                >
                  <RxUpdate size={14} className={canManagePayments(sale) ? "text-primary" : "text-gray-500"} />
                </Button>
                {canVoid(sale) && (
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 border-red-200 text-red-500 hover:bg-red-50 hover:border-red-300"
                    onClick={() => onDelete(sale)}
                    disabled={sale.status === "anulado"}
                    title={sale.status === "anulado" ? "Venta ya anulada" : "Anular venta"}
                  >
                    <Ban size={14} className={sale.status === "anulado" ? "text-red-300" : ""} />
                  </Button>
                )}
              </div>
            </TableCell>
          </TableRow>
        );
      })}
    </DataTable>
  );
}
