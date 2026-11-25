import { LuMapPin } from "react-icons/lu";
import { TriangleAlert } from "lucide-react";
import { FormField, Input, Combobox, CurrencyInput} from "../../ui/Form";
import { MigrationData } from "../../../types";
import { ClientInfoSection, VoucherField, FinancialSection, ImagesField } from "./VoucherField";
import { DatePicker } from "./TicketForm";
import { todayStr as todayStrHelper } from "../../../utils/formatters";
import type { ConfigData } from "../../../types";
import type { ClienteDelFormulario } from "../wizardData";
import { SectionHeading } from "../../ui/SectionHeading";

interface MigrationFormProps {
  migration: MigrationData;
  client: ClienteDelFormulario;
  suppliers?: ConfigData['suppliers'];
  paymentMethods?: ConfigData['cards'];
  onChange: (updates: Partial<MigrationData>) => void;
  triggerError?: (msg: string) => void;
  /** Cotizando (spec 007): sin identidad del pasajero — no existe todavía. */
  cotizando?: boolean;
  /** Spec 021: para las fotos del servicio, solo mientras se cotiza. */
  quoteId?: number;
  lineId?: string;
}

export function MigrationForm({ migration, client, suppliers, paymentMethods, onChange, triggerError, cotizando = false, quoteId, lineId }: MigrationFormProps) {
  const todayStr = todayStrHelper();
  return (
    <div className="space-y-6">
      {client && <ClientInfoSection client={client} />}

      <div className="bg-white p-4 rounded-xl border border-gray-border">
        <SectionHeading as="h4">Documentación migratoria</SectionHeading>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {!cotizando && (
            <FormField label="Nombre del pasajero">
              <Input value={migration.passengerName} onChange={(e) => onChange({ passengerName: e.target.value })} placeholder="Nombre completo" />
            </FormField>
          )}
          {!cotizando && (
            <FormField label="Fecha de nacimiento">
              <DatePicker
                value={migration.birthDate}
                onChange={(val) => onChange({ birthDate: val })}
                max={todayStr}
                triggerError={triggerError}
                fieldName="Nacimiento del pasajero"
              />
            </FormField>
          )}
          {!cotizando && (
            <FormField label="Nacionalidad">
              <Input
                value={migration.nationality}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/g, "");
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
                value={migration.docType || "CC"}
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
                  value={migration.docNumber}
                  onChange={(e) => {
                    let cleaned = e.target.value;
                    if (migration.docType === "CC" || migration.docType === "TI") {
                      cleaned = cleaned.replace(/[^0-9]/g, "");
                    } else {
                      cleaned = cleaned.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
                    }
                    onChange({ docNumber: cleaned });
                  }}
                  placeholder={migration.docType === "Pasaporte" ? "N° Pasaporte" : "Número de documento"}
                  maxLength={20}
                />
                {migration.docNumber !== undefined && migration.docNumber.length > 0 && migration.docNumber.length < 5 && (
                  <p className="text-amber-500 text-xs mt-1 absolute bottom-0 left-0"><TriangleAlert size={12} aria-hidden="true" className="inline -mt-0.5 mr-1" /> Mínimo 5 caracteres</p>
                )}
              </div>
            </FormField>
          )}
          {!cotizando && (
            <FormField label="Vencimiento de documento">
              <DatePicker
                value={migration.passportExpiry}
                onChange={(val) => onChange({ passportExpiry: val })}
                min={todayStr}
                triggerError={triggerError}
                fieldName="Vencimiento del documento"
              />
            </FormField>
          )}
          <FormField label="País de destino">
            <Input 
              value={migration.destinationCountry} 
              onChange={(e) => {
                let cleaned = e.target.value.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/g, "");
                if (cleaned.length > 0) {
                  cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
                }
                onChange({ destinationCountry: cleaned });
              }} 
              placeholder="Ej: México" 
            />
          </FormField>
          <FormField label="Trámite solicitado">
            <Combobox
              value={migration.requestedDocType}
              onChange={(val) => onChange({ requestedDocType: val })}
              options={[
                { value: "Check-Mig Colombia", label: "Check-Mig Colombia" },
                { value: "Formulario México", label: "Formulario México" },
                { value: "ETIAS Europa", label: "ETIAS Europa" },
                { value: "ESTA USA", label: "ESTA USA" },
                { value: "Otro", label: "Otro trámite" },
              ]}
            />
          </FormField>
          {!cotizando && (
            <FormField label="Correo electrónico">
              <Input
                type="email"
                value={migration.email}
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
        supplierName={migration.supplierName}
        supplierCost={migration.supplierCost}
        supplierPaymentMethod={migration.supplierPaymentMethod}
        isPaymentMethodRequired={false}
        paymentMethods={paymentMethods}
        ta={migration.ta}
        incluyeIva={migration.incluyeIva}
        suppliers={suppliers}
        onChange={(updates) => onChange(updates)}
        cotizando={cotizando}
      />

      {cotizando && (
        <ImagesField
          images={migration.images}
          quoteId={quoteId}
          lineId={lineId}
          onChange={(images) => onChange({ images })}
          onError={triggerError}
        />
      )}
    </div>
  );
}