import { LuShip, LuMapPin } from "react-icons/lu";
import { Users, Trash2, PlusCircle } from "lucide-react";
import { FormField, Input, Combobox, Textarea } from "../../ui/Form";
import { Button } from "../../ui/Button";
import { CruiseData, GuestInfo } from "../../../types";
import { ClientInfoSection, FinancialSection, ImagesField, VoucherField } from "./VoucherField";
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
        <VoucherField
          multiple
          vouchers={cruise.vouchers}
          sendVoucher={cruise.sendVoucher}
          onChange={onChange}
          onError={triggerError}
        />
      )}

      {cotizando && (
        <ImagesField images={cruise.images} quoteId={quoteId} lineId={lineId} onChange={(images) => onChange({ images })} onError={triggerError} />
      )}
    </div>
  );
}
