import { useRef } from "react";
import { LuShip, LuFileText, LuUpload, LuFileCheck, LuX, LuSend, LuMapPin } from "react-icons/lu";
import { Users, Trash2, PlusCircle } from "lucide-react";
import { FormField, Input, Combobox, Textarea } from "../../ui/Form";
import { Button } from "../../ui/Button";
import { CruiseData, GuestInfo } from "../../../types";
import { ClientInfoSection, FinancialSection, ImagesField } from "./VoucherField";
import { DatePicker } from "./TicketForm";
import type { AppData } from "../../../types";
import type { ClienteDelFormulario } from "../wizardData";

interface CruiseFormProps {
  cruise: CruiseData;
  mainClient: ClienteDelFormulario;
  data: AppData;
  onChange: (updates: Partial<CruiseData>) => void;
  triggerError?: (msg: string) => void;
  /** Cotizando (spec 007): sin teléfono ni vouchers — no existen todavía. */
  cotizando?: boolean;
  /** Spec 021: para las fotos del servicio, solo mientras se cotiza. */
  quoteId?: number;
  lineId?: string;
}

const CATEGORIAS_CAMAROTE = [
  { value: "Interior", label: "Interior" },
  { value: "Exterior", label: "Exterior / Vista al mar" },
  { value: "Balcón", label: "Balcón" },
  { value: "Suite", label: "Suite" },
];

const PLANES_COMIDA = [
  { value: "Todo incluido", label: "Todo incluido" },
  { value: "Básico", label: "Básico (incluido en el pasaje)" },
  { value: "Ninguno", label: "Ninguno" },
];

