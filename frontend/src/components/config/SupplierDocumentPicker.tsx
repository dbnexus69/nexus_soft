import { useEffect, useRef, useState } from "react";
import { FileText, Upload } from "lucide-react";
import { FormField, Combobox } from "../ui/Form";
import * as api from "../../api";
import type { SupplierDocument } from "../../api";

interface Supplier { id: number; name: string }

// El valor de cada opción lleva prefijo: el `Combobox` entrega también el texto que se escribe, y sin él escribir «12»
// elegía al proveedor con id 12 (lo mismo que `pkg:` en el selector de paquetes).
const optionValue = (id: number | string) => `sup:${id}`;

/**
 * Proveedor + documento de un paquete "Por proveedor" (spec 065). El documento no se lee ni se
 * prellena nada con él: es solo respaldo del paquete.
 *
 * El proveedor viaja por id: una agencia puede tener dos proveedores con el mismo nombre. El `Combobox` guarda el id
 * como valor y enseña el nombre.
 */
export function SupplierDocumentPicker({
  suppliers, supplierId, documentId, onChange,
}: {
  suppliers: Supplier[];
  supplierId: string;
  documentId: string;
  onChange: (next: { supplierId: string; documentId: string }) => void;
}) {
  const [docs, setDocs] = useState<SupplierDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!supplierId) { setDocs([]); return; }
    let cancelado = false;
    setLoading(true);
    setError("");
    api.listSupplierDocuments(Number(supplierId))
      .then(lista => { if (!cancelado) setDocs(lista); })
      .catch(() => { if (!cancelado) setError("No se pudieron cargar los documentos de este proveedor"); })
      .finally(() => { if (!cancelado) setLoading(false); });
    return () => { cancelado = true; };
  }, [supplierId]);

  const handleUpload = async (file: File) => {
    if (!supplierId) return;
    setUploading(true);
    setError("");
    try {
      const doc = await api.uploadSupplierDocument(Number(supplierId), file);
      setDocs(prev => [doc, ...prev]);
      onChange({ supplierId, documentId: String(doc.id) });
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
          value={supplierId ? optionValue(supplierId) : ""}
          // Mientras se escribe, el `Combobox` entrega el texto: solo el valor de una opción elige proveedor.
          onChange={(val) => {
            const elegido = suppliers.find(s => optionValue(s.id) === val);
            onChange({ supplierId: elegido ? String(elegido.id) : "", documentId: "" });
          }}
          options={suppliers.map(s => ({ value: optionValue(s.id), label: s.name }))}
          placeholder="Seleccionar proveedor..."
        />
      </FormField>

      {supplierId && (
        <FormField label="Documento">
          <div className="space-y-2">
            {loading && <p className="text-xs text-gray-400">Cargando documentos...</p>}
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
                  onChange={() => onChange({ supplierId, documentId: String(d.id) })}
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
              className="w-full flex items-center gap-2 text-sm px-3 py-2 rounded-lg border border-dashed border-gray-300 text-slate-600 hover:border-primary hover:text-primary disabled:opacity-50 dark:text-slate-300"
            >
              <Upload size={14} aria-hidden="true" />
              {uploading ? "Subiendo…" : docs.length ? "Subir otro documento" : "Subir el documento del proveedor"}
              <span className="ml-auto text-xs text-slate-500 dark:text-slate-400">PDF, imagen o Word · máx. 5 MB</span>
            </button>
            {error && <p className="text-xs text-red-500">{error}</p>}
          </div>
        </FormField>
      )}
    </div>
  );
}
