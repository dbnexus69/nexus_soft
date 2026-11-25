import { useRef, useState } from "react";
import { Download, Loader2, Paperclip, Trash2, Upload } from "lucide-react";
import * as api from "../../../api";
import { MAX_PRODUCT_VOUCHERS, type ProductVoucher } from "../../../types";

/**
 * Los vouchers del proveedor de una línea de la venta (spec 061): internos, hasta 5. En pantalla se llaman
 * «Vouchers de la reserva» para no confundirlos con el «Documento del proveedor (catálogo)» de un paquete por
 * proveedor (spec 060), que es del catálogo y no de esta venta. Se bajan con URL firmada;
 * quien puede (la regla del servidor: crear ventas y que sea suya, o editar ventas en «todas») agrega y quita.
 */

// El límite por archivo del middleware de subida del servidor (`middleware/upload.js`).
const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.doc,.docx";

const errorMessage = (err: any, fallback: string) => err?.response?.data?.error?.message || fallback;

interface Props {
  saleId: number;
  detalleId: string;
  vouchers: ProductVoucher[];
  canManage: boolean;
  /** Tras agregar o quitar: la lista de la venta se vuelve a pedir. */
  onChanged: () => void;
}

export function LineVouchers({ saleId, detalleId, vouchers, canManage, onChanged }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<number | "upload" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);

  if (!vouchers.length && !canManage) return null;

  const download = async (id: number) => {
    setBusy(id);
    setError(null);
    try {
      const { url } = await api.getProductVoucherUrl(saleId, id);
      // Navegar y no `window.open`: tras el `await` el bloqueador de ventanas emergentes lo frenaría. La URL
      // responde como adjunto, así que la página no se va.
      window.location.assign(url);
    } catch (err) {
      setError(errorMessage(err, "No se pudo bajar el voucher"));
    } finally {
      setBusy(null);
    }
  };

  const upload = async (files: FileList | null) => {
    const file = files?.[0];
    if (inputRef.current) inputRef.current.value = "";
    if (!file) return;
    if (file.size > MAX_BYTES) { setError(`«${file.name}» pesa más de 5 MB`); return; }
    setBusy("upload");
    setError(null);
    try {
      await api.uploadProductVoucher(saleId, detalleId, file, file.name);
      onChanged();
    } catch (err) {
      setError(errorMessage(err, "No se pudo subir el voucher"));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (id: number) => {
    setBusy(id);
    setError(null);
    try {
      await api.deleteProductVoucher(saleId, detalleId, id);
      onChanged();
    } catch (err) {
      setError(errorMessage(err, "No se pudo quitar el voucher"));
    } finally {
      setBusy(null);
      setConfirming(null);
    }
  };

  const full = vouchers.length >= MAX_PRODUCT_VOUCHERS;

  return (
    <div className="mt-4">
      <p className="flex items-center gap-1.5 text-xs text-accent dark:text-slate-500">
        <Paperclip size={13} aria-hidden /> Vouchers de la reserva ({vouchers.length}/{MAX_PRODUCT_VOUCHERS})
      </p>
      {vouchers.length > 0 ? (
        <ul className="mt-1.5 space-y-1">
          {vouchers.map(v => (
            <li key={v.id} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate text-primary dark:text-slate-200">{v.fileName}</span>
              <button
                type="button"
                onClick={() => download(v.id)}
                disabled={busy !== null}
                aria-label={`Bajar ${v.fileName}`}
                title="Bajar"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                {busy === v.id ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Download size={14} aria-hidden />}
              </button>
              {canManage ? (
                confirming === v.id ? (
                  <span className="flex items-center gap-1 text-xs">
                    <span className="text-slate-600 dark:text-slate-300">¿Quitar?</span>
                    <button type="button" onClick={() => remove(v.id)} disabled={busy !== null} className="rounded px-2 py-1 font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950">Sí</button>
                    <button type="button" onClick={() => setConfirming(null)} className="rounded px-2 py-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">No</button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirming(v.id)}
                    disabled={busy !== null}
                    aria-label={`Quitar ${v.fileName}`}
                    title="Quitar"
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950"
                  >
                    <Trash2 size={14} aria-hidden />
                  </button>
                )
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {canManage ? (
        <>
          <input ref={inputRef} type="file" accept={ACCEPT} className="hidden" onChange={e => upload(e.target.files)} aria-hidden tabIndex={-1} />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={full || busy !== null}
            className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-gray-border px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-gray-light disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {busy === "upload" ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Upload size={14} aria-hidden />}
            {full ? `Máximo ${MAX_PRODUCT_VOUCHERS} vouchers` : "Agregar voucher"}
          </button>
          <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">PDF, imagen o Word, hasta 5 MB.</span>
        </>
      ) : null}
      {error ? <p role="alert" className="mt-1.5 text-sm text-red-600">{error}</p> : null}
    </div>
  );
}
