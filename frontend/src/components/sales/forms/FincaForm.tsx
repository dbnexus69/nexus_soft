import { Home, TriangleAlert } from "lucide-react";
import { FormField, Input, Combobox, CurrencyInput} from "../../ui/Form";
import { FincaData } from "../../../types";
import { ClientInfoSection, VoucherField, FinancialSection, ImagesField } from "./VoucherField";
import { DateTimePicker } from "./TicketForm";
import type { ConfigData } from "../../../types";
import type { ClienteDelFormulario } from "../wizardData";

interface FincaFormProps {
  finca: FincaData;
  client: ClienteDelFormulario;
  suppliers?: ConfigData['suppliers'];
  paymentMethods?: ConfigData['cards'];
  documentTypes?: ConfigData['documentTypes'];
  onChange: (updates: Partial<FincaData>) => void;
  triggerError?: (msg: string) => void;
  /** Cotizando (spec 007): sin responsable, documento ni teléfono — no existen todavía. */
  cotizando?: boolean;
  /** Solo al cargar una venta con fecha anterior y permiso (spec 047). */
  allowPastDates?: boolean;
  /** Spec 021: para las fotos del servicio, solo mientras se cotiza. */
  quoteId?: number;
  lineId?: string;
}

export function FincaForm({ finca, client, suppliers, paymentMethods, documentTypes, onChange, triggerError, cotizando = false, allowPastDates = false, quoteId, lineId }: FincaFormProps) {
  const minDateTime = allowPastDates ? "" : (() => {
    const now = new Date();
    const tzOffset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - tzOffset).toISOString().slice(0, 16);
  })();
  return (
    <div className="space-y-6 animate-fade-in">
      {client && <ClientInfoSection client={client} />}

      <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-xl border border-gray-100 dark:border-slate-700">
        <h4 className="text-xs font-bold text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
          <Home size={14} /> Renta de Finca
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6 pb-6 border-b border-gray-200">
          <FormField label="Nombre de la Finca">
            <div className="relative pb-5">
              <Input value={finca.fincaName} maxLength={30} onChange={(e) => onChange({ fincaName: e.target.value })} placeholder="Ej. Finca La Esperanza" />
              {finca.fincaName !== undefined && finca.fincaName.length > 0 && (finca.fincaName.length < 3 || finca.fincaName.length > 30) && (
                <p className="text-amber-500 text-xs mt-1 absolute bottom-0 left-0"><TriangleAlert size={12} aria-hidden="true" className="inline -mt-0.5 mr-1" /> Min 3, Max 30 caracteres</p>
              )}
            </div>
          </FormField>
          <FormField label="Ciudad o Pueblo">
            <div className="relative pb-5">
              <Input value={finca.fincaCity} maxLength={50} onChange={(e) => onChange({ fincaCity: e.target.value })} placeholder="Ej. Santa Fe de Antioquia" />
              {finca.fincaCity !== undefined && finca.fincaCity.length > 0 && (finca.fincaCity.length < 3 || finca.fincaCity.length > 50) && (
                <p className="text-amber-500 text-xs mt-1 absolute bottom-0 left-0"><TriangleAlert size={12} aria-hidden="true" className="inline -mt-0.5 mr-1" /> Min 3, Max 50 caracteres</p>
              )}
            </div>
          </FormField>
          <div className="md:col-span-2">
            <FormField label="Dirección de la Finca">
              <div className="relative pb-5">
                <Input value={finca.fincaAddress} maxLength={30} onChange={(e) => onChange({ fincaAddress: e.target.value })} placeholder="Ej. Vereda El Paso, Lote 4" />
                {finca.fincaAddress !== undefined && finca.fincaAddress.length > 0 && (finca.fincaAddress.length < 5 || finca.fincaAddress.length > 30) && (
                  <p className="text-amber-500 text-xs mt-1 absolute bottom-0 left-0"><TriangleAlert size={12} aria-hidden="true" className="inline -mt-0.5 mr-1" /> Min 5, Max 30 caracteres</p>
                )}
              </div>
            </FormField>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {!cotizando && (
            <FormField label="Responsable">
              <Input value={finca.responsibleName} onChange={(e) => onChange({ responsibleName: e.target.value })} placeholder="Nombre completo" />
            </FormField>
          )}
          {!cotizando && (
            <FormField label="Tipo de Documento">
              <Combobox
                value={finca.docType || ""}
                onChange={(val) => onChange({ docType: val })}
                options={(documentTypes || []).map((d) => ({
                  value: d.abbreviation || d.name,
                  label: d.abbreviation || d.name,
                }))}
                placeholder="Tipo de documento"
              />
            </FormField>
          )}
          {!cotizando && (
            <FormField label="Número de Documento">
              <Input value={finca.docNumber} onChange={(e) => onChange({ docNumber: e.target.value })} placeholder="C.C." />
            </FormField>
          )}
          <FormField label="Check-in (Fecha y Hora)">
            <DateTimePicker
              date={finca.checkInDate || ""}
              time={finca.checkInTime || ""}
              onChange={(d, t) => onChange({ checkInDate: d, checkInTime: t })}
              min={minDateTime}
              triggerError={triggerError}
              fieldName="Check-in de la finca"
            />
          </FormField>
          <FormField label="Check-out (Fecha y Hora)">
            <DateTimePicker
              date={finca.checkOutDate || ""}
              time={finca.checkOutTime || ""}
              onChange={(d, t) => onChange({ checkOutDate: d, checkOutTime: t })}
              min={minDateTime}
              triggerError={triggerError}
              fieldName="Check-out de la finca"
            />
          </FormField>
          <FormField label="Número de Adultos">
            <Input 
              type="text" 
              value={finca.adultsCount} 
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
              value={finca.childrenCount} 
              onChange={(e) => {
                let cleaned = e.target.value.replace(/[^0-9]/g, "");
                if (cleaned.length > 3) cleaned = cleaned.slice(0, 3);
                onChange({ childrenCount: cleaned === "" ? ("" as any) : parseInt(cleaned) });
              }} 
            />
          </FormField>
          <div className="flex items-center gap-3">
            <input
              type="checkbox"
              id="has-pets"
              checked={finca.hasPets}
              onChange={(e) => onChange({ hasPets: e.target.checked })}
              className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary"
            />
            <label htmlFor="has-pets" className="text-sm font-medium text-gray-700">
              Tiene mascotas
            </label>
          </div>
          {!cotizando && (
            <FormField label="Teléfono">
              <Input value={finca.phone} onChange={(e) => onChange({ phone: e.target.value })} placeholder="+57 300 123 4567" />
            </FormField>
          )}
          <div className="md:col-span-2">
            <FormField label="Observaciones (Opcional)">
              <div className="relative pb-5">
                <textarea
                  className="w-full bg-white border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all duration-200 resize-none"
                  rows={3}
                  value={finca.observations || ""}
                  onChange={(e) => onChange({ observations: e.target.value })}
                  placeholder="Detalles adicionales..."
                />
              </div>
            </FormField>
          </div>
        </div>
      </div>

      <FinancialSection 
        supplierName={finca.supplierName}
        supplierCost={finca.supplierCost}
        supplierPaymentMethod={finca.supplierPaymentMethod}
        isPaymentMethodRequired={true}
        paymentMethods={paymentMethods}
        ta={finca.ta}
        incluyeIva={finca.incluyeIva}
        suppliers={suppliers}
        onChange={(updates) => onChange(updates)}
        cotizando={cotizando}
      />

      {cotizando && (
        <ImagesField
          images={finca.images}
          quoteId={quoteId}
          lineId={lineId}
          onChange={(images) => onChange({ images })}
          onError={triggerError}
        />
      )}
    </div>
  );
}
