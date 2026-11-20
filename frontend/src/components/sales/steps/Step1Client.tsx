import { useCallback, useState, useId } from "react";
import { Users, TriangleAlert, CircleHelp } from "lucide-react";
import { FormField, Input, Combobox, Select } from "../../ui/Form";
import { AsyncCombobox } from "../../ui/AsyncCombobox";
import { WizardFormData, FijarCampo, conClienteComoPrimerViajero } from "../wizardData";
import type { AppData } from "../../../types";
import { DatePicker } from "../forms/TicketForm";
import { Button } from "../../ui/Button";
import { getAvatarGradient, todayInBogota, formatDate } from "../../../utils/formatters";
import * as api from "../../../api";
import { usePermissions } from "../../../context/PermissionsContext";

interface Props { form: WizardFormData; set: FijarCampo; data: AppData; errors: Record<string, string> }

export function Step1Client({ form, set, data, errors }: Props) {
  // El cliente elegido se guarda aquí: ya no se puede buscar en data.clients,
  // porque el catálogo completo ya no viaja al navegador.
  const [clienteElegido, setClienteElegido] = useState<any>(null);

  const buscarClientes = useCallback(async (q: string) => {
    const res = await api.listClients({ search: q || undefined, perPage: 20, status: 'active' });
    return (res?.data || []).map((c: any) => ({ value: c.name, label: c.name, data: c }));
  }, []);

  const { scopeOf } = usePermissions();
  const saleDateHelpId = useId();
  const canBackdate = scopeOf("sales", "backdate") === "all";
  const today = todayInBogota();
  const [dateError, setDateError] = useState<string | null>(null);
  // Al cambiar la fecha de la venta, un abono que quede antes de ella (o una venta que vuelva a hoy) pierde su
  // día propio y toma el de la venta: el servidor rechazaría un abono anterior a la venta.
  const changeSaleDate = (value: string) => {
    setDateError(null);
    set("saleDate", value);
    const backdated = !!value && value < today;
    set("payments", (form.payments || []).map(p => (backdated && p.date && p.date >= value ? p : { ...p, date: undefined })));
  };
  // Un borrador guardado cuando se tenía el permiso puede traer fechas anteriores que ya no se ven ni se pueden
  // cambiar: el servidor rechazaría la venta (403). Se avisa y se ofrece quitarlas; nunca en silencio.
  const draftHasBackdate = !canBackdate && ((!!form.saleDate && form.saleDate < today) || (form.payments || []).some(p => p.date));
  const clearBackdate = () => {
    set("saleDate", "");
    set("payments", (form.payments || []).map(p => ({ ...p, date: undefined })));
  };
  // Elegir asesor exige listar usuarios: solo quien ve todas las ventas (spec 025, H2). Los demás venden a su nombre.
  const eligeAsesor = scopeOf("sales", "view") === "all";

  const buscarAsesores = useCallback(async (q: string) => {
    const res = await api.listUsers({ search: q || undefined, perPage: 20 });
    return (res?.data || [])
      .filter((u: any) => u.status === 'active')
      .map((u: any) => ({ value: u.name, label: u.name, data: u }));
  }, []);

  const buscarComisionistas = useCallback(async (q: string) => {
    const res = await api.listCommissionAgents({ search: q || undefined, perPage: 20 });
    return (res?.data || []).map((a: any) => ({ value: a.name, label: a.name, data: a }));
  }, []);

  return (
    <div className="animate-fade-in space-y-1">
        <div className="flex items-center gap-2 mb-4">
          <div className="p-2 bg-primary/10 rounded-lg">
            <Users size={20} className="text-primary" />
          </div>
          <div>
            <h3 className="font-bold text-primary text-base">
              Cliente y Comisionista
            </h3>
            <p className="text-xs text-gray-500">
              Selecciona el cliente y los datos del comisionista si aplica.
            </p>
          </div>
        </div>

        {draftHasBackdate && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-900/20 dark:text-amber-200">
            <p className="flex items-start gap-2">
              <TriangleAlert size={16} className="mt-px shrink-0" aria-hidden />
              <span>
                Este borrador trae fechas anteriores
                {form.saleDate ? ` (venta del ${formatDate(form.saleDate)})` : " en sus abonos"}, pero ya no tienes permiso para
                registrar ventas con fecha anterior. Quítalas para poder guardar: la venta quedará con la fecha de hoy.
              </span>
            </p>
            <Button type="button" size="sm" variant="outline" onClick={clearBackdate}>Quitar las fechas anteriores</Button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField label="Cliente *" error={errors.clientId}>
            <AsyncCombobox
              value={form.clientId}
              onChange={(val, opt) => {
                set("clientId", val);
                set("clientData", opt?.data);
                setClienteElegido(opt?.data ?? null);
                // Si ya había servicios cargados (p. ej. venia de una cotización sin cliente),
                // el cliente no se precargó como viajero en ninguno — repórtalo donde falte.
                if (opt?.data) {
                  const conCliente = conClienteComoPrimerViajero(form, opt.data);
                  set("tickets", conCliente.tickets);
                  set("hotels", conCliente.hotels);
                  set("insurances", conCliente.insurances);
                  set("plans", conCliente.plans);
                  set("tours", conCliente.tours);
                  set("cruises", conCliente.cruises);
                }
              }}
              fetchOptions={buscarClientes}
              placeholder="Escribe para buscar un cliente..."
              emptyText="Ningún cliente coincide"
              error={errors.clientId}
            />
          </FormField>

          <FormField label="Asesor *">
            {!eligeAsesor ? (
              <Input value={form.asesorName} readOnly />
            ) : (
            <AsyncCombobox
              value={form.asesorName}
              onChange={(val, opt) => {
                if (opt?.data) {
                  set("asesorId", String(opt.data.id));
                  set("asesorName", opt.data.name);
                } else {
                  set("asesorName", val);
                }
              }}
              fetchOptions={buscarAsesores}
              placeholder="¿Quién realiza la venta?"
              emptyText="Ningún asesor coincide"
            />
            )}
          </FormField>

          <FormField label="Comisionista / Referido" error={errors.commissionAgent}>
            <AsyncCombobox
              value={form.commissionAgentName || ""}
              onChange={(val, opt) => {
                if (!val) {
                  set("commissionAgentId", "");
                  set("commissionAgentName", "");
                  set("commissionAgentAmount", "0");
                  set("commissionAgentRetentionPercentage", "0");
                  set("commissionAgentNetPayment", "0");
                } else {
                  if (opt?.data) {
                    set("commissionAgentId", String(opt.data.id));
                    set("commissionAgentName", opt.data.name);
                  } else {
                    set("commissionAgentId", "");
                    set("commissionAgentName", val);
                  }
                }
              }}
              fetchOptions={buscarComisionistas}
              placeholder="Venta Directa (Sin Comisionista)"
              emptyText="Ningún comisionista coincide"
              error={errors.commissionAgent}
            />
          </FormField>

          {canBackdate && (
            <FormField
              label={
                <span className="flex items-center gap-1.5">
                  Fecha de la Venta
                  <span className="group relative inline-flex">
                    <button
                      type="button"
                      aria-label="Cómo funciona la fecha de venta"
                      aria-describedby={saleDateHelpId}
                      className="rounded-full text-gray-500 hover:text-primary focus:outline-none focus:ring-2 focus:ring-primary/50"
                    >
                      <CircleHelp size={16} aria-hidden="true" />
                    </button>
                    <span
                      id={saleDateHelpId}
                      role="tooltip"
                      className="invisible absolute bottom-full right-0 z-50 w-64 rounded-lg bg-slate-900 px-3 py-2 text-xs font-normal text-white shadow-lg group-hover:visible group-focus-within:visible"
                    >
                      Déjala vacía para registrar la venta con fecha de hoy. Elige una fecha anterior para cargar una venta histórica: contará en ese día y podrás registrar servicios ya ocurridos. Los abonos tomarán esa fecha por defecto y podrás ajustarlos entre ese día y hoy. No se permiten fechas futuras; se usa el día de Bogotá.
                    </span>
                  </span>
                </span>
              }
              error={dateError || errors.saleDate}
            >
              <DatePicker
                value={form.saleDate || ""}
                onChange={changeSaleDate}
                max={today}
                triggerError={setDateError}
                fieldName="Fecha de la Venta"
                popoverDirection="up"
                textClassName=""
              />
            </FormField>
          )}

        </div>

        {/* Client preview card */}
        {form.clientId && (() => {
          // El cliente lo devuelve el propio selector, no una lista global.
          const client = (clienteElegido ?? form.clientData);
          if (!client || client.name !== form.clientId) return null;
          if (!client) return null;
          const gradient = getAvatarGradient(client.name);
          const initials = client.name.split(" ").filter(Boolean).map((n: string) => n[0]).slice(0, 2).join("").toUpperCase();
          return (
            <div className="mt-4 bg-white border border-gray-200 rounded-xl p-4 flex items-center gap-4 shadow-sm">
              <div className={`w-12 h-12 rounded-full bg-gradient-to-tr ${gradient} flex items-center justify-center font-bold text-sm shadow-sm flex-shrink-0`}>
                {initials}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-gray-800 text-sm truncate">
                  {client.name}
                </p>
                <p className="text-xs text-gray-500">
                  {client.docType} {client.docNumber} · {client.email}
                </p>
              </div>
            </div>
          );
        })()}
      </div>
  );
}
