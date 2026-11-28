import { LuBookOpen } from "react-icons/lu";
import { FormField, Input, Combobox , CurrencyInput} from "../../ui/Form";
import { PassportData } from "../../../types";
import { ClientInfoSection, VoucherField, FinancialSection, ImagesField } from "./VoucherField";
import { DatePicker } from "./TicketForm";
import { todayStr as todayStrHelper } from "../../../utils/formatters";
import type { ConfigData } from "../../../types";
import type { ClienteDelFormulario } from "../wizardData";
import { SectionHeading } from "../../ui/SectionHeading";

interface PassportFormProps {
  passport: PassportData;
  client: ClienteDelFormulario;
  suppliers?: ConfigData['suppliers'];
  paymentMethods?: ConfigData['cards'];
  onChange: (updates: Partial<PassportData>) => void;
  triggerError?: (msg: string) => void;
  /** Cotizando (spec 007): sin identidad del solicitante — no existe todavía. */
  cotizando?: boolean;
  /** Spec 021: para las fotos del servicio, solo mientras se cotiza. */
  quoteId?: number;
  lineId?: string;
}

export function PassportForm({ passport, client, suppliers, paymentMethods, onChange, triggerError, cotizando = false, quoteId, lineId }: PassportFormProps) {
  const todayStr = todayStrHelper();
  return (
    <div className="space-y-6">
      {client && <ClientInfoSection client={client} />}

      <div className="bg-white p-4 rounded-xl border border-gray-border">
        <SectionHeading as="h4">Trámite de pasaporte</SectionHeading>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {!cotizando && (
            <FormField label="Nombre completo">
              <Input value={passport.fullName} onChange={(e) => onChange({ fullName: e.target.value })} placeholder="Como aparece en el ID" />
            </FormField>
          )}
          {!cotizando && (
            <FormField label="Número de identificación">
              <Input value={passport.idNumber} onChange={(e) => onChange({ idNumber: e.target.value })} placeholder="Número de documento" />
            </FormField>
          )}
          {!cotizando && (
            <FormField label="Fecha de nacimiento">
              <DatePicker
                value={passport.birthDate}
                onChange={(val) => onChange({ birthDate: val })}
                max={todayStr}
                triggerError={triggerError}
                fieldName="Nacimiento del solicitante"
              />
            </FormField>
          )}
          <FormField label="Ciudad de residencia">
            <Input 
              value={passport.residenceCity} 
              onChange={(e) => {
                const cleaned = e.target.value.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/g, "");
                onChange({ residenceCity: cleaned });
              }} 
              placeholder="Ciudad actual" 
              maxLength={85}
            />
          </FormField>
          <FormField label="Tipo de trámite">
            <Combobox
              value={passport.processType}
              onChange={(val) => onChange({ processType: val })}
              options={[
                { value: "primera vez", label: "Primera vez" },
                { value: "renovación", label: "Renovación" },
                { value: "pérdida", label: "Por pérdida" },
                { value: "deterioro", label: "Por deterioro" },
              ]}
            />
          </FormField>
          <FormField label="Fecha estimada de viaje">
            <DatePicker
              value={passport.estimatedTravelDate}
              onChange={(val) => onChange({ estimatedTravelDate: val })}
              min={todayStr}
              triggerError={triggerError}
              fieldName="Estimación de viaje"
            />
          </FormField>
          {!cotizando && (
            <FormField label="Teléfono de contacto" className="md:col-span-2">
              <Input
                value={passport.phone}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/[a-zA-Z]/g, "");
                  onChange({ phone: cleaned });
                }}
                placeholder="+57 300 123 4567"
                maxLength={15}
              />
            </FormField>
          )}
        </div>
      </div>

      <FinancialSection
        supplierName={passport.supplierName}
        supplierCost={passport.supplierCost}
        supplierPaymentMethod={passport.supplierPaymentMethod}
        isPaymentMethodRequired={false}
        paymentMethods={paymentMethods}
        ta={passport.ta}
        incluyeIva={passport.incluyeIva}
        suppliers={suppliers}
        onChange={(updates) => onChange(updates)}
        cotizando={cotizando}
      />

      {cotizando && (
        <ImagesField
          images={passport.images}
          quoteId={quoteId}
          lineId={lineId}
          onChange={(images) => onChange({ images })}
          onError={triggerError}
        />
      )}
    </div>
  );
}