import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, RefreshCw, TriangleAlert } from "lucide-react";
import * as api from "../../api";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { useData } from "../../context/DataContext";
import { ProductFormsModal, PRODUCT_MAP } from "./wizard/ProductFormsModal";
import { INITIAL_FORM, WizardFormData, resolveField, type SetField } from "./wizardData";
import { hayImporteInvalido, useTicketCatalogIds } from "../../utils/ticketForm";
import { MENSAJES } from "../../utils/ticketRules";
import type { CorrectionResult, FlightLeg, LineCorrection, SaleProductId } from "../../types";

interface CorrectServiceModalProps {
  isOpen: boolean;
  saleId: number;
  lineId: string;
  onClose: () => void;
  /** Tras guardar: la venta cambió (o no) y quien llama recarga lo que muestra. */
  onSaved: (result: CorrectionResult) => void;
}

type Aviso =
  | { tipo: "conflicto"; mensaje: string }
  | { tipo: "error"; mensaje: string; campos?: { field: string; message: string }[] }
  | { tipo: "borrado"; tramos: string[] };

// Los tramos de un tiquete del formulario, en el orden en que se guardan.
const tramosDe = (t: any): FlightLeg[] => [
  ...(t?.legs || []), ...(t?.outboundStops || []), ...(t?.returnLeg ? [t.returnLeg] : []), ...(t?.returnStops || []),
];
const rutaDe = (l: FlightLeg) => (l.origin && l.destination ? `${l.origin} → ${l.destination}` : "sin ruta");

// Dónde está el campo de un error del servidor, dicho para la persona: «item.passengers.1.clientId» es «Pasajero 2».
const LISTAS: Record<string, string> = {
  passengers: "Pasajero", legs: "Tramo", outboundStops: "Escala de ida", returnStops: "Escala de vuelta",
};
const lugarDe = (field: string) => {
  const partes = field.replace(/^item\./, "").split(".");
  const i = partes.findIndex((p, j) => LISTAS[p] && /^\d+$/.test(partes[j + 1] ?? ""));
  if (i >= 0) return `${LISTAS[partes[i]]} ${Number(partes[i + 1]) + 1}`;
  return partes[0] === "returnLeg" ? "Vuelo de vuelta" : "";
};
// Cada aviso una sola vez: el mismo error puede llegar de dos validaciones con dos rutas.
const avisosDe = (campos: { field: string; message: string }[]) =>
  [...new Set(campos.map(c => { const lugar = lugarDe(c.field); return lugar ? `${lugar}: ${c.message}` : c.message; }))];

/**
 * Corregir UN servicio de una venta ya creada (spec 045), con el mismo formulario de su categoría que
 * usan el asistente y las cotizaciones. Lo bloqueado por el check-in se ve bloqueado; el servidor
 * aplica igualmente todas las reglas, y aquí se muestran sus rechazos (409, 422 por campo, 400).
 */
