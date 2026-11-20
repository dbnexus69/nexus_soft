import { useId } from "react";
import { Building2, Users, Briefcase, Trash2, PlusCircle } from "lucide-react";
import * as LuIcons from "react-icons/lu";
import { FormField, Input, Combobox, Select, CurrencyInput} from "../../ui/Form";
import { Button } from "../../ui/Button";
import { ImagesField } from "./VoucherField";
import { HotelData, GuestInfo } from "../../../types";
import { DateTimePicker } from "./TicketForm";
import type { AppData } from "../../../types";
import type { ClienteDelFormulario } from "../wizardData";
import { calcularIva } from "../../../utils/iva";

interface HotelFormProps {
  hotel: HotelData;
  onChange: (updates: Partial<HotelData>) => void;
  triggerError: (msg: string) => void;
  data: AppData;
  mainClient?: ClienteDelFormulario;
  suppliers?: { name: string }[];
  /** Cotizando (spec 007): sin número de reserva ni huéspedes — no existen todavía. */
  cotizando?: boolean;
  /** Solo al cargar una venta con fecha anterior y permiso (spec 047). */
  allowPastDates?: boolean;
  /** Spec 021: para las fotos del servicio, solo mientras se cotiza. */
  quoteId?: number;
  lineId?: string;
}

