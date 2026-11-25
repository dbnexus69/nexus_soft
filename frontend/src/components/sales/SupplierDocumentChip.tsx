import { useState } from "react";
import { Download, FileText, Loader2 } from "lucide-react";
import * as api from "../../api";
import type { SupplierDocument } from "../../types";

/**
 * El documento del proveedor de una línea de paquete (spec 060): en el formulario de la venta y en su detalle.
 * Se baja por Configuración: un documento en uso no se puede borrar, así que sigue disponible.
 */
export function SupplierDocumentChip({ document }: { document: SupplierDocument }) {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setOpening(true);
    setError(null);
    try {
      const { url } = await api.getSupplierDocumentUrl(document.id);
      // Navegar y no `window.open`: tras el `await` el bloqueador de ventanas emergentes lo frenaría.
      window.location.assign(url);
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || 'No se pudo abrir el documento');
    } finally {
      setOpening(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/15 bg-primary/5 p-3 dark:border-accent/20 dark:bg-accent/10">
      <FileText size={18} className="shrink-0 text-primary dark:text-accent" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {/* El rótulo lo separa de los «Vouchers de la reserva» de la línea (spec 061), que son de esta venta. */}
        <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Documento del proveedor (catálogo)</p>
        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{document.name}</p>
        <p className="truncate text-xs text-slate-600 dark:text-slate-300">
          {document.fileName} · {document.sendable ? 'se puede enviar al cliente con el voucher' : 'documento interno'}
        </p>
      </div>
      <button
        type="button"
        onClick={open}
        disabled={opening}
        className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold text-primary hover:bg-white disabled:opacity-50 dark:text-accent dark:hover:bg-slate-800"
      >
        {opening ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}
        Descargar
      </button>
      {error && <p role="alert" className="w-full text-sm text-red-600">{error}</p>}
    </div>
  );
}