export default function CorrectServiceModal({ isOpen, saleId, lineId, onClose, onSaved }: CorrectServiceModalProps) {
  const { data } = useData();
  const [linea, setLinea] = useState<LineCorrection | null>(null);
  const [draft, setDraft] = useState<WizardFormData | null>(null);
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setAviso(null);
    try {
      const l = await api.getLineForCorrection(saleId, lineId);
      setLinea(l);
      // Un borrador del asistente con solo este servicio, para reutilizar `ProductFormsModal` tal cual.
      setDraft({ ...INITIAL_FORM, selectedProducts: [l.category], [PRODUCT_MAP[l.category].key]: [l.item] } as WizardFormData);
    } catch (err: any) {
      setAviso({ tipo: "error", mensaje: err?.response?.data?.error?.message || "No se pudo abrir el servicio para corregirlo" });
    } finally {
      setCargando(false);
    }
  }, [saleId, lineId]);

  useEffect(() => {
    if (isOpen) cargar();
    else { setLinea(null); setDraft(null); setAviso(null); }
  }, [isOpen, cargar]);

  const categoria = linea?.category as SaleProductId | undefined;
  const clave = categoria ? PRODUCT_MAP[categoria].key : null;
  const item = draft && clave ? ((draft as any)[clave] || [])[0] : null;

  // Tramos guardados con documentos de check-in que el formulario ya no trae: se borrarían al guardar.
  const tramosConDocumentosQueSeBorran = useMemo(() => {
    if (!linea || categoria !== "ticket" || !item) return [];
    const quedan = new Set(tramosDe(item).map(l => l.id).filter(Boolean));
    return tramosDe(linea.item).filter(l => l.id && linea.legsWithCheckinDocs.includes(l.id) && !quedan.has(l.id)).map(rutaDe);
  }, [linea, categoria, item]);

  const guardar = async (confirmado = false) => {
    if (!linea || !item) return;
    // Un importe mal escrito viajaría como `null` y el servidor lo daría por vacío (spec 076).
    if (categoria === "ticket" && hayImporteInvalido([item])) {
      setAviso({ tipo: "error", mensaje: `Cada importe debe ser un ${MENSAJES.importe}.` });
      return;
    }
    if (!confirmado && tramosConDocumentosQueSeBorran.length) {
      setAviso({ tipo: "borrado", tramos: tramosConDocumentosQueSeBorran });
      return;
    }
    setGuardando(true);
    setAviso(null);
    try {
      const result = await api.correctLine(saleId, lineId, linea.version, item);
      onSaved(result);
    } catch (err: any) {
      const error = err?.response?.data?.error;
      if (err?.response?.status === 409) {
        setAviso({ tipo: "conflicto", mensaje: error?.message || "Esta venta cambió mientras la editabas, recárgala" });
      } else {
        setAviso({ tipo: "error", mensaje: error?.message || "No se pudo guardar la corrección", campos: error?.details });
      }
    } finally {
      setGuardando(false);
    }
  };

  const set: SetField = (field, val) => setDraft(prev => (prev ? { ...prev, [field]: resolveField(val, prev[field]) } : prev));
  useTicketCatalogIds(draft?.tickets, data.config, set, data.clients);

  // El aviso sale arriba del formulario y el botón de guardar está abajo: se lleva a la vista al aparecer.
  const avisoRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (aviso) avisoRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [aviso]);

  const notice = aviso ? (
    <div ref={avisoRef} role="alert" className={`mb-5 rounded-xl border px-4 py-3 text-sm ${
      aviso.tipo === "error"
        ? "border-red-200 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-900/20 dark:text-red-300"
        : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-900/20 dark:text-amber-200"
    }`}>
      {aviso.tipo === "conflicto" ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2"><AlertCircle size={16} className="shrink-0" />{aviso.mensaje}</span>
          <Button type="button" variant="outline" size="sm" onClick={cargar} className="gap-1.5">
            <RefreshCw size={14} /> Recargar
          </Button>
        </div>
      ) : aviso.tipo === "borrado" ? (
        <div className="space-y-2">
          <p className="flex items-start gap-2 font-medium">
            <TriangleAlert size={16} className="shrink-0 mt-0.5" />
            Se borrará {aviso.tramos.length === 1 ? "el tramo" : "los tramos"} {aviso.tramos.join(", ")} con sus documentos de check-in.
          </p>
          <div className="flex gap-2">
            <Button type="button" size="sm" onClick={() => guardar(true)} disabled={guardando}>Guardar de todos modos</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setAviso(null)}>Revisar</Button>
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <p className="flex items-start gap-2 font-medium">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            {aviso.campos?.length ? "Revisa estos datos antes de guardar:" : aviso.mensaje}
          </p>
          {aviso.campos?.length ? (
            <ul className="list-disc pl-9 text-xs space-y-0.5">
              {avisosDe(aviso.campos).map(texto => <li key={texto}>{texto}</li>)}
            </ul>
          ) : null}
        </div>
      )}
    </div>
  ) : null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="" size="panel">
      <div className="flex flex-col h-full">
        {linea && draft && categoria ? (
          <ProductFormsModal
            activeForm={categoria}
            activeIdx={0}
            form={draft}
            data={data}
            set={set}
            onCloseForm={onClose}
            triggerError={(msg) => setAviso({ tipo: "error", mensaje: msg })}
            correction={{ lock: linea.lock, onSave: () => guardar(), saving: guardando, notice }}
          />
        ) : (
          <div className="p-6 text-sm text-accent dark:text-slate-400">
            {cargando ? "Cargando el servicio…" : notice}
            {!cargando ? <Button type="button" variant="outline" onClick={onClose} className="mt-2">Cerrar</Button> : null}
          </div>
        )}
      </div>
    </Modal>
  );
}