export function HotelForm({ hotel, onChange, triggerError, data, mainClient, suppliers = [], cotizando = false, allowPastDates = false, quoteId, lineId }: HotelFormProps) {
  // Un id por instancia: con dos servicios iguales en pantalla, un id fijo hacía que el texto del segundo marcara el primero.
  const idIva = useId();
  const minDateTime = allowPastDates ? "" : (() => {
    const now = new Date();
    const tzOffset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - tzOffset).toISOString().slice(0, 16);
  })();

  const addGuest = () => {
    onChange({ guests: [...hotel.guests, { name: "", docType: "CC", docNumber: "" }] });
  };

  const removeGuest = (gIdx: number) => {
    onChange({ guests: hotel.guests.filter((_, i) => i !== gIdx) });
  };

  const updateGuest = (gIdx: number, gUpdates: Partial<GuestInfo>) => {
    const nextGuests = [...hotel.guests];
    nextGuests[gIdx] = { ...nextGuests[gIdx], ...gUpdates };
    onChange({ guests: nextGuests });
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-xl border border-gray-100 dark:border-slate-700">
        <h4 className="text-xs font-bold text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
          <Building2 size={14} />
          Datos del Hotel
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField label="Nombre del Hotel">
            <Input
              value={hotel.hotelName}
              onChange={(e) => onChange({ hotelName: e.target.value })}
              placeholder="Ej: Hilton Berlin (Mín 2, Máx 50)"
              maxLength={50}
            />
          </FormField>
          <FormField label="Destino">
            <Combobox
              value={hotel.destination}
              onChange={(val) => onChange({ destination: val })}
              options={(data?.config?.airports || []).map((a) => ({
                value: a.location,
                label: `${a.location} (${a.abbreviation})`,
              }))}
              placeholder="Ej: Berlín, Alemania"
            />
          </FormField>
          {!cotizando && (
          <FormField label="Proveedor">
            <Combobox
              value={hotel.supplier || ""}
              onChange={(val) => onChange({ supplier: val })}
              options={suppliers.map((s) => ({ value: s.name, label: s.name }))}
              placeholder="Seleccionar proveedor..."
            />
          </FormField>
          )}
          {!cotizando && (
            <FormField label="Número de Reserva">
              <Input
                value={hotel.reservationNumber}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
                  onChange({ reservationNumber: cleaned });
                }}
                placeholder="Máx 20 caracteres (sin especiales)"
                maxLength={20}
              />
            </FormField>
          )}
          <FormField label="Check-in (Fecha y Hora)">
            <DateTimePicker
              date={hotel.startDate || ""}
              time={hotel.startTime || ""}
              onChange={(d, t) => onChange({ startDate: d, startTime: t })}
              min={minDateTime}
              triggerError={triggerError}
              fieldName="Check-in del hotel"
            />
          </FormField>
          <FormField label="Check-out (Fecha y Hora)">
            <DateTimePicker
              date={hotel.endDate || ""}
              time={hotel.endTime || ""}
              onChange={(d, t) => onChange({ endDate: d, endTime: t })}
              min={minDateTime}
              triggerError={triggerError}
              fieldName="Check-out del hotel"
            />
          </FormField>
          <FormField label="Tipo de Hotel">
            <Combobox
              value={hotel.hotelType || ""}
              onChange={(val) => onChange({ hotelType: val })}
              options={[
                { value: "", label: "Seleccionar..." },
                { value: "hotel", label: "Hotel" },
                { value: "hotel_turistico", label: "Hotel Turístico" },
                { value: "resort", label: "Resort / Todo Incluido" },
                { value: "boutique", label: "Hotel Boutique" },
                { value: "apartamento", label: "Apartamento / AirBnB" },
                { value: "hostal", label: "Hostal / Albergue" },
                { value: "fincas", label: "Finca / Casa Rural" },
              ]}
              placeholder="Seleccionar tipo..."
            />
          </FormField>
        </div>
      </div>

      {!cotizando && (
      <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-xl border border-gray-100 dark:border-slate-700">
        <div className="flex items-center justify-between mb-4">
          <h4 className="text-xs font-bold text-primary uppercase tracking-widest flex items-center gap-2">
            <Users size={14} />
            Huéspedes
          </h4>
          <Button variant="outline" size="sm" onClick={addGuest}>
            <PlusCircle size={14} className="mr-1" />
            Agregar
          </Button>
        </div>
        <div className="space-y-3">
          {hotel.guests.map((guest, gIdx) => (
            <div key={gIdx} className="flex gap-2 items-start">
              <div className="flex-1 grid grid-cols-1 md:grid-cols-3 gap-2">
                <Combobox
                  value={guest.name}
                  onChange={(val) => {
                    const client = (data?.clients || []).find(
                      (c) =>
                        (c.name === val || `${c.firstName} ${c.lastName || ""}`.trim() === val) &&
                        c.status === "active"
                    );
                    if (client) {
                      updateGuest(gIdx, {
                        name: client.name || `${client.firstName} ${client.lastName || ""}`.trim(),
                        docType: client.docType || guest.docType,
                        docNumber: client.docNumber || guest.docNumber,
                      });
                    } else {
                      updateGuest(gIdx, { name: val });
                    }
                  }}
                  options={(data?.clients || [])
                    .filter((c) => c.status === "active" && String(c.id) !== String(mainClient?.id))
                    .map((c) => ({
                      value: c.name || `${c.firstName} ${c.lastName || ""}`.trim(),
                      label: c.name || `${c.firstName} ${c.lastName || ""}`.trim(),
                    }))}
                  placeholder="Nombre completo"
                />
                <Combobox
                  value={guest.docType}
                  onChange={(val) => updateGuest(gIdx, { docType: val })}
                  options={(data?.config?.documentTypes || []).map((d) => ({
                    value: d.abbreviation || d.name,
                    label: d.abbreviation || d.name,
                  }))}
                  placeholder="Tipo de documento"
                />
                <Input
                  value={guest.docNumber}
                  onChange={(e) => updateGuest(gIdx, { docNumber: e.target.value })}
                  placeholder="Número de documento"
                />
              </div>
              {hotel.guests.length > 1 && (
                <Button variant="outline" size="sm" onClick={() => removeGuest(gIdx)}>
                  <Trash2 size={14} className="text-red-500" />
                </Button>
              )}
            </div>
          ))}
        </div>
      </div>
      )}

      <div className="bg-emerald-50/20 dark:bg-emerald-500/10 p-4 rounded-xl border border-emerald-100 dark:border-emerald-500/20">
        <h4 className="text-xs font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-widest mb-4 flex items-center gap-2">
          <Briefcase size={14} /> Información Financiera
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField label="Costo Proveedor">
            <CurrencyInput
              required
              value={hotel.supplierCost === 0 ? "" : hotel.supplierCost}
              onChange={(val) => {
                onChange({
                  supplierCost: val === "" ? 0 : Number(val),
                });
              }}
            />
          </FormField>
          <FormField label="Ganancia">
            <CurrencyInput
              required
              value={hotel.ta === 0 ? "" : hotel.ta}
              onChange={(val) => {
                onChange({
                  ta: val === "" ? 0 : Number(val),
                });
              }}
            />
          </FormField>
          {!cotizando && (
          <FormField label="Método de Pago">
            <Combobox
              value={hotel.supplierPaymentMethod || ""}
              onChange={(val) => onChange({ supplierPaymentMethod: val })}
              options={(data?.config?.cards || []).map((m) => ({
                value: String(m.id),
                label: m.lastFourDigits ? `${m.name} (**${m.lastFourDigits})` : m.name,
              }))}
              placeholder="Seleccionar método..."
              direction="up"
            />
          </FormField>
          )}
        </div>
        <div className="flex items-center gap-3 mt-4">
          <input
            type="checkbox"
            id={idIva}
            checked={hotel.incluyeIva !== false}
            onChange={(e) => onChange({ incluyeIva: e.target.checked })}
            className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary"
          />
          <label htmlFor={idIva} className="text-sm font-medium text-gray-700 dark:text-slate-300">
            Este servicio lleva IVA (19% sobre la ganancia)
            {hotel.incluyeIva !== false && (hotel.ta || 0) > 0 && ` — $${calcularIva(Number(hotel.ta) || 0).toLocaleString('es-CO', { minimumFractionDigits: 0 })}`}
          </label>
        </div>
      </div>

      <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-xl border border-gray-100 dark:border-slate-700">
        <h4 className="text-xs font-bold text-gray-700 dark:text-slate-300 uppercase tracking-widest mb-4 flex items-center gap-2">
          <LuIcons.LuFileText size={14} /> Observaciones del Hotel
        </h4>
        <textarea
          className="w-full h-24 p-3 text-sm border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all resize-none"
          placeholder="Ej: Habitación con vista al mar, late check-out solicitado, etc."
          value={hotel.observations || ""}
          onChange={(e) => onChange({ observations: e.target.value })}
        />
      </div>

      {cotizando && (
        <ImagesField
          images={hotel.images}
          quoteId={quoteId}
          lineId={lineId}
          onChange={(images) => onChange({ images })}
          onError={triggerError}
        />
      )}
    </div>
  );
}