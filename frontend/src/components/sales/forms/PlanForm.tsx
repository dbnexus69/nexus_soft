import { useState, useEffect, useId } from "react";
import { Package, Plane, Users, Briefcase, Trash2, PlusCircle, Link2, Plus, Car, Bus, Building2, FileText } from "lucide-react";
import * as api from "../../../api";
import { FormField, Input, Combobox, Select, CurrencyInput} from "../../ui/Form";
import { Button } from "../../ui/Button";
import { ImagesField } from "./VoucherField";
import { PlanData, GuestInfo, SaleProductId } from "../../../types";
import { DateTimePicker } from "./TicketForm";
import type { AppData, TravelPackage, CorrectionLock } from "../../../types";
import type { ClienteDelFormulario } from "../wizardData";
import { calcularIva } from "../../../utils/iva";
import { paymentSourceOptions } from "../../../utils/paymentSources";
import { formatCurrency } from "../../../utils/formatters";

interface PlanFormProps {
  plan: PlanData;
  onChange: (updates: Partial<PlanData>) => void;
  data: AppData;
  triggerError?: (msg: string) => void;
  mainClient?: ClienteDelFormulario;
  onAddLinkedService?: (productType: SaleProductId, planIdx: number) => void;
  onEditLinkedService?: (productType: SaleProductId, itemIdx: number) => void;
  planIndex?: number;
  linkedServices?: Array<{ productId: SaleProductId; label: string; idx: number }>;
  /** Cotizando (spec 007): sin números de reserva/vuelo/tiquete/confirmación ni integrantes — no existen todavía. */
  cotizando?: boolean;
  /** Solo al cargar una venta con fecha anterior y permiso (spec 047). */
  allowPastDates?: boolean;
  /** Spec 021: para las fotos del servicio, solo mientras se cotiza. */
  quoteId?: number;
  lineId?: string;
  /** Al corregir una venta (spec 045): lo bloqueado por el check-in. */
  lock?: CorrectionLock;
}

