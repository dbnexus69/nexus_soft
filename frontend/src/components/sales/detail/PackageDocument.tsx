import { useEffect, useState } from "react";
import { FileText } from "lucide-react";
import * as api from "../../../api";
import type { TravelPackage } from "../../../types";

type SupplierDocument = NonNullable<TravelPackage["document"]>;

/**
 * El documento de un paquete "Por proveedor" (spec 060) en la vista de solo lectura de una cotización. La
 * línea solo guarda `packageId`: el origen y el documento se piden al catálogo, como en `PlanForm`, así que
 * se ve el documento que el paquete tiene hoy. Una imagen se muestra grande (trae toda la info del paquete,
 * una miniatura no se lee) y abre el documento completo; otro tipo, solo el enlace para abrirlo. Se monta al
 * desplegar el servicio, y la URL firmada dura 5 minutos desde ahí, como las fotos de la línea.
 */
export function PackageDocument({ packageId }: { packageId: number }) {
  const [doc, setDoc] = useState<SupplierDocument | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setDoc(null);
    setUrl(null);
    setFailed(false);
    api.getConfigItem("packages", packageId)
      .then(async (pkg: TravelPackage) => {
        // Un paquete "Propio", o uno sin documento, no tiene nada que mostrar aquí.
        if (!alive || pkg.origin !== "supplier" || !pkg.document) return;
        setDoc(pkg.document);
        const signed = await api.getSupplierDocumentUrl(pkg.document.id);
        if (alive) setUrl(signed.url);
      })
      // Un paquete borrado del catálogo no deja rastro; un documento que no se pudo firmar, sí avisa.
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [packageId]);

  if (!doc) return null;
  if (failed) {
    return <p className="mt-3 text-xs text-red-600 dark:text-red-400">No se pudo cargar el documento del paquete.</p>;
  }
  if (!url) return <p className="mt-3 text-xs text-accent dark:text-slate-400">Cargando el documento del paquete…</p>;

  const isImage = Boolean(doc.mimeType?.startsWith("image/"));
  return (
    <div className="mt-4 space-y-2">
      {isImage ? (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          title="Ver el documento completo"
          className="block w-full rounded-xl border border-gray-border dark:border-slate-700 overflow-hidden hover:opacity-90 transition-opacity"
        >
          <img src={url} alt={doc.name} className="w-full max-h-[80vh] object-contain bg-gray-50 dark:bg-slate-900" />
        </a>
      ) : null}
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1.5 text-sm text-highlight hover:underline"
      >
        <FileText size={14} /> Ver documento del paquete ({doc.name})
      </a>
    </div>
  );
}