export function CruiseForm({ cruise, mainClient, data, onChange, triggerError, cotizando = false, quoteId, lineId }: CruiseFormProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const itinerary = cruise.itinerary || [];

  const addStop = () => {
    onChange({ itinerary: [...itinerary, { port: "", date: "" }] });
  };

  const removeStop = (idx: number) => {
    onChange({ itinerary: itinerary.filter((_, i) => i !== idx) });
  };

  const updateStop = (idx: number, updates: Partial<{ port: string; date: string }>) => {
    const next = [...itinerary];
    next[idx] = { ...next[idx], ...updates };
    onChange({ itinerary: next });
  };

  const addGuest = () => {
    onChange({ guests: [...(cruise.guests || []), { name: "", docType: "CC", docNumber: "" }] });
  };

  const removeGuest = (gIdx: number) => {
    onChange({ guests: (cruise.guests || []).filter((_, i) => i !== gIdx) });
  };

  const updateGuest = (gIdx: number, gUpdates: Partial<GuestInfo>) => {
    const nextGuests = [...(cruise.guests || [])];
    nextGuests[gIdx] = { ...nextGuests[gIdx], ...gUpdates };
    onChange({ guests: nextGuests });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const currentVouchers = cruise.vouchers || [];
      const newVouchers: Array<{ name: string; base64: string }> = [...currentVouchers];
      let filesProcessed = 0;
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === "string" && !newVouchers.some((v) => v.name === file.name)) {
            newVouchers.push({ name: file.name, base64: reader.result });
          }
          filesProcessed++;
          if (filesProcessed === files.length) onChange({ vouchers: newVouchers });
        };
        reader.readAsDataURL(file);
      }
    }
  };

  const removeVoucherFile = (vIdx: number) => {
    const nextVouchers = (cruise.vouchers || []).filter((_, i) => i !== vIdx);
    onChange({ vouchers: nextVouchers.length > 0 ? nextVouchers : undefined });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {mainClient && <ClientInfoSection client={mainClient} />}

      <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-xl border border-gray-100 dark:border-slate-700">
        <h4 className="text-xs font-bold text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
          <LuShip size={14} /> Crucero
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField label="Naviera">
            <Input value={cruise.cruiseLine} onChange={(e) => onChange({ cruiseLine: e.target.value })} placeholder="Royal Caribbean, Costa..." maxLength={80} />
          </FormField>
          <FormField label="Nombre del Barco">
            <Input value={cruise.shipName} onChange={(e) => onChange({ shipName: e.target.value })} placeholder="Symphony of the Seas" maxLength={80} />
          </FormField>
          <FormField label="N° de Reserva (opcional)">
            <Input value={cruise.reservationNumber || ""} onChange={(e) => onChange({ reservationNumber: e.target.value })} placeholder="Pendiente" maxLength={40} />
          </FormField>
          <FormField label="Categoría de Camarote">
            <Combobox value={cruise.cabinCategory} onChange={(val) => onChange({ cabinCategory: val })} options={CATEGORIAS_CAMAROTE} />
          </FormField>
          <FormField label="N° de Camarote (opcional)">
            <Input value={cruise.cabinNumber || ""} onChange={(e) => onChange({ cabinNumber: e.target.value })} placeholder="Vacío = garantizado, sin asignar" maxLength={20} />
          </FormField>
          <FormField label="Noches">
            <Input
              type="text"
              value={cruise.nights ?? ""}
              onChange={(e) => {
                const cleaned = e.target.value.replace(/[^0-9]/g, "").slice(0, 3);
                onChange({ nights: cleaned === "" ? undefined : parseInt(cleaned) });
              }}
            />
          </FormField>
          <FormField label="Plan de Comidas y Bebidas">
            <Combobox value={cruise.diningPlan || ""} onChange={(val) => onChange({ diningPlan: val })} options={PLANES_COMIDA} />
          </FormField>
          <FormField label="Número de Adultos">
            <Input
              type="text"
              value={cruise.adultsCount}
              onChange={(e) => {
                const cleaned = e.target.value.replace(/[^0-9]/g, "").slice(0, 3);
                onChange({ adultsCount: cleaned === "" ? ("" as any) : parseInt(cleaned) });
              }}
            />
          </FormField>
          <FormField label="Número de Niños">
            <Input
              type="text"
              value={cruise.childrenCount}
              onChange={(e) => {
                const cleaned = e.target.value.replace(/[^0-9]/g, "").slice(0, 3);
                onChange({ childrenCount: cleaned === "" ? ("" as any) : parseInt(cleaned) });
              }}
            />
          </FormField>
          {!cotizando && (
            <FormField label="Teléfono">
              <Input value={cruise.phone || ""} onChange={(e) => onChange({ phone: e.target.value })} placeholder="+57 300 123 4567" />
            </FormField>
          )}
          <div className="flex items-center gap-3">
            <input
              type="checkbox"
              id="cruise-propinas"
              checked={cruise.gratuitiesIncluded || false}
              onChange={(e) => onChange({ gratuitiesIncluded: e.target.checked })}
              className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary"
            />
            <label htmlFor="cruise-propinas" className="text-sm font-medium text-gray-700 dark:text-slate-300">
              Propinas incluidas
            </label>
          </div>
          <FormField label="Observaciones" className="md:col-span-2">
            <Textarea value={cruise.observations || ""} onChange={(e) => onChange({ observations: e.target.value })} placeholder="Notas adicionales..." rows={3} />
          </FormField>
        </div>
      </div>

      <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-xl border border-gray-100 dark:border-slate-700">
        <div className="flex items-center justify-between mb-4">
          <h4 className="text-xs font-bold text-primary uppercase tracking-widest flex items-center gap-2">
            <LuMapPin size={14} /> Itinerario
          </h4>
          <Button type="button" variant="outline" size="sm" onClick={addStop}>
            <PlusCircle size={14} className="mr-1" /> Agregar parada
          </Button>
        </div>
        {/* La primera parada es el embarque y la última el desembarque: lo dice el orden, sin un campo aparte. */}
        <div className="space-y-3">
          {itinerary.map((stop, idx) => (
            <div key={idx} className="flex gap-2 items-start">
              <span className="mt-2.5 text-xs font-bold text-gray-400 w-24 shrink-0 whitespace-nowrap">
                {idx === 0 ? "Embarque" : idx === itinerary.length - 1 ? "Desembarque" : `Escala ${idx}`}
              </span>
              <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-2">
                <Input value={stop.port} onChange={(e) => updateStop(idx, { port: e.target.value })} placeholder="Puerto" maxLength={80} />
                <DatePicker value={stop.date} onChange={(val) => updateStop(idx, { date: val })} fieldName={`Fecha de la parada ${idx + 1}`} triggerError={triggerError} />
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => removeStop(idx)}>
                <Trash2 size={14} className="text-red-500" />
              </Button>
            </div>
          ))}
          {itinerary.length === 0 && (
            <p className="text-xs italic text-gray-500 text-center py-2">Sin paradas todavía — agregá al menos el embarque y el desembarque.</p>
          )}
        </div>
      </div>

      {!cotizando && (
        <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-xl border border-gray-100 dark:border-slate-700">
          <div className="flex items-center justify-between mb-4">
            <h4 className="text-xs font-bold text-primary uppercase tracking-widest flex items-center gap-2">
              <Users size={14} /> Pasajeros del Camarote
            </h4>
            <Button type="button" variant="outline" size="sm" onClick={addGuest}>
              <PlusCircle size={14} className="mr-1" /> Agregar
            </Button>
          </div>
          <div className="space-y-3">
            {(cruise.guests || []).map((guest, gIdx) => (
              <div key={gIdx} className="flex gap-2 items-start">
                <div className="flex-1 grid grid-cols-1 md:grid-cols-3 gap-2">
                  <Input value={guest.name} onChange={(e) => updateGuest(gIdx, { name: e.target.value })} placeholder="Nombre completo" />
                  <Input value={guest.docType} onChange={(e) => updateGuest(gIdx, { docType: e.target.value })} placeholder="Tipo doc." />
                  <Input value={guest.docNumber} onChange={(e) => updateGuest(gIdx, { docNumber: e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase() })} placeholder="N° documento" maxLength={20} />
                </div>
                {(cruise.guests || []).length > 1 && (
                  <Button type="button" variant="outline" size="sm" onClick={() => removeGuest(gIdx)}>
                    <Trash2 size={14} className="text-red-500" />
                  </Button>
                )}
              </div>
            ))}
            {(cruise.guests || []).length === 0 && (
              <p className="text-xs italic text-gray-500 text-center py-2">No hay pasajeros registrados.</p>
            )}
          </div>
        </div>
      )}

      <FinancialSection
        supplierName={cruise.supplierName}
        supplierCost={cruise.supplierCost}
        supplierPaymentMethod={cruise.supplierPaymentMethod}
        isPaymentMethodRequired={true}
        paymentMethods={data.config.cards}
        ta={cruise.ta}
        incluyeIva={cruise.incluyeIva}
        suppliers={data.config.suppliers}
        onChange={(updates) => onChange(updates)}
        cotizando={cotizando}
      />

      {!cotizando && (
        <div className="mt-6 p-5 bg-accent/5 rounded-2xl border border-accent/10 space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-accent uppercase tracking-widest flex items-center gap-2">
              <LuFileText size={14} /> Gestión de Vouchers (Múltiples Archivos)
            </h4>
            <span className="text-xs font-bold bg-accent/10 text-accent px-2 py-1 rounded-full border border-accent/20">
              Archivos Permitidos
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField label="Documentos de Vouchers">
              <div className="relative">
                <input type="file" ref={fileInputRef} onChange={handleFileChange} className="hidden" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx" multiple />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-3 px-4 py-3 border-2 border-dashed border-accent/30 rounded-xl bg-white hover:bg-accent/5 hover:border-accent transition-all group"
                >
                  <div className="p-2 bg-accent/10 rounded-lg group-hover:scale-110 transition-transform">
                    <LuUpload className="text-accent" size={18} />
                  </div>
                  <div className="text-left">
                    <p className="text-sm font-bold text-gray-700">Subir Vouchers</p>
                    <p className="text-xs text-gray-500">PDF, Imágenes o DOC (Múltiples permitidos)</p>
                  </div>
                </button>
              </div>
            </FormField>

            <div className="flex items-center gap-3 pt-6">
              <label className="flex items-center gap-3 cursor-pointer group">
                <div className="relative">
                  <input type="checkbox" className="sr-only" checked={cruise.sendVoucher || false} onChange={(e) => onChange({ sendVoucher: e.target.checked })} />
                  <div className={`w-12 h-6 rounded-full transition-colors duration-300 ${cruise.sendVoucher ? "bg-accent" : "bg-gray-200"}`} />
                  <div className={`absolute left-1 top-1 w-4 h-4 bg-white rounded-full transition-transform duration-300 ${cruise.sendVoucher ? "translate-x-6" : "translate-x-0"}`} />
                </div>
                <div className="flex flex-col">
                  <span className={`text-sm font-bold transition-colors ${cruise.sendVoucher ? "text-accent" : "text-gray-500"}`}>Enviar Vouchers al Cliente</span>
                  <span className="text-xs text-gray-500">Se enviarán automáticamente al finalizar</span>
                </div>
              </label>
            </div>
          </div>

          {cruise.vouchers && cruise.vouchers.length > 0 && (
            <div className="mt-3 space-y-2">
              <p className="text-xs font-bold text-gray-500 uppercase">Archivos Adjuntos ({cruise.vouchers.length})</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {cruise.vouchers.map((v, vIdx) => (
                  <div key={vIdx} className="flex items-center justify-between p-3 bg-white border border-accent/20 rounded-xl animate-fade-in">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="p-2 bg-emerald-100 rounded-lg shrink-0">
                        <LuFileCheck className="text-emerald-600" size={18} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-gray-700 truncate" title={v.name}>{v.name}</p>
                        <p className="text-xs text-emerald-600 font-medium">Archivo listo para enviar</p>
                      </div>
                    </div>
                    <button type="button" onClick={() => removeVoucherFile(vIdx)} className="p-2 hover:bg-red-50 text-gray-500 hover:text-red-500 rounded-lg transition-colors shrink-0">
                      <LuX size={18} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {cruise.sendVoucher && cruise.vouchers && cruise.vouchers.length > 0 && (
            <div className="mt-3 text-xs text-emerald-600 bg-emerald-50 p-2.5 rounded-lg flex items-center gap-2">
              <LuSend size={12} className="shrink-0" />
              <span>Confirmado: Se enviarán <strong>{cruise.vouchers.length} archivo(s)</strong> de soporte al cliente.</span>
            </div>
          )}
        </div>
      )}

      {cotizando && (
        <ImagesField images={cruise.images} quoteId={quoteId} lineId={lineId} onChange={(images) => onChange({ images })} onError={triggerError} />
      )}
    </div>
  );
}