export function PlanForm({
  plan,
  onChange,
  data,
  triggerError,
  mainClient,
  onAddLinkedService,
  onEditLinkedService,
  planIndex = 0,
  linkedServices = [],
  cotizando = false, allowPastDates = false,
  quoteId,
  lineId,
  lock,
}: PlanFormProps) {
  // Un sentido con check-in hecho o cancelado no se corrige, y con él no se agregan ni quitan integrantes.
  const idaBloqueada = Boolean(lock?.planDirections.includes('ida'));
  const regresoBloqueado = Boolean(lock?.planDirections.includes('regreso'));
  const integrantesBloqueados = Boolean(lock?.passengersLocked);
  // Un id por instancia: con dos servicios iguales en pantalla, un id fijo hacía que el texto del segundo marcara el primero.
  const idIva = useId();
  const minDateTime = allowPastDates ? "" : (() => {
    const now = new Date();
    const tzOffset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - tzOffset).toISOString().slice(0, 16);
  })();

  const addGuest = () => {
    onChange({ guests: [...plan.guests, { name: "", docType: "CC", docNumber: "" }] });
  };

  const removeGuest = (gIdx: number) => {
    onChange({ guests: plan.guests.filter((_, i) => i !== gIdx) });
  };

  const updateGuest = (gIdx: number, gUpdates: Partial<GuestInfo>) => {
    const nextGuests = [...plan.guests];
    nextGuests[gIdx] = { ...nextGuests[gIdx], ...gUpdates };
    onChange({ guests: nextGuests });
  };

  // El catálogo de paquetes ya no viaja en /config/all: solo hace falta aquí.
  // Se pide el listado ligero al abrir el formulario, y el detalle completo
  // del paquete concreto que el usuario elija.
  const [packages, setPackages] = useState<TravelPackage[]>([]);
  const [loadingPackage, setLoadingPackage] = useState(false);

  useEffect(() => {
    let vivo = true;
    api.getConfigSection('packages')
      .then((res) => { if (vivo) setPackages(Array.isArray(res) ? res : (res?.data || [])); })
      .catch(() => { if (vivo) setPackages([]); });
    return () => { vivo = false; };
  }, []);

  // Spec 060: el paquete de catálogo del que salió esta línea, si salió de uno — se pide al vuelo, no
  // viaja precargado en el formulario, para no quedar con una URL firmada (5 min) vieja si el
  // formulario está abierto un rato. Decisión 12: en Ventas es solo para ver el documento; decisión
  // nueva (2026-11-27): en Cotizaciones, si es "Por proveedor", la línea no pide nada más — ya está.
  const [catalogPackage, setCatalogPackage] = useState<TravelPackage | null>(null);
  useEffect(() => {
    if (!plan.packageId) { setCatalogPackage(null); return; }
    let vivo = true;
    api.getConfigItem('packages', Number(plan.packageId))
      .then((pkg: TravelPackage) => { if (vivo) setCatalogPackage(pkg); })
      .catch(() => { if (vivo) setCatalogPackage(null); });
    return () => { vivo = false; };
  }, [plan.packageId]);
  const esPorProveedor = catalogPackage?.origin === 'supplier';

  const [cargandoDocumento, setCargandoDocumento] = useState(false);
  const verDocumentoDelPaquete = async () => {
    if (!catalogPackage?.document) return;
    setCargandoDocumento(true);
    try {
      const { url } = await api.getSupplierDocumentUrl(catalogPackage.document.id);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch {
      triggerError?.('No se pudo abrir el documento del paquete');
    } finally {
      setCargandoDocumento(false);
    }
  };

  // Spec 060 (ajuste 2026-11-28): en una venta real el paquete "Por proveedor" sigue a mano por
  // completo (decisión del usuario) — esto solo muestra la imagen del documento como referencia
  // mientras se llenan hotel, vuelo y los demás campos, nunca los reemplaza.
  const documentoEsImagen = Boolean(esPorProveedor && catalogPackage?.document?.mimeType?.startsWith('image/'));
  const [imagenDocumento, setImagenDocumento] = useState<string | null>(null);
  useEffect(() => {
    if (!documentoEsImagen || !catalogPackage?.document) { setImagenDocumento(null); return; }
    let vivo = true;
    api.getSupplierDocumentUrl(catalogPackage.document.id)
      .then(({ url }) => { if (vivo) setImagenDocumento(url); })
      .catch(() => { if (vivo) setImagenDocumento(null); });
    return () => { vivo = false; };
  }, [documentoEsImagen, catalogPackage?.document?.id]);

  const handleSelectPackage = async (packageName: string) => {
    const resumen = packages.find((p) => p.name === packageName);
    if (!resumen) return;
    setLoadingPackage(true);
    let pkg = resumen;
    try {
      pkg = await api.getConfigItem('packages', resumen.id);
      setCatalogPackage(pkg);
    } catch {
      triggerError?.('No se pudo cargar el detalle del paquete');
    } finally {
      setLoadingPackage(false);
    }
    if (pkg.origin === 'supplier') {
      // "Por proveedor": nada que transcribir, los datos ya están en el catálogo (spec 060).
      onChange({
        packageId: pkg.id,
        packageName: pkg.name,
        planName: pkg.name,
        supplierCost: pkg.rates?.supplierCost || 0,
        ta: pkg.rates?.ta || 0,
        incluyeIva: pkg.rates?.incluyeIva !== false,
        adultsCount: 2,
        childrenCount: 0,
      });
    } else {
      onChange({
        packageId: pkg.id,
        packageName: pkg.name,
        planName: pkg.name,
        hotelName: pkg.accommodation?.hotel || "",
        supplier: pkg.accommodation?.supplier || "",
        airline: pkg.flight?.airline || "",
        flightNumber: (pkg.flight?.legs?.[0]?.flightNumber || "").replace(/[^a-zA-Z0-9- ]/g, "").toUpperCase().slice(0, 8),
        transportType: pkg.flight?.transportType || 'Aereo',
        observations: `Incluye: ${pkg.includedServices || 'N/A'}\nNo Incluye: ${pkg.notIncluded || 'N/A'}`,
        // Mismo bloque financiero que uno "Por proveedor" (spec 060, ajuste 2026-11-28): el catálogo ya
        // no guarda tarifa por persona, así que esto también se autocompleta aquí.
        supplierCost: pkg.rates?.supplierCost || 0,
        ta: pkg.rates?.ta || 0,
        incluyeIva: pkg.rates?.incluyeIva !== false,
        adultsCount: 2,
        childrenCount: 0,
      });
    }
  };

  // Al cotizar, un paquete "Por proveedor" no pide nada más: lo que hace falta ya está en el catálogo
  // (nombre, destino, costo/ganancia/IVA), nada que transcribir del documento (decisión del usuario,
  // 2026-11-27). En una venta real sigue el formulario completo de siempre (llenado manual, spec 060).
  if (cotizando && esPorProveedor) {
    return (
      <div className="space-y-4 animate-fade-in">
        <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-xl border border-gray-100 dark:border-slate-700 space-y-3">
          <h4 className="text-xs font-bold text-primary uppercase tracking-widest flex items-center gap-2">
            <Package size={14} /> Paquete por proveedor
          </h4>
          <dl className="divide-y divide-gray-100 dark:divide-slate-700">
            <div className="flex items-baseline justify-between gap-4 py-2">
              <dt className="text-sm text-gray-500 dark:text-slate-400">Paquete</dt>
              <dd className="text-sm font-semibold text-gray-700 dark:text-slate-100 text-right">{catalogPackage?.name}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 py-2">
              <dt className="text-sm text-gray-500 dark:text-slate-400">Destino</dt>
              <dd className="text-sm font-semibold text-gray-700 dark:text-slate-100 text-right">{catalogPackage?.destination}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 py-2">
              <dt className="text-sm text-gray-500 dark:text-slate-400">Costo Proveedor</dt>
              <dd className="text-sm font-semibold text-gray-700 dark:text-slate-100 text-right">{formatCurrency(catalogPackage?.rates?.supplierCost || 0)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 py-2">
              <dt className="text-sm text-gray-500 dark:text-slate-400">Ganancia</dt>
              <dd className="text-sm font-semibold text-gray-700 dark:text-slate-100 text-right">{formatCurrency(catalogPackage?.rates?.ta || 0)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 py-2">
              <dt className="text-sm text-gray-500 dark:text-slate-400">IVA</dt>
              <dd className="text-sm font-semibold text-gray-700 dark:text-slate-100 text-right">{catalogPackage?.rates?.incluyeIva !== false ? 'Incluido' : 'No incluido'}</dd>
            </div>
          </dl>
          {catalogPackage?.document ? (
            <button
              type="button"
              disabled={cargandoDocumento}
              onClick={verDocumentoDelPaquete}
              className="flex items-center gap-1.5 text-sm text-highlight hover:underline disabled:opacity-50"
            >
              <FileText size={14} /> {cargandoDocumento ? 'Abriendo...' : catalogPackage.document.name}
            </button>
          ) : (
            <p className="text-sm text-gray-500 dark:text-slate-400">Sin documento todavía.</p>
          )}
        </div>

        {packages.length > 0 && (
          <FormField label="¿No es este paquete?">
            <Combobox
              value={plan.planName}
              onChange={(val) => handleSelectPackage(val)}
              options={packages.map((p) => ({ value: p.name, label: `${p.name} - ${p.destination}` }))}
              placeholder="Buscar otro paquete..."
            />
          </FormField>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Selector de Catálogo */}
      {packages.length > 0 && (
        <div className="bg-primary/5 p-4 rounded-xl border border-primary/10 mb-4">
          <h4 className="text-xs font-bold text-primary uppercase tracking-widest mb-3 flex items-center gap-2">
            <Package size={14} className="text-accent" /> Importar desde Catálogo de Paquetes
          </h4>
          <Combobox
            value={plan.planName}
            onChange={(val) => handleSelectPackage(val)}
            options={packages.map((p) => ({ value: p.name, label: `${p.name} - ${p.destination} (${p.nights} noches)` }))}
            placeholder="Busca un paquete registrado..."
          />
          <p className="text-xs text-gray-500 mt-2 italic">
            {loadingPackage
              ? 'Cargando datos del paquete...'
              : '* Al seleccionar un paquete se autocompletarán los datos base (Hotel, Aerolínea, Vuelo).'}
          </p>
        </div>
      )}

      {esPorProveedor && catalogPackage?.document && (
        <div className="space-y-2">
          {imagenDocumento && (
            // Grande a propósito (spec 060, ajuste 2026-11-28): el documento trae toda la info del
            // paquete (itinerario, precios, condiciones) — una miniatura chica no se puede leer.
            <button
              type="button"
              onClick={verDocumentoDelPaquete}
              className="block w-full rounded-xl border border-gray-200 dark:border-slate-700 overflow-hidden hover:opacity-90 transition-opacity"
              title="Ver el documento completo"
            >
              <img src={imagenDocumento} alt={catalogPackage.document.name} className="w-full max-h-[80vh] object-contain bg-gray-50 dark:bg-slate-900" />
            </button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={cargandoDocumento}
            onClick={verDocumentoDelPaquete}
            className="flex items-center gap-2"
          >
            <FileText size={14} /> {cargandoDocumento ? 'Abriendo...' : `Ver documento del paquete (${catalogPackage.document.name})`}
          </Button>
        </div>
      )}

      <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-xl border border-gray-100 dark:border-slate-700">
        <h4 className="text-xs font-bold text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
          <Package size={14} />
          Información General
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FormField label="Nombre del Plan" className="md:col-span-3">
            <Input
              value={plan.planName}
              onChange={(e) => onChange({ planName: e.target.value })}
              placeholder="Ej: Plan Cancún Todo Incluido (Máx 50)"
              maxLength={50}
            />
          </FormField>
          <FormField label="Adultos">
            <Input
              type="text"
              value={plan.adultsCount !== undefined ? plan.adultsCount : ""}
              onChange={(e) => {
                const cleaned = e.target.value.replace(/\D/g, "").slice(0, 3);
                onChange({ adultsCount: cleaned === "" ? undefined : Number(cleaned) });
              }}
              placeholder="Solo números, máx 999"
            />
          </FormField>
          <FormField label="Menores">
            <Input
              type="text"
              value={plan.childrenCount !== undefined ? plan.childrenCount : ""}
              onChange={(e) => {
                const cleaned = e.target.value.replace(/\D/g, "").slice(0, 3);
                onChange({ childrenCount: cleaned === "" ? undefined : Number(cleaned) });
              }}
              placeholder="Solo números, máx 999"
            />
          </FormField>
        </div>
      </div>

      {/* ── Hotel: separado del vuelo/transporte, no se mezclan ─── */}
      <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-xl border border-gray-100 dark:border-slate-700">
        <h4 className="text-xs font-bold text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
          <Building2 size={14} />
          Hotel del Plan
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField label="Nombre del Hotel">
            <Input
              value={plan.hotelName}
              onChange={(e) => onChange({ hotelName: e.target.value })}
              placeholder="Ej: Riu Palace (Máx 50)"
              maxLength={50}
            />
          </FormField>
          {!cotizando && (
            <FormField label="Código de reserva">
              <Input
                value={plan.reservationNumber}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
                  onChange({ reservationNumber: cleaned });
                }}
                placeholder="Código de hotel / voucher (Máx 20)"
                maxLength={20}
              />
            </FormField>
          )}
          <FormField label={<span>Entrada al hotel {!cotizando && <span className="text-red-500">*</span>}</span>}>
            <DateTimePicker
              date={plan.startDate || ""}
              time={plan.startTime || ""}
              onChange={(d, t) => onChange({ startDate: d, startTime: t })}
              min={minDateTime}
              triggerError={triggerError}
              fieldName="Ingreso al hotel del plan"
            />
          </FormField>
          <FormField label={<span>Salida del hotel {!cotizando && <span className="text-red-500">*</span>}</span>}>
            <DateTimePicker
              date={plan.endDate || ""}
              time={plan.endTime || ""}
              onChange={(d, t) => onChange({ endDate: d, endTime: t })}
              min={minDateTime}
              triggerError={triggerError}
              fieldName="Salida del hotel del plan"
            />
          </FormField>
        </div>
      </div>

      {/* ── Vuelo / Transporte: separado del hotel, no se mezclan ─── */}
      <div className={`p-4 rounded-xl border transition-all ${
        plan.transportType === 'Terrestre'
          ? 'bg-emerald-50/30 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-800/40'
          : 'bg-blue-50/30 dark:bg-blue-950/20 border-blue-200/80 dark:border-blue-800/40'
      }`}>
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-4 gap-2">
            <h4 className={`text-xs font-bold uppercase tracking-widest flex items-center gap-2 ${
              plan.transportType === 'Terrestre' ? 'text-emerald-700 dark:text-emerald-300' : 'text-blue-700 dark:text-blue-300'
            }`}>
              {plan.transportType === 'Terrestre' ? <Car size={16} /> : <Plane size={16} />}
              {plan.transportType === 'Terrestre' ? 'Transporte Terrestre del Plan' : 'Vuelo del Plan'}
            </h4>
            <div className="flex items-center gap-2 bg-white dark:bg-slate-800 p-1 rounded-lg border border-gray-200 dark:border-slate-700 shadow-sm">
              <button
                type="button"
                onClick={() => onChange({ transportType: 'Aereo' })}
                className={`px-3 py-1 text-xs font-bold rounded-md transition-colors ${
                  plan.transportType !== 'Terrestre'
                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300 shadow-sm'
                    : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-slate-700'
                }`}
              >
                <Plane size={14} aria-hidden="true" className="inline mr-1" /> Aéreo
              </button>
              <button
                type="button"
                onClick={() => onChange({ transportType: 'Terrestre' })}
                className={`px-3 py-1 text-xs font-bold rounded-md transition-colors ${
                  plan.transportType === 'Terrestre'
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300 shadow-sm'
                    : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-slate-700'
                }`}
              >
                <Bus size={14} aria-hidden="true" className="inline mr-1" /> Terrestre
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <FormField label={plan.transportType === 'Terrestre' ? 'Empresa de Transporte Terrestre' : 'Aerolínea'}>
              {plan.transportType === 'Terrestre' ? (
                <Combobox
                  value={plan.airline || ""}
                  onChange={(val) => onChange({ airline: val })}
                  options={[
                    { value: "Flota Magdalena", label: "Flota Magdalena" },
                    { value: "Expreso Brasilia", label: "Expreso Brasilia" },
                    { value: "Berlinas del Fonce", label: "Berlinas del Fonce" },
                    { value: "Copetran", label: "Copetran" },
                    { value: "Rápido Ochoa", label: "Rápido Ochoa" },
                    { value: "Coomotor", label: "Coomotor" },
                    { value: "Transporte Especial Privado", label: "Transporte Especial Privado" },
                    { value: "Bus de Turismo", label: "Bus de Turismo" },
                    { value: "Chiva Turística", label: "Chiva Turística" },
                    { value: "Van Privada", label: "Van Privada" },
                  ]}
                  placeholder="Seleccionar o escribir empresa de transporte..."
                />
              ) : (
                <Combobox
                  value={plan.airline}
                  onChange={(val) => onChange({ airline: val })}
                  options={(data?.config?.airlines || []).map((a) => ({ value: a.name, label: a.name }))}
                  placeholder="Seleccionar aerolínea..."
                />
              )}
            </FormField>
            {!cotizando && (
            <FormField label={plan.transportType === 'Terrestre' ? 'Placa / Vehículo / Bus' : 'Número de Vuelo'}>
              <Input
                value={plan.flightNumber}
                onChange={(e) => {
                  // Sin espacios al inicio: un campo opcional no puede quedar con solo espacios.
                  const cleaned = e.target.value.replace(/[^a-zA-Z0-9- ]/g, "").trimStart().toUpperCase().slice(0, 8);
                  onChange({ flightNumber: cleaned });
                }}
                placeholder={plan.transportType === 'Terrestre' ? "Ej: XYZ-123 / Bus #4" : "Ej: AV9301"}
                maxLength={8}
              />
            </FormField>
            )}
            {!cotizando && (
            <FormField label={plan.transportType === 'Terrestre' ? 'Silla / Puesto' : 'Número de Tiquete'}>
              <Input
                value={plan.ticketNumber}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/[^a-zA-Z0-9- ]/g, "").trimStart().slice(0, 14);
                  onChange({ ticketNumber: cleaned });
                }}
                placeholder={plan.transportType === 'Terrestre' ? "Ej: Silla #12" : "13 a 14 dígitos numéricos"}
                maxLength={14}
              />
            </FormField>
            )}
            {!cotizando && (
             <FormField label={plan.transportType === 'Terrestre' ? 'Código Reserva Terrestre' : 'Confirmación Vuelo'}>
               <Input
                 value={plan.confirmationNumber || ""}
                 onChange={(e) => {
                   const cleaned = e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 8);
                   onChange({ confirmationNumber: cleaned });
                 }}
                 placeholder={plan.transportType === 'Terrestre' ? "Ej: TER-991" : "Ej: AB1234"}
                 maxLength={8}
               />
             </FormField>
            )}
            <fieldset disabled={idaBloqueada} className="contents">
            <FormField label={<span>{plan.transportType === 'Terrestre' ? 'Salida Origen (Ida)' : 'Fecha Ida (Vuelo)'} <span className="text-red-500">*</span></span>}>
              <DateTimePicker
                date={plan.flightDepartureDate || ""}
              time={plan.flightDepartureTime || ""}
                onChange={(d, t) => onChange({ flightDepartureDate: d, flightDepartureTime: t })}
                min={minDateTime}
                triggerError={triggerError}
                fieldName={plan.transportType === 'Terrestre' ? 'Salida de ida en bus' : 'Salida de ida del vuelo'}
              />
            </FormField>
            <FormField label={<span>{plan.transportType === 'Terrestre' ? 'Llegada Destino (Ida)' : 'Llegada Ida (Vuelo)'} <span className="text-red-500">*</span></span>}>
              <DateTimePicker
                date={plan.flightDepartureArrivalDate || ""}
              time={plan.flightDepartureArrivalTime || ""}
                onChange={(d, t) => onChange({ flightDepartureArrivalDate: d, flightDepartureArrivalTime: t })}
                min={minDateTime}
                triggerError={triggerError}
                fieldName={plan.transportType === 'Terrestre' ? 'Llegada a destino en bus' : 'Llegada de ida del vuelo'}
              />
            </FormField>
            </fieldset>
            <fieldset disabled={regresoBloqueado} className="contents">
            <FormField label={<span>{plan.transportType === 'Terrestre' ? 'Salida Destino (Regreso)' : 'Fecha Vuelta (Vuelo)'} <span className="text-red-500">*</span></span>}>
              <DateTimePicker
                date={plan.flightReturnDate || ""}
              time={plan.flightReturnTime || ""}
                onChange={(d, t) => onChange({ flightReturnDate: d, flightReturnTime: t })}
                min={minDateTime}
                triggerError={triggerError}
                fieldName={plan.transportType === 'Terrestre' ? 'Salida de regreso en bus' : 'Salida de vuelta del vuelo'}
              />
            </FormField>
            <FormField label={<span>{plan.transportType === 'Terrestre' ? 'Llegada Origen (Regreso)' : 'Llegada Vuelta (Vuelo)'} <span className="text-red-500">*</span></span>}>
              <DateTimePicker
                date={plan.flightReturnArrivalDate || ""}
              time={plan.flightReturnArrivalTime || ""}
                onChange={(d, t) => onChange({ flightReturnArrivalDate: d, flightReturnArrivalTime: t })}
                min={minDateTime}
                triggerError={triggerError}
                fieldName={plan.transportType === 'Terrestre' ? 'Llegada a origen en bus' : 'Llegada de vuelta del vuelo'}
              />
            </FormField>
            </fieldset>
          </div>
        </div>

      <div className="bg-emerald-50/20 dark:bg-emerald-500/10 p-4 rounded-xl border border-emerald-100 dark:border-emerald-500/20">
        <h4 className="text-xs font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-widest mb-4 flex items-center gap-2">
          <Briefcase size={14} /> Finanzas
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {!cotizando && (
          <FormField label="Nombre del Proveedor">
            <Combobox
              value={plan.supplier}
              onChange={(val) => onChange({ supplier: val })}
              options={(data?.config?.suppliers || []).map((s) => ({ value: s.name, label: s.name }))}
              placeholder="Seleccionar proveedor..."
            />
          </FormField>
          )}
          <FormField label="Costo Proveedor">
            <CurrencyInput
              required
              value={plan.supplierCost === 0 ? "" : plan.supplierCost}
              onChange={(val) =>
                onChange({
                  supplierCost: val === "" ? 0 : Number(val),
                })
              }
            />
          </FormField>
          <FormField label="Ganancia">
            <CurrencyInput
              required
              value={plan.ta === 0 ? "" : plan.ta}
              onChange={(val) =>
                onChange({
                  ta: val === "" ? 0 : Number(val),
                })
              }
            />
          </FormField>
          {!cotizando && (
          <FormField label="Pagado al proveedor con">
            <Combobox
              value={plan.supplierPaymentMethod || ""}
              onChange={(val) => onChange({ supplierPaymentMethod: val })}
              options={paymentSourceOptions(data?.config?.cards, plan.supplierPaymentMethod)}
              placeholder="Seleccionar medio de pago..."
              direction="up"
            />
          </FormField>
          )}
        </div>
        <div className="flex items-center gap-3 mt-4">
          <input
            type="checkbox"
            id={idIva}
            checked={plan.incluyeIva !== false}
            onChange={(e) => onChange({ incluyeIva: e.target.checked })}
            className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary"
          />
          <label htmlFor={idIva} className="text-sm font-medium text-gray-700 dark:text-slate-300">
            Este servicio lleva IVA (19% sobre la ganancia)
            {plan.incluyeIva !== false && (plan.ta || 0) > 0 && ` — $${calcularIva(Number(plan.ta) || 0).toLocaleString('es-CO', { minimumFractionDigits: 0 })}`}
          </label>
        </div>
      </div>

      <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-xl border border-gray-100 dark:border-slate-700">
        {!cotizando && (
        <div className="flex items-center justify-between mb-4">
          <h4 className="text-xs font-bold text-primary uppercase tracking-widest flex items-center gap-2">
            <Users size={14} />
            Integrantes del Plan
          </h4>
          {!integrantesBloqueados && <Button type="button" variant="outline" size="sm" onClick={addGuest}>
            <PlusCircle size={14} className="mr-1" />
            Agregar
          </Button>}
        </div>
        )}
        {!cotizando && (
        <div className="space-y-3">
          {plan.guests.map((guest, gIdx) => (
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
              {plan.guests.length > 1 && !integrantesBloqueados && (
                <Button type="button" variant="outline" size="sm" onClick={() => removeGuest(gIdx)}>
                  <Trash2 size={14} className="text-red-500" />
                </Button>
              )}
            </div>
          ))}
        </div>
        )}
        <div className="mt-4">
          <FormField label="Observaciones">
            <textarea
              className="w-full text-sm p-3 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all resize-none"
              rows={3}
              value={plan.observations || ""}
              onChange={(e) => onChange({ observations: e.target.value })}
              placeholder="Notas, inclusiones, excepciones..."
            />
          </FormField>
        </div>
      </div>

      {/* Sección de Servicios Adicionales Vinculados a este Paquete */}
      <div className="bg-gradient-to-r from-purple-50/60 to-indigo-50/60 dark:from-purple-950/30 dark:to-indigo-950/30 p-5 rounded-2xl border border-purple-200/80 dark:border-purple-800/40 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-purple-600 text-white rounded-xl shadow-md">
              <Link2 size={18} />
            </div>
            <div>
              <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                Servicios Adicionales Vinculados a este Paquete
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Si este paquete requiere servicios extra no incluidos (Tours, Tiquetes, Asistencia Médica, etc.), añádelos aquí.
              </p>
            </div>
          </div>
        </div>

        {/* Lista de servicios ya vinculados a este paquete */}
        {linkedServices.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {linkedServices.map((item, idx) => (
              <div key={idx} className="flex items-center justify-between bg-white dark:bg-slate-900 p-3 rounded-xl border border-purple-100 dark:border-purple-900/50 shadow-sm">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-purple-700 dark:text-purple-300">
                    {item.label} #{item.idx + 1}
                  </span>
                  <span className="text-xs bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300 px-2 py-0.5 rounded-full font-medium">
                    Vinculado
                  </span>
                </div>
                {onEditLinkedService && (
                  <button
                    type="button"
                    onClick={() => onEditLinkedService(item.productId, item.idx)}
                    className="text-xs text-primary font-bold hover:underline"
                  >
                    Editar
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="bg-[#ffffff] dark:bg-slate-900 p-3 rounded-xl border border-dashed border-purple-200 dark:border-purple-800 text-center">
            <p className="text-xs text-slate-500">No hay otros servicios vinculados aún a este paquete.</p>
          </div>
        )}

        {/* Botones de acción rápida para añadir servicios directamente al paquete */}
        {onAddLinkedService && (
          <div className="pt-2 border-t border-purple-100 dark:border-purple-900/30">
            <label className="text-xs font-bold text-purple-700 dark:text-purple-300 uppercase tracking-widest block mb-2">
              + Añadir servicio adicional a este paquete:
            </label>
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'tour', label: '+ Tour / Excursión' },
                { id: 'ticket', label: '+ Tiquete Aéreo' },
                { id: 'hotel', label: '+ Hotel Adicional' },
                { id: 'insurance', label: '+ Asistencia Médica' },
                { id: 'car', label: '+ Renta Vehículo' },
                { id: 'finca', label: '+ Renta Finca' },
              ].map(btn => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => onAddLinkedService(btn.id as SaleProductId, planIndex)}
                  className="px-3 py-1.5 text-xs font-semibold bg-white dark:bg-slate-800 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-700 rounded-lg hover:bg-purple-50 dark:hover:bg-purple-900/30 transition-all shadow-sm flex items-center gap-1"
                >
                  <Plus size={12} />
                  {btn.label.replace('+ ', '')}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {cotizando && (
        <ImagesField
          images={plan.images}
          quoteId={quoteId}
          lineId={lineId}
          onChange={(images) => onChange({ images })}
          onError={triggerError}
        />
      )}
    </div>
  );
}