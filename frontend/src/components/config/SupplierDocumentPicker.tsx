import { useEffect, useId, useRef, useState } from 'react';
import { Download, FileText, Loader2, Trash2, Upload } from 'lucide-react';
import { Button } from '../ui/Button';
import { Input, Select } from '../ui/Form';
import * as api from '../../api/config';
import type { SupplierDocument } from '../../types';

/**
 * El proveedor y el documento de un paquete «Por proveedor» (spec 060), los dos opcionales: se elige el
 * proveedor y, de sus documentos ya guardados, uno; o se sube uno nuevo, que queda elegido. Un documento no se edita ni se reemplaza: para
 * cambiarlo se sube otro. Borrar uno que algún paquete o venta usa lo rechaza el servidor (409) y se muestra
 * su motivo.
 */

// El límite del middleware de subida del servidor (`middleware/upload.js`).
const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPT = '.pdf,.jpg,.jpeg,.png,.doc,.docx';

const errorMessage = (err: any, fallback: string) => err?.response?.data?.error?.message || fallback;

const formatSize = (bytes: number) => (bytes >= 1024 * 1024
  ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  : `${Math.max(1, Math.round(bytes / 1024))} KB`);

const withoutExtension = (fileName: string) => fileName.replace(/\.[^.]+$/, '');

// Lo que se puede enviar al cliente: PDF e imágenes, como en el servidor (`utils/supplierDocument.js::isSendable`).
const isShareableType = (mimeType: string) => ['application/pdf', 'image/jpeg', 'image/png'].includes(mimeType);

interface Props {
  suppliers: { id: number; name: string }[];
  /** El documento elegido (`supplierDocumentId`). */
  value?: number | null;
  /** Al editar: el documento que ya tiene el paquete, para preseleccionar su proveedor. */
  initialDocument?: SupplierDocument;
  /** Al editar uno sin documento: su proveedor. */
  initialSupplierId?: number | null;
  onChange: (documentId: number | null) => void;
  /** El proveedor elegido, que el paquete guarda aunque no lleve documento. */
  onSupplierChange: (supplierId: number | null) => void;
  error?: string;
}

