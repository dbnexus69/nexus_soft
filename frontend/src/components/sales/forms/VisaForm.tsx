import { LuGlobe } from "react-icons/lu";
import { TriangleAlert } from "lucide-react";
import { FormField, Input, Combobox, CurrencyInput} from "../../ui/Form";
import { VisaData } from "../../../types";
import { ClientInfoSection, VoucherField, FinancialSection, ImagesField } from "./VoucherField";
import { DatePicker } from "./TicketForm";
import { todayStr as todayStrHelper } from "../../../utils/formatters";
import type { ConfigData } from "../../../types";
import type { ClienteDelFormulario } from "../wizardData";
import { SectionHeading } from "../../ui/SectionHeading";

interface VisaFormProps {
  visa: VisaData;
  client: ClienteDelFormulario;
  suppliers?: ConfigData['suppliers'];
  paymentMethods?: ConfigData['cards'];
  onChange: (updates: Partial<VisaData>) => void;
  triggerError?: (msg: string) => void;
  /** Cotizando (spec 007): sin identidad del solicitante — no existe todavía. */
  cotizando?: boolean;
  /** Spec 021: para las fotos del servicio, solo mientras se cotiza. */
  quoteId?: number;
  lineId?: string;
}

export function VisaForm({ visa, client, suppliers, paymentMethods, onChange, triggerError, cotizando = false, quoteId, lineId }: VisaFormProps) {
  const todayStr = todayStrHelper();
  return (
    <div className="space-y-6">
      {client && <ClientInfoSection client={client} />}

      <div className="bg-white p-4 rounded-xl border border-gray-border">
        <SectionHeading as="h4">Solicitud de visa</SectionHeading>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {!cotizando && (
            <FormField label="Nombre completo">
              <Input value={visa.fullName} onChange={(e) => onChange({ fullName: e.target.value })} placeholder="Como aparece en el pasaporte" />
            </FormField>
          )}
          {!cotizando && (
            <FormField label="Fecha de nacimiento">
              <DatePicker
                value={visa.birthDate}
                onChange={(val) => onChange({ birthDate: val })}
                max={todayStr}
                triggerError={triggerError}
                fieldName="Nacimiento del solicitante"
              />
            </FormField>
          )}
          {!cotizando && (
            <FormField label="Nacionalidad">
              <Input
                value={visa.nationality}
                onChange={(e) => {
                  let cleaned = e.target.value.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/g, "");
                  if (cleaned.length > 0) {
                    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
                  }
                  onChange({ nationality: cleaned });
                }}
                placeholder="Ej: Colombiana"
                maxLength={30}
              />
            </FormField>
          )}
          {!cotizando && (
            <FormField label="Tipo de documento">
              <Combobox
                value={visa.docType || "CC"}
                onChange={(val) => onChange({ docType: val, docNumber: "" })}
                options={[
                  { value: "CC", label: "Cédula de ciudadanía" },
                  { value: "TI", label: "Tarjeta de identidad" },
                  { value: "CE", label: "Cédula de extranjería" },
                  { value: "Pasaporte", label: "Pasaporte" },
                  { value: "Otro", label: "Otro documento" },
                ]}
              />
            </FormField>
          )}
          {!cotizando && (
            <FormField label="Número de documento">
              <div className="relative pb-5">
                <Input
                  value={visa.docNumber}
                  onChange={(e) => {
                    let cleaned = e.target.value;
                    if (visa.docType === "CC" || visa.docType === "TI") {
                      cleaned = cleaned.replace(/[^0-9]/g, "");
                    } else {
                      cleaned = cleaned.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
                    }
                    onChange({ docNumber: cleaned });
                  }}
                  placeholder={visa.docType === "Pasaporte" ? "N° Pasaporte" : "Número de documento"}
                  maxLength={20}
                />
                {visa.docNumber !== undefined && visa.docNumber.length > 0 && visa.docNumber.length < 5 && (
                  <p className="text-amber-500 text-xs mt-1 absolute bottom-0 left-0"><TriangleAlert size={12} aria-hidden="true" className="inline -mt-0.5 mr-1" /> Mínimo 5 caracteres</p>
                )}
              </div>
            </FormField>
          )}
          {!cotizando && (
            <FormField label="Vencimiento de documento">
              <DatePicker
                value={visa.passportExpiration}
                onChange={(val) => onChange({ passportExpiration: val })}
                min={todayStr}
                triggerError={triggerError}
                fieldName="Vencimiento del documento"
              />
            </FormField>
          )}
          <FormField label="País al que aplica">
            <Input 
              value={visa.countryApplying} 
              onChange={(e) => {
                let cleaned = e.target.value.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/g, "");
                if (cleaned.length > 0) {
                  cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
                }
                onChange({ countryApplying: cleaned });
              }} 
              placeholder="Ej: USA, Canadá, China" 
              maxLength={30}
            />
          </FormField>
          <FormField label="Tipo de visa">
            <Combobox
              value={visa.visaType}
              onChange={(val) => onChange({ visaType: val })}
              options={[
                { value: "turista", label: "Turismo" },
                { value: "negocios", label: "Negocios" },
                { value: "estudiante", label: "Estudio" },
                { value: "trabajo", label: "Trabajo" },
                { value: "tránsito", label: "Tránsito" },
              ]}
            />
          </FormField>
          <FormField label="Fecha estimada viaje">
            <DatePicker
              value={visa.estimatedTravelDate}
              onChange={(val) => onChange({ estimatedTravelDate: val })}
              min={todayStr}
              triggerError={triggerError}
              fieldName="Estimación de viaje"
            />
          </FormField>
          {!cotizando && (
            <FormField label="Correo de contacto" className="md:col-span-2">
              <Input
                type="email"
                value={visa.email}
                onChange={(e) => {
                  let val = e.target.value;
                  if (val.includes(".com")) {
                    val = val.substring(0, val.indexOf(".com") + 4);
                  }
                  onChange({ email: val.trim() });
                }}
                placeholder="ejemplo@correo.com"
              />
            </FormField>
          )}
        </div>
      </div>

      <FinancialSection
        supplierName={visa.supplierName}
        supplierCost={visa.supplierCost}
        supplierPaymentMethod={visa.supplierPaymentMethod}
        isPaymentMethodRequired={false}
        paymentMethods={paymentMethods}
        ta={visa.ta}
        incluyeIva={visa.incluyeIva}
        suppliers={suppliers}
        onChange={(updates) => onChange(updates)}
        cotizando={cotizando}
      />

      {cotizando && (
        <ImagesField
          images={visa.images}
          quoteId={quoteId}
          lineId={lineId}
          onChange={(images) => onChange({ images })}
          onError={triggerError}
        />
      )}
    </div>
  );
}