import { useState } from 'react';
import { Download, FileText, Loader2 } from 'lucide-react';
import * as api from '../../api/config';
import type { SupplierDocument } from '../../types';

/**
 * El documento de un paquete «Por proveedor» en su detalle (spec 060): qué es, de qué proveedor, si se puede
 * enviar al cliente y un botón para bajarlo. Ocupa el lugar de vuelo, alojamiento e incluidos.
 */
export function PackageDocumentCard({ document }: { document?: SupplierDocument }) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!document) {
    return <p className="text-sm text-slate-500 dark:text-slate-400">Este paquete no tiene documento.</p>;
  }

  const download = async () => {
    setDownloading(true);
    setError(null);
    try {
      const { url } = await api.getSupplierDocumentUrl(document.id);
      // Navegar y no `window.open`: tras el `await` el bloqueador de ventanas emergentes lo frenaría.
      window.location.assign(url);
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || 'No se pudo abrir el documento');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="rounded-2xl border border-gray-border bg-slate-100/70 p-5 dark:bg-white/[0.04]">
      <h4 className="mb-4 flex items-center gap-2 text-sm font-bold text-primary dark:text-accent">
        <FileText size={16} aria-hidden="true" /> Documento del proveedor
      </h4>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-gray-800 dark:text-slate-100">{document.name}</p>
          <p className="truncate text-xs text-gray-500 dark:text-slate-400">
            {document.supplier ? `${document.supplier} · ` : ''}{document.fileName}
          </p>
          <p className="mt-1 text-xs text-gray-600 dark:text-slate-300">
            {document.sendable
              ? 'Se puede enviar al cliente con el voucher.'
              : 'Documento interno: no se envía al cliente (no está marcado como enviable, o es un Word).'}
          </p>
        </div>
        <button
          type="button"
          onClick={download}
          disabled={downloading}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-gray-border px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-white disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          {downloading ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}
          Descargar
        </button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
    </div>
  );
}
