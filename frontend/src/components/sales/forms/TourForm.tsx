import { LuMap } from "react-icons/lu";
import { Users, Trash2, PlusCircle } from "lucide-react";
import { FormField, Input, Combobox, Textarea, Select } from "../../ui/Form";
import { Button } from "../../ui/Button";
import { TourData, GuestInfo } from "../../../types";
import { ClientInfoSection, FinancialSection, ImagesField, VoucherField } from "./VoucherField";
import { DateTimePicker } from "./TicketForm";
import type { AppData } from "../../../types";
import type { ClienteDelFormulario } from "../wizardData";

interface TourFormProps {
  tour: TourData;
  mainClient: ClienteDelFormulario;
  data: AppData;
  onChange: (updates: Partial<TourData>) => void;
  triggerError?: (msg: string) => void;
  /** Cotizando (spec 007): sin teléfono, integrantes ni vouchers — no existen todavía. */
  cotizando?: boolean;
  /** Solo al cargar una venta con fecha anterior y permiso (spec 047). */
  allowPastDates?: boolean;
  /** Spec 021: para las fotos del servicio, solo mientras se cotiza. */
  quoteId?: number;
  lineId?: string;
}

export function TourForm({ tour, mainClient, data, onChange, triggerError, cotizando = false, allowPastDates = false, quoteId, lineId }: TourFormProps) {
  // Hora local en el formato que espera el selector (`AAAA-MM-DDTHH:mm`), como en la SIM card.
  const minDateTime = allowPastDates ? "" : (() => {
    const now = new Date();
    const tzOffset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - tzOffset).toISOString().slice(0, 16);
  })();

  const addGuest = () => {
    onChange({ guests: [...(tour.guests || []), { name: "", docType: "CC", docNumber: "" }] });
  };

  const removeGuest = (gIdx: number) => {
    const nextGuests = (tour.guests || []).filter((_, i) => i !== gIdx);
    onChange({ guests: nextGuests });
  };

  const updateGuest = (gIdx: number, gUpdates: Partial<GuestInfo>) => {
    const nextGuests = [...(tour.guests || [])];
    nextGuests[gIdx] = { ...nextGuests[gIdx], ...gUpdates };
    
    // For backward compatibility, update passengerName with the first guest's name
    const passengerName = gIdx === 0 ? (gUpdates.name || nextGuests[0]?.name || "") : (tour.passengerName || "");
    
    onChange({ guests: nextGuests, passengerName });
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {mainClient && <ClientInfoSection client={mainClient} />}

      <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-xl border border-gray-100 dark:border-slate-700">
        <h4 className="text-xs font-bold text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
          <LuMap size={14} /> Tour Guiado
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField label="Nombre del Tour">
            <Input
              value={tour.selectedTour}
              onChange={(e) => onChange({ selectedTour: e.target.value })}
              placeholder="Ej. City tour por Cartagena"
              maxLength={80}
            />
          </FormField>
          <FormField label="Fecha y Hora del Tour">
            <DateTimePicker
              date={tour.preferredDate || ""}
              time={tour.preferredTime || ""}
              onChange={(d, t) => onChange({ preferredDate: d, preferredTime: t })}
              min={minDateTime}
              triggerError={triggerError}
              fieldName="Fecha del tour"
            />
          </FormField>
          <FormField label="Número de Adultos">
            <Input 
              type="text" 
              value={tour.adultsCount} 
              onChange={(e) => {
                let cleaned = e.target.value.replace(/[^0-9]/g, "");
                if (cleaned.length > 3) cleaned = cleaned.slice(0, 3);
                onChange({ adultsCount: cleaned === "" ? ("" as any) : parseInt(cleaned) });
              }} 
            />
          </FormField>
          <FormField label="Número de Niños">
            <Input 
              type="text" 
              value={tour.childrenCount} 
              onChange={(e) => {
                let cleaned = e.target.value.replace(/[^0-9]/g, "");
                if (cleaned.length > 3) cleaned = cleaned.slice(0, 3);
                onChange({ childrenCount: cleaned === "" ? ("" as any) : parseInt(cleaned) });
              }} 
            />
          </FormField>
          <FormField label="Edades de Niños (Opcional)">
            <Input 
              value={tour.childrenAges} 
              onChange={(e) => onChange({ childrenAges: e.target.value })} 
              placeholder="Ej: 5, 8, 12" 
              maxLength={40}
            />
          </FormField>
          <FormField label="Idioma del Guía">
            <Combobox
              value={tour.guideLanguage}
              onChange={(val) => onChange({ guideLanguage: val })}
              options={[
                { value: "español", label: "Español" },
                { value: "inglés", label: "Inglés" },
                { value: "portugués", label: "Portugués" },
                { value: "francés", label: "Francés" },
              ]}
            />
          </FormField>
          {!cotizando && (
            <FormField label="Teléfono">
              <Input value={tour.phone} onChange={(e) => onChange({ phone: e.target.value })} placeholder="+57 300 123 4567" />
            </FormField>
          )}
          <div className="flex items-center gap-3">
            <input
              type="checkbox"
              id="needs-transport"
              checked={tour.needsTransport}
              onChange={(e) => onChange({ needsTransport: e.target.checked })}
              className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary"
            />
            <label htmlFor="needs-transport" className="text-sm font-medium text-gray-700">
              Requiere Transporte
            </label>
          </div>
          <FormField label="Punto de Recogida">
            <Input 
              value={tour.pickupPoint} 
              onChange={(e) => {
                const cleaned = e.target.value.replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ\s]/g, "");
                onChange({ pickupPoint: cleaned });
              }} 
              placeholder="Hotel, Aeropuerto, etc." 
              maxLength={30}
            />
          </FormField>
          <FormField label="Condiciones Médicas">
            <Textarea value={tour.medicalConditions} onChange={(e) => onChange({ medicalConditions: e.target.value })} placeholder="Alergias, enfermedades, etc." rows={2} />
          </FormField>
          <FormField label="Toures" className="md:col-span-2">
            <Textarea value={tour.observations} onChange={(e) => onChange({ observations: e.target.value })} placeholder="Notas adicionales y desglose de toures aquí..." rows={6} />
          </FormField>
        </div>
      </div>

      {!cotizando && (
      <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-xl border border-gray-100 dark:border-slate-700">
        <div className="flex items-center justify-between mb-4">
          <h4 className="text-xs font-bold text-primary uppercase tracking-widest flex items-center gap-2">
            <Users size={14} />
            Integrantes del Tour
          </h4>
          <Button type="button" variant="outline" size="sm" onClick={addGuest}>
            <PlusCircle size={14} className="mr-1" />
            Agregar
          </Button>
        </div>
        <div className="space-y-3">
          {(tour.guests || []).map((guest, gIdx) => (
            <div key={gIdx} className="flex gap-2 items-start">
              <div className="flex-1 grid grid-cols-1 md:grid-cols-3 gap-2">
                <Combobox
                  value={guest.name}
                  onChange={(val) => {
                    const cleaned = val.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/g, "");
                    const client = (data?.clients || []).find(
                      (c) =>
                        (c.name === cleaned || `${c.firstName} ${c.lastName || ""}`.trim() === cleaned) &&
                        c.status === "active"
                    );
                    if (client) {
                      updateGuest(gIdx, {
                        name: client.name || `${client.firstName} ${client.lastName || ""}`.trim(),
                        docType: client.docType || guest.docType,
                        docNumber: client.docNumber || guest.docNumber,
                      });
                    } else {
                      updateGuest(gIdx, { name: cleaned });
                    }
                  }}
                  options={(data?.clients || [])
                    .filter((c) => c.status === "active" && String(c.id) !== String(mainClient?.id))
                    .map((c) => ({
                      value: c.name || `${c.firstName} ${c.lastName || ""}`.trim(),
                      label: c.name || `${c.firstName} ${c.lastName || ""}`.trim(),
                    }))}
                  placeholder="Nombre completo"
                  preventNumbers={true}
                />
                <Select
                  value={guest.docType}
                  onChange={(e) => updateGuest(gIdx, { docType: e.target.value })}
                  options={(data?.config?.documentTypes || []).map((d) => {
                    const code = d.abbreviation || d.name || '';
                    return { value: code, label: code };
                  })}
                />
                <Input
                  value={guest.docNumber}
                  onChange={(e) => {
                    const cleaned = e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
                    updateGuest(gIdx, { docNumber: cleaned });
                  }}
                  placeholder="Número de documento"
                  maxLength={20}
                />
              </div>
              {(tour.guests || []).length > 1 && (
                <Button type="button" variant="outline" size="sm" onClick={() => removeGuest(gIdx)}>
                  <Trash2 size={14} className="text-red-500" />
                </Button>
              )}
            </div>
          ))}
        </div>
      </div>
      )}

      <FinancialSection
        supplierName={tour.supplierName}
        supplierCost={tour.supplierCost}
        supplierPaymentMethod={tour.supplierPaymentMethod}
        isPaymentMethodRequired={true}
        paymentMethods={data.config.cards}
        ta={tour.ta}
        incluyeIva={tour.incluyeIva}
        suppliers={data.config.suppliers}
        onChange={(updates) => onChange(updates)}
        cotizando={cotizando}
      />

      {!cotizando && (
        <VoucherField
          multiple
          vouchers={tour.vouchers}
          sendVoucher={tour.sendVoucher}
          onChange={onChange}
          onError={triggerError}
        />
      )}

      {cotizando && (
        <ImagesField
          images={tour.images}
          quoteId={quoteId}
          lineId={lineId}
          onChange={(images) => onChange({ images })}
          onError={triggerError}
        />
      )}
    </div>
  );
}