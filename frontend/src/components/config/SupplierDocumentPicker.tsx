import { useEffect, useRef, useState } from "react";
import { FileText, Upload } from "lucide-react";
import { FormField, Combobox } from "../ui/Form";
import * as api from "../../api";
import type { SupplierDocument } from "../../api";

interface Supplier { id: number; name: string }

/**
 * Proveedor + documento de un paquete "Por proveedor" (spec 060). El documento no se lee ni se
 * prellena nada con él: es solo respaldo, visible mientras se llena el resto del paquete a mano.
 *
 * El proveedor viaja por nombre, no por id: `Combobox` (`ui/Form.tsx`) solo da nombres, igual que el
 * resto de campos de proveedor de este mismo formulario (ej. "Alojamiento").
 */
export function SupplierDocumentPicker({
  suppliers, supplierName, documentId, onChange,
}: {
  suppliers: Supplier[];
  supplierName: string;
  documentId: string;
  onChange: (next: { supplierName: string; documentId: string }) => void;
}) {
  const [docs, setDocs] = useState<SupplierDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!supplierName) { setDocs([]); return; }
    let cancelado = false;
    setLoading(true);
    setError("");
    api.listSupplierDocuments(supplierName)
      .then(lista => { if (!cancelado) setDocs(lista); })
      .catch(() => { if (!cancelado) setError("No se pudieron cargar los documentos de este proveedor"); })
      .finally(() => { if (!cancelado) setLoading(false); });
    return () => { cancelado = true; };
  }, [supplierName]);

  const handleUpload = async (file: File) => {
    if (!supplierName) return;
    setUploading(true);
    setError("");
    try {
      const doc = await api.uploadSupplierDocument(supplierName, file);
      setDocs(prev => [doc, ...prev]);
      onChange({ supplierName, documentId: String(doc.id) });
    } catch {
      setError("No se pudo subir el documento (revisa el formato y que pese menos de 5 MB)");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-4">
      <FormField label="Proveedor">
        <Combobox
          value={supplierName}
          onChange={(val) => onChange({ supplierName: val, documentId: "" })}
          options={suppliers.map(s => ({ value: s.name, label: s.name }))}
          placeholder="Seleccionar proveedor..."
        />
      </FormField>

      {supplierName && (
        <FormField label="Documento">
          <div className="space-y-2">
            {loading && <p className="text-xs text-gray-400">Cargando documentos...</p>}
            {!loading && docs.length === 0 && (
              <p className="text-xs text-gray-400">Este proveedor todavía no tiene documentos subidos.</p>
            )}
            {docs.map(d => (
              <label
                key={d.id}
                className={`flex items-center gap-2 text-sm p-2 rounded-lg border cursor-pointer ${
                  documentId === String(d.id) ? "border-primary bg-primary/5" : "border-gray-200"
                }`}
              >
                <input
                  type="radio"
                  name="supplierDocument"
                  checked={documentId === String(d.id)}
                  onChange={() => onChange({ supplierName, documentId: String(d.id) })}
                />
                <FileText size={14} className="text-gray-400 shrink-0" />
                <span className="truncate">{d.name}</span>
              </label>
            ))}

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
              className="hidden"
              onChange={e => e.target.files?.[0] && handleUpload(e.target.files[0])}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 text-sm p-2 rounded-lg border border-dashed border-gray-300 text-gray-500 hover:border-primary hover:text-primary disabled:opacity-50"
            >
              <Upload size={14} /> {uploading ? "Subiendo..." : "Subir un documento nuevo"}
            </button>
            {error && <p className="text-xs text-red-500">{error}</p>}
          </div>
        </FormField>
      )}
    </div>
  );
}
