import { LuUtensils } from "react-icons/lu";
import { FormField, Input, Combobox , CurrencyInput} from "../../ui/Form";
import { RestaurantData } from "../../../types";
import { ClientInfoSection, VoucherField, FinancialSection, ImagesField } from "./VoucherField";
import { DateTimePicker } from "./TicketForm";
import type { ConfigData } from "../../../types";
import type { ClienteDelFormulario } from "../wizardData";
import { SectionHeading } from "../../ui/SectionHeading";

interface RestaurantFormProps {
  restaurant: RestaurantData;
  client: ClienteDelFormulario;
  suppliers?: ConfigData['suppliers'];
  paymentMethods?: ConfigData['cards'];
  onChange: (updates: Partial<RestaurantData>) => void;
  triggerError?: (msg: string) => void;
  /** Cotizando (spec 007): sin a nombre de quién ni celular — no existen todavía. */
  cotizando?: boolean;
  /** Solo al cargar una venta con fecha anterior y permiso (spec 047). */
  allowPastDates?: boolean;
  /** Spec 021: para las fotos del servicio, solo mientras se cotiza. */
  quoteId?: number;
  lineId?: string;
}

export function RestaurantForm({ restaurant, client, suppliers, paymentMethods, onChange, triggerError, cotizando = false, allowPastDates = false, quoteId, lineId }: RestaurantFormProps) {
  const minDateTime = allowPastDates ? "" : (() => {
    const now = new Date();
    const tzOffset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - tzOffset).toISOString().slice(0, 16);
  })();
  const toggleRestriction = (res: string) => {
    const current = restaurant.dietaryRestrictions;
    const next = current.includes(res) ? current.filter((i) => i !== res) : [...current, res];
    onChange({ dietaryRestrictions: next });
  };

  return (
    <div className="space-y-6">
      {client && <ClientInfoSection client={client} />}

      <div className="bg-white p-4 rounded-xl border border-gray-border">
        <SectionHeading as="h4">Reserva de restaurante</SectionHeading>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {!cotizando && (
            <FormField label="Nombre de la reserva *">
              <Input value={restaurant.reservationName} onChange={(e) => onChange({ reservationName: e.target.value })} placeholder="A nombre de..." />
            </FormField>
          )}
          <FormField label="Fecha y hora *">
            <DateTimePicker
              date={restaurant.date ?? restaurant.dateTime ?? ""}
              time={restaurant.time || ""}
              onChange={(d, t) => onChange({ date: d, time: t, dateTime: undefined })}
              min={minDateTime}
              triggerError={triggerError}
              fieldName="Reserva de restaurante"
            />
          </FormField>
          <FormField label="Nº de personas *">
            <Input 
              type="text" 
              value={restaurant.peopleCount} 
              onChange={(e) => {
                let cleaned = e.target.value.replace(/[^0-9]/g, "");
                if (cleaned.length > 3) cleaned = cleaned.slice(0, 3);
                onChange({ peopleCount: cleaned === "" ? ("" as any) : parseInt(cleaned) });
              }} 
            />
          </FormField>
          <FormField label="Preferencia de mesa">
            <Input 
              value={restaurant.tablePreference} 
              onChange={(e) => {
                const cleaned = e.target.value.replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ\s]/g, "");
                onChange({ tablePreference: cleaned });
              }} 
              placeholder="Ej: Terraza, Ventana" 
              maxLength={30}
            />
          </FormField>
          <FormField label="Tipo de menú">
            <Input 
              value={restaurant.menuType} 
              onChange={(e) => {
                const cleaned = e.target.value.replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ\s]/g, "");
                onChange({ menuType: cleaned });
              }} 
              placeholder="Ej: A la carta, Menú fijo" 
              maxLength={30}
            />
          </FormField>
          <FormField label="Ocasión especial">
            <Combobox
              value={restaurant.specialOccasion}
              onChange={(val) => onChange({ specialOccasion: val })}
              options={[
                { value: "cumpleaños", label: "Cumpleaños" },
                { value: "aniversario", label: "Aniversario" },
                { value: "cena negocio", label: "Cena de negocios" },
                { value: "otro", label: "Otro" },
              ]}
            />
          </FormField>
          {!cotizando && (
            <FormField label="Celular *">
              <Input type="tel" value={restaurant.phone} onChange={(e) => onChange({ phone: e.target.value })} placeholder="+57 300 123 4567" />
            </FormField>
          )}
          <div className="md:col-span-2 space-y-3">
            <label className="text-sm font-medium text-gray-700">Restricciones alimentarias</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {["Vegano", "Sin Gluten", "Halal", "Lactosa", "Nueces", "Mariscos"].map((res) => (
                <label key={res} className="flex items-center gap-2 p-2 rounded-lg border border-gray-border cursor-pointer hover:border-slate-400 transition-colors">
                  <input
                    type="checkbox"
                    checked={restaurant.dietaryRestrictions.includes(res)}
                    onChange={() => toggleRestriction(res)}
                    className="rounded text-primary focus:ring-primary"
                  />
                  <span className="text-xs text-gray-600">{res}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>

      <FinancialSection 
        supplierName={restaurant.supplierName}
        supplierCost={restaurant.supplierCost}
        supplierPaymentMethod={restaurant.supplierPaymentMethod}
        isPaymentMethodRequired={false}
        paymentMethods={paymentMethods}
        ta={restaurant.ta}
        incluyeIva={restaurant.incluyeIva}
        suppliers={suppliers}
        onChange={(updates) => onChange(updates)}
        cotizando={cotizando}
      />

      {cotizando && (
        <ImagesField
          images={restaurant.images}
          quoteId={quoteId}
          lineId={lineId}
          onChange={(images) => onChange({ images })}
          onError={triggerError}
        />
      )}
    </div>
  );
}