export function SupplierDocumentPicker({ suppliers, value, initialDocument, initialSupplierId, onChange, onSupplierChange, error }: Props) {
  const ids = useId();
  const [supplierId, setSupplierId] = useState<number | null>(
    // El proveedor vigente del formulario manda (también `null`, «sin proveedor»): el del documento con que se
    // abrió el paquete solo vale si el formulario todavía no tiene ninguno. Si no, al volver de «Propio» el
    // selector mostraba el proveedor del documento anterior y se guardaba otro.
    () => (initialSupplierId !== undefined
      ? initialSupplierId
      : suppliers.find(s => s.name === initialDocument?.supplier)?.id ?? null),
  );
  const [documents, setDocuments] = useState<SupplierDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  // Si el documento nuevo se puede enviar al cliente: por defecto no, porque puede traer las tarifas netas.
  const [shareWithClient, setShareWithClient] = useState(false);
  const [togglingShare, setTogglingShare] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState<number | null>(null);
  // El proveedor elegido ahora: una subida que responde tarde, de otro proveedor, no se elige (spec 060).
  const activeSupplier = useRef<number | null>(supplierId);
  // Si el formulario se cerró, lo que responde tarde no toca nada: `onChange` escribe en el formulario abierto
  // en ese momento, que puede ser el de otro paquete. Se marca dentro del efecto para que el doble montaje del
  // modo estricto no lo deje en falso.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!supplierId) { setDocuments([]); return; }
    let alive = true;
    setLoading(true);
    setLoadError(null);
    api.listSupplierDocuments(supplierId)
      .then(list => { if (alive) setDocuments(list); })
      .catch(err => { if (alive) setLoadError(errorMessage(err, 'No se pudieron cargar los documentos del proveedor')); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [supplierId]);

  const chooseSupplier = (raw: string) => {
    activeSupplier.current = raw ? Number(raw) : null;
    setSupplierId(activeSupplier.current);
    onSupplierChange(activeSupplier.current);
    setConfirmingDelete(null);
    setActionError(null);
    // Un documento es de un solo proveedor: al cambiarlo, el elegido deja de valer.
    onChange(null);
  };

  const chooseFile = (picked: File | null) => {
    setActionError(null);
    if (picked && picked.size > MAX_BYTES) {
      setFile(null);
      setActionError('El archivo pesa más de 5 MB');
      return;
    }
    setFile(picked);
    if (picked && !name.trim()) setName(withoutExtension(picked.name));
  };

  const upload = async () => {
    if (!supplierId || !file || !name.trim()) return;
    const uploadedFor = supplierId;
    setUploading(true);
    setActionError(null);
    try {
      const created = await api.uploadSupplierDocument(uploadedFor, name.trim(), file, shareWithClient && isShareableType(file.type));
      // El selector se bloquea mientras sube; si aun así el proveedor cambió, no se elige un documento de otro.
      if (!mounted.current || activeSupplier.current !== uploadedFor) return;
      setDocuments(prev => [created, ...prev]);
      onChange(created.id);
      setFile(null);
      setName('');
      setShareWithClient(false);
    } catch (err) {
      if (mounted.current) setActionError(errorMessage(err, 'No se pudo subir el documento'));
    } finally {
      if (mounted.current) setUploading(false);
    }
  };

  const download = async (id: number) => {
    setActionError(null);
    try {
      const { url } = await api.getSupplierDocumentUrl(id);
      if (!mounted.current) return;
      // Navegar y no `window.open`: tras el `await` el bloqueador de ventanas emergentes lo frenaría. La URL
      // responde como adjunto, así que la página no se va.
      window.location.assign(url);
    } catch (err) {
      if (mounted.current) setActionError(errorMessage(err, 'No se pudo abrir el documento'));
    }
  };

  const toggleShare = async (doc: SupplierDocument) => {
    setTogglingShare(doc.id);
    setActionError(null);
    try {
      const updated = await api.updateSupplierDocument(doc.id, !doc.shareWithClient);
      if (!mounted.current) return;
      setDocuments(prev => prev.map(d => (d.id === doc.id ? { ...d, ...updated } : d)));
    } catch (err) {
      if (mounted.current) setActionError(errorMessage(err, 'No se pudo cambiar el documento'));
    } finally {
      if (mounted.current) setTogglingShare(null);
    }
  };

  const remove = async (id: number) => {
    setActionError(null);
    try {
      await api.deleteSupplierDocument(id);
      if (!mounted.current) return;
      setDocuments(prev => prev.filter(d => d.id !== id));
      if (value === id) onChange(null);
    } catch (err) {
      if (mounted.current) setActionError(errorMessage(err, 'No se pudo eliminar el documento'));
    } finally {
      if (mounted.current) setConfirmingDelete(null);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-gray-100 bg-gray-50 p-4 dark:border-slate-800 dark:bg-slate-900/40">
      <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-primary dark:text-accent">
        <FileText size={14} aria-hidden="true" /> Proveedor y documento
      </h4>
      <p className="text-xs text-slate-600 dark:text-slate-300">
        Los dos son opcionales: el documento es la cotización o el tarifario que mandó el proveedor.
      </p>

      <div>
        <label htmlFor={`${ids}-supplier`} className="mb-1 block text-sm font-medium text-gray-700 dark:text-slate-200">Proveedor</label>
        <Select id={`${ids}-supplier`} value={supplierId ? String(supplierId) : ''} onChange={e => chooseSupplier(e.target.value)} disabled={uploading}>
          <option value="">Sin proveedor</option>
          {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      </div>

      {supplierId && (
        <fieldset aria-describedby={error ? `${ids}-error` : undefined}>
          <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-slate-200">Documento (opcional)</legend>
          {loading ? (
            <p className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
              <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Cargando documentos…
            </p>
          ) : loadError ? (
            <p role="alert" className="text-sm text-red-600">{loadError}</p>
          ) : documents.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">Este proveedor aún no tiene documentos: puedes guardar el paquete sin documento o subir uno abajo.</p>
          ) : (
            <ul className="space-y-2">
              <li
                className={`flex items-center gap-3 rounded-lg border p-3 ${!value
                  ? 'border-primary bg-primary/5 dark:border-accent dark:bg-accent/10'
                  : 'border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-900'}`}
              >
                <input
                  type="radio"
                  id={`${ids}-doc-none`}
                  name={`${ids}-document`}
                  checked={!value}
                  onChange={() => onChange(null)}
                  className="h-4 w-4 accent-primary"
                />
                <label htmlFor={`${ids}-doc-none`} className="flex-1 cursor-pointer text-sm text-slate-700 dark:text-slate-200">Sin documento</label>
              </li>
              {documents.map(doc => (
                <li
                  key={doc.id}
                  className={`flex items-center gap-3 rounded-lg border p-3 ${value === doc.id
                    ? 'border-primary bg-primary/5 dark:border-accent dark:bg-accent/10'
                    : 'border-gray-200 bg-white dark:border-slate-700 dark:bg-slate-900'}`}
                >
                  <input
                    type="radio"
                    id={`${ids}-doc-${doc.id}`}
                    name={`${ids}-document`}
                    checked={value === doc.id}
                    onChange={() => onChange(doc.id)}
                    className="h-4 w-4 accent-primary"
                  />
                  <label htmlFor={`${ids}-doc-${doc.id}`} className="min-w-0 flex-1 cursor-pointer">
                    <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">{doc.name}</span>
                    <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                      {doc.fileName} · {formatSize(doc.size)} · {doc.sendable ? 'Se puede enviar al cliente' : isShareableType(doc.mimeType) ? 'Solo interno' : 'Solo interno (Word)'}
                    </span>
                  </label>
                  {isShareableType(doc.mimeType) ? (
                    <button
                      type="button"
                      onClick={() => toggleShare(doc)}
                      disabled={togglingShare === doc.id}
                      aria-pressed={doc.shareWithClient}
                      title={doc.shareWithClient ? 'Dejar de enviarlo al cliente' : 'Permitir enviarlo al cliente'}
                      className="shrink-0 rounded-lg border border-gray-200 px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {doc.shareWithClient ? 'No enviar' : 'Enviable'}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => download(doc.id)}
                    aria-label={`Descargar ${doc.name}`}
                    title="Descargar"
                    className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-white"
                  >
                    <Download size={16} aria-hidden="true" />
                  </button>
                  {confirmingDelete === doc.id ? (
                    <span className="flex items-center gap-1 text-xs">
                      <span className="text-slate-600 dark:text-slate-300">¿Eliminar?</span>
                      <button type="button" onClick={() => remove(doc.id)} className="rounded px-2 py-1 font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950">Sí</button>
                      <button type="button" onClick={() => setConfirmingDelete(null)} className="rounded px-2 py-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">No</button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(doc.id)}
                      aria-label={`Eliminar ${doc.name}`}
                      title="Eliminar"
                      className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950"
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      )}

      {supplierId && (
        <div className="space-y-3 rounded-lg border border-dashed border-gray-300 p-3 dark:border-slate-700">
          <p className="text-sm font-medium text-gray-700 dark:text-slate-200">Subir un documento nuevo</p>
          <div>
            <label htmlFor={`${ids}-file`} className="mb-1 block text-xs text-slate-600 dark:text-slate-300">
              Archivo: PDF, JPG, PNG, DOC o DOCX, hasta 5 MB. Solo PDF e imágenes se pueden enviar al cliente.
            </label>
            <input
              id={`${ids}-file`}
              type="file"
              accept={ACCEPT}
              onChange={e => chooseFile(e.target.files?.[0] || null)}
              className="block w-full text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-primary/10 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-primary dark:text-slate-200 dark:file:bg-accent/15 dark:file:text-accent"
            />
          </div>
          <div>
            <label htmlFor={`${ids}-name`} className="mb-1 block text-xs text-slate-600 dark:text-slate-300">Nombre con que se elegirá</label>
            <Input id={`${ids}-name`} value={name} maxLength={120} onChange={e => setName(e.target.value)} placeholder="Ej. Tarifario Hotel Sol 2027" />
          </div>
          <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={shareWithClient && (!file || isShareableType(file.type))}
              onChange={e => setShareWithClient(e.target.checked)}
              disabled={Boolean(file) && !isShareableType(file!.type)}
              className="mt-0.5 h-4 w-4 accent-primary"
            />
            <span>
              Se puede enviar al cliente con el voucher. Márcalo solo si no trae las tarifas netas de la agencia
              (por ejemplo, una muestra de lo que incluye el paquete). Un Word nunca se envía.
            </span>
          </label>
          <Button type="button" variant="secondary" size="sm" onClick={upload} disabled={!file || !name.trim() || uploading}>
            {uploading ? <Loader2 size={14} className="mr-1 animate-spin" aria-hidden="true" /> : <Upload size={14} className="mr-1" aria-hidden="true" />}
            {uploading ? 'Subiendo…' : 'Subir y elegir'}
          </Button>
        </div>
      )}

      {actionError && <p role="alert" className="text-sm text-red-600">{actionError}</p>}
      {error && <p id={`${ids}-error`} role="alert" className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
