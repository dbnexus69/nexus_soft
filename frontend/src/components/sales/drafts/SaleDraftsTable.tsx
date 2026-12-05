import { CheckCircle2, CircleDashed, PencilLine, Trash2 } from "lucide-react";
import { Badge } from "../../ui/Badge";
import { TableRow, TableCell } from "../../ui/Table";
import { DataTable } from "../../ui/DataTable";
import { Button } from "../../ui/Button";
import { RowActionsMenu } from "../../ui/RowActionsMenu";
import { formatCurrency, formatDate } from "../../../utils/formatters";
import type { SaleDraftSummary } from "../../../api/saleDrafts";

interface SaleDraftsTableProps {
  drafts: SaleDraftSummary[];
  loading?: boolean;
  onContinue: (draft: SaleDraftSummary) => void;
  /** Solo en los listos: registrar la venta sin abrir el asistente (la pantalla confirma y revalida). */
  onRegister: (draft: SaleDraftSummary) => void;
  onDiscard: (draft: SaleDraftSummary) => void;
  /** El borrador que se está registrando: su botón muestra la espera y los demás no se pueden registrar a la vez. */
  registeringId?: number | null;
}

/**
 * Los borradores de venta propios (spec 068). Solo presentación: abrir, registrar y descartar los decide la pantalla.
 * El estado es texto con icono, no solo color: «Lista para registrar» o «Incompleto».
 * Sin paginación: son como mucho 20 (`backend/src/services/saleDrafts/rules.js`).
 */
export default function SaleDraftsTable({ drafts, loading = false, onContinue, onRegister, onDiscard, registeringId = null }: SaleDraftsTableProps) {
  return (
    <DataTable
      label="Borradores de venta"
      loading={loading}
      emptyMessage="No tienes borradores. En el asistente de venta, «Guardar borrador» guarda una venta a medias para terminarla después."
      columns={[
        { key: 'client', label: 'Cliente' },
        { key: 'status', label: 'Estado' },
        { key: 'services', label: 'Servicios' },
        { key: 'total', label: 'Total' },
        { key: 'updated', label: 'Última edición' },
        { key: 'actions', label: 'Acciones', align: 'right' },
      ]}
    >
      {drafts.map((draft) => {
        const client = draft.clientName || "Sin cliente";
        return (
          <TableRow key={draft.id}>
            <TableCell>
              <span className={draft.clientName ? "font-medium text-slate-800 dark:text-slate-100" : "text-slate-500 dark:text-slate-400"}>
                {client}
              </span>
            </TableCell>
            <TableCell>
              {draft.isReady ? (
                <Badge variant="pagado" className="items-center gap-1">
                  <CheckCircle2 size={12} aria-hidden="true" />
                  Lista para registrar
                </Badge>
              ) : (
                <Badge variant="accent" className="items-center gap-1">
                  <CircleDashed size={12} aria-hidden="true" />
                  Incompleto
                </Badge>
              )}
            </TableCell>
            <TableCell className="tabular-nums">{draft.servicesCount}</TableCell>
            <TableCell className="tabular-nums">{draft.total > 0 ? formatCurrency(draft.total) : "—"}</TableCell>
            <TableCell className="text-xs text-slate-500 dark:text-slate-400">
              {formatDate(draft.updatedDate)} {draft.updatedTime}
            </TableCell>
            <TableCell className="text-right">
              <div className="flex items-center justify-end gap-1.5">
                {draft.isReady && (
                  <Button
                    type="button"
                    onClick={() => onRegister(draft)}
                    disabled={registeringId !== null}
                    aria-label={`Registrar la venta del borrador de ${client}`}
                    className="py-2 text-xs"
                  >
                    {registeringId === draft.id ? "Registrando…" : "Registrar venta"}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onContinue(draft)}
                  disabled={registeringId === draft.id}
                  aria-label={`Continuar el borrador de ${client}`}
                  className="gap-1.5 py-2 text-xs"
                >
                  <PencilLine size={14} aria-hidden="true" />
                  Continuar
                </Button>
                <RowActionsMenu
                  label={`Más acciones para el borrador de ${client}`}
                  items={[{ label: "Descartar", icon: Trash2, danger: true, onSelect: () => onDiscard(draft) }]}
                />
              </div>
            </TableCell>
          </TableRow>
        );
      })}
    </DataTable>
  );
}
