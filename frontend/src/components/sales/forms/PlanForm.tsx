import { useState, useEffect, useId, useRef } from "react";
import { Package, Plane, Users, Briefcase, Trash2, PlusCircle, Link2, Plus, Car, Bus, Building2, FileText } from "lucide-react";
import * as api from "../../../api";
import { FormField, Input, Combobox, Select, CurrencyInput} from "../../ui/Form";
import { Button } from "../../ui/Button";
import { ImagesField, VoucherField } from "./VoucherField";
import { PlanData, GuestInfo, SaleProductId } from "../../../types";
import { DateTimePicker } from "./TicketForm";
import type { AppData, TravelPackage, CorrectionLock, PackageOrigin } from "../../../types";
import type { ClienteDelFormulario } from "../wizardData";
import { calcularIva } from "../../../utils/iva";
import { paymentSourceOptions } from "../../../utils/paymentSources";
import { SectionHeading } from "../../ui/SectionHeading";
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

/**
 * La elección de paquete pendiente, marcada en el propio servicio. Es un símbolo: pasa de una versión del servicio a
 * la siguiente con cada `{ ...servicio, ...cambios }`, pero `JSON.stringify` lo omite, así que no llega al servidor
 * ni al borrador. Sirve para aplicar el detalle que llega tarde solo al servicio que lo pidió, y no al que ocupe
 * su posición después de eliminarlo.
 */
const PENDING_PACKAGE = Symbol('pendingPackage');
type WithPendingPackage = { [PENDING_PACKAGE]?: symbol };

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

  // El listado viene paginado (100 como máximo por página): se recorren todas las páginas, porque la búsqueda del
  // selector es local y con solo la primera los demás paquetes no se podían elegir.
  useEffect(() => {
    let vivo = true;
    (async () => {
      const all: TravelPackage[] = [];
      try {
        for (let page = 1; vivo; page++) {
          const res = await api.getConfigSection('packages', { page, perPage: 100 });
          const rows: TravelPackage[] = Array.isArray(res) ? res : (res?.data || []);
          all.push(...rows);
          if (!res?.meta?.hasNext || rows.length === 0) break;
        }
      } catch {
        // Se queda con las páginas que llegaron.
      }
      if (vivo) setPackages(all);
    })();
    return () => { vivo = false; };
  }, []);

  // Se elige por id, no por nombre: la base admite dos paquetes con el mismo nombre. El prefijo evita que un número
  // escrito en el buscador coincida con un id.
  const packageOptionValue = (id: number | string) => `pkg:${id}`;

  // El detalle de un paquete llega tarde y se aplica sobre el servicio y el `onChange` de ese momento, no los del clic.
  const latestSelection = useRef(0);
  const latestPlan = useRef(plan);
  latestPlan.current = plan;
  const latestOnChange = useRef(onChange);
  latestOnChange.current = onChange;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // Spec 060: el paquete de catálogo del que salió esta línea, si salió de uno. Se pide al vuelo, no viaja precargado
  // en el formulario, para no quedar con una URL firmada (5 min) vieja si el formulario está abierto un rato. En Ventas
  // sirve para ver el documento; en Cotizaciones, si es «Por proveedor», la línea no pide nada más.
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

  const handleSelectPackage = async (value: string) => {
    const resumen = packages.find((p) => packageOptionValue(p.id) === value);
    if (!resumen) return;
    const selection = ++latestSelection.current;
    const token = Symbol();
    const planAtSelection = plan;
    onChange({ [PENDING_PACKAGE]: token } as Partial<PlanData>);
    setLoadingPackage(true);
    let pkg = resumen;
    let failed = false;
    try {
      pkg = await api.getConfigItem('packages', resumen.id);
    } catch {
      failed = true;
    }
    // Desmontado (se cerró el formulario o se eliminó el servicio): nada que aplicar.
    // Una elección posterior en este formulario también la descarta.
    if (!mounted.current || selection !== latestSelection.current) return;
    setLoadingPackage(false);
    // Solo el mismo servicio y su última elección: el que se ve ahora es el del clic (aún sin volver a pintar) o lleva
    // la marca de esta elección. Otro servicio en la misma posición, o una elección posterior, no la llevan.
    const current = latestPlan.current as PlanData & WithPendingPackage;
    if (current !== planAtSelection && current[PENDING_PACKAGE] !== token) return;
    if (failed) triggerError?.('No se pudo cargar el detalle del paquete');
    const apply = (updates: Partial<PlanData>) =>
      latestOnChange.current({ ...updates, [PENDING_PACKAGE]: undefined } as Partial<PlanData>);
    // Spec 060: un paquete por proveedor no trae hotel, vuelo ni incluidos (van en su documento); trae el costo, la
    // ganancia y el IVA del catálogo. En una venta el tipo de la línea es el del paquete; el servidor lo vuelve a
    // decidir al guardar, así que aquí solo se refleja. Al cotizar, la línea queda con los datos del catálogo y el
    // formulario se cambia por una ficha de solo lectura.
    if (pkg.origin === 'supplier') {
      const fromRates = {
        supplierCost: pkg.rates?.supplierCost || 0,
        ta: pkg.rates?.ta || 0,
        incluyeIva: pkg.rates?.incluyeIva !== false,
      };
      // Al cotizar se vacía también lo de un paquete anterior de la línea: si no, su hotel y su vuelo quedaban en el
      // detalle y salían en el PDF y en la venta.
      apply(cotizando ? {
        ...SUPPLIER_CLEARED_FIELDS,
        packageType: 'supplier',
        packageId: pkg.id,
        packageName: pkg.name,
        planName: pkg.name,
        // El del paquete, también vacío: si no, quedaba el proveedor de un paquete propio elegido antes.
        supplier: pkg.accommodation?.supplier || "",
        ...fromRates,
        adultsCount: 2,
        childrenCount: 0,
      } : {
        ...SUPPLIER_CLEARED_FIELDS,
        packageId: pkg.id,
        packageName: pkg.name,
        planName: pkg.name,
        packageType: 'supplier',
        supplier: pkg.accommodation?.supplier || "",
        ...fromRates,
        adultsCount: 2,
        childrenCount: 0,
      });
      return;
    }
    apply({
      packageId: pkg.id,
      packageName: pkg.name,
      planName: pkg.name,
      packageType: 'own',
      hotelName: pkg.accommodation?.hotel || "",
      supplier: pkg.accommodation?.supplier || "",
      airline: pkg.flight?.airline || "",
      flightNumber: (pkg.flight?.legs?.[0]?.flightNumber || "").replace(/[^a-zA-Z0-9- ]/g, "").toUpperCase().slice(0, 8),
      transportType: pkg.flight?.transportType || 'Aereo',
      observations: `Incluye: ${pkg.includedServices || 'N/A'}\nNo Incluye: ${pkg.notIncluded || 'N/A'}`,
      adultsCount: 2,
      childrenCount: 0,
    });
  };

  // Con un paquete del catálogo el tipo es el suyo: para cambiarlo hay que soltar el paquete.
  const fromCatalog = Boolean(plan.packageId);
  const fromSupplier = !cotizando && plan.packageType === 'supplier';
  const releasePackage = () => {
    // Soltar el paquete también descarta un detalle que aún no ha llegado.
    latestSelection.current++;
    setLoadingPackage(false);
    onChange({ packageId: '', packageName: '', [PENDING_PACKAGE]: undefined } as Partial<PlanData>);
  };

  // Al cotizar, un paquete «Por proveedor» no pide nada más: lo que hace falta ya está en el catálogo (nombre, destino,
  // costo, ganancia e IVA), nada que transcribir del documento (spec 065). Los importes son los de la línea, que se
  // copiaron al elegir el paquete y son los que suman el total y salen en el PDF; el catálogo puede cambiar después.
  if (cotizando && esPorProveedor) {
    const filas: Array<[string, string]> = [
      ['Paquete', catalogPackage?.name || ''],
      ['Destino', catalogPackage?.destination || ''],
      ['Costo proveedor', formatCurrency(Number(plan.supplierCost) || 0)],
      ['Ganancia', formatCurrency(Number(plan.ta) || 0)],
      ['IVA', plan.incluyeIva !== false ? 'Incluido' : 'No incluido'],
    ];
    return (
      <div className="space-y-6">
        <div className="bg-white p-4 rounded-xl border border-gray-border space-y-3">
          <SectionHeading as="h4">Paquete por proveedor</SectionHeading>
          <dl className="divide-y divide-gray-border">
            {filas.map(([dt, dd]) => (
              <div key={dt} className="flex items-baseline justify-between gap-4 py-2">
                <dt className="text-sm text-gray-500 dark:text-slate-400">{dt}</dt>
                <dd className="text-sm font-semibold text-gray-700 dark:text-slate-100 text-right">{dd}</dd>
              </div>
            ))}
          </dl>
          {catalogPackage?.document ? (
            <button
              type="button"
              disabled={cargandoDocumento}
              onClick={verDocumentoDelPaquete}
              className="flex items-center gap-1.5 text-sm text-highlight hover:underline disabled:opacity-50"
            >
              <FileText size={14} aria-hidden="true" /> {cargandoDocumento ? 'Abriendo...' : catalogPackage.document.name}
            </button>
          ) : (
            <p className="text-sm text-gray-500 dark:text-slate-400">Sin documento todavía.</p>
          )}
        </div>

        {packages.length > 0 && (
          <FormField label="¿No es este paquete?">
            <Combobox
              value={packageOptionValue(plan.packageId!)}
              onChange={(val) => handleSelectPackage(val)}
              options={packages.map((p) => ({ value: packageOptionValue(p.id), label: `${p.name} - ${p.destination}` }))}
              placeholder="Buscar otro paquete..."
            />
          </FormField>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Selector de Catálogo */}
      {packages.length > 0 && (
        <div className="bg-white p-4 rounded-xl border border-gray-border">
          <SectionHeading as="h4">Importar desde catálogo de paquetes</SectionHeading>
          <Combobox
            value={packages.some((p) => String(p.id) === String(plan.packageId)) ? packageOptionValue(plan.packageId!) : plan.planName}
            onChange={(val) => handleSelectPackage(val)}
            options={packages.map((p) => ({
              value: packageOptionValue(p.id),
              label: p.origin === 'supplier'
                ? `${p.name} - ${p.destination} (por proveedor)`
                : `${p.name} - ${p.destination}${p.nights ? ` (${p.nights} noches)` : ''}`,
            }))}
            placeholder="Busca un paquete registrado..."
          />
          <p className="text-xs text-gray-500 mt-2 italic">
            {loadingPackage
              ? 'Cargando datos del paquete...'
              : '* Al seleccionar un paquete se autocompletarán los datos base (Hotel, Aerolínea, Vuelo).'}
          </p>
        </div>
      )}

      {/* Una cotización no conoce el origen del paquete (spec 060, decisión 17). */}
      {!cotizando && (
        <PlanTypePicker
          value={fromSupplier ? 'supplier' : 'own'}
          locked={fromCatalog}
          // Al pasar a «Por proveedor» se vacía lo que el formulario deja de mostrar: si no, sus fechas de vuelo
          // se guardaban y generaban vuelos y check-ins invisibles (el servidor también lo descarta).
          onChange={(packageType) => onChange(packageType === 'supplier' ? { packageType, ...SUPPLIER_CLEARED_FIELDS } : { packageType })}
          onRelease={releasePackage}
        />
      )}

      {esPorProveedor && catalogPackage?.document && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={cargandoDocumento}
          onClick={verDocumentoDelPaquete}
          className="flex items-center gap-2"
        >
          <FileText size={14} aria-hidden="true" /> {cargandoDocumento ? 'Abriendo...' : `Ver documento del paquete (${catalogPackage.document.name})`}
        </Button>
      )}

      <div className="bg-white p-4 rounded-xl border border-gray-border">
        <SectionHeading as="h4">Información general</SectionHeading>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FormField label="Nombre del plan" className="md:col-span-3">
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

      {/* Spec 060: un paquete por proveedor no lleva hotel ni transporte; van en el voucher del proveedor. */}
      {!fromSupplier && (<>
      {/* ── Hotel: separado del vuelo/transporte, no se mezclan ─── */}
      <div className="bg-white p-4 rounded-xl border border-gray-border">
        <SectionHeading as="h4">Hotel del plan</SectionHeading>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField label="Nombre del hotel">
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
                placeholder="Código de hotel / voucher (máx 20)"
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
      <div className="bg-white p-4 rounded-xl border border-gray-border">
          <SectionHeading
            as="h4"
            actions={
              <div className="flex items-center gap-1 p-1 rounded-lg border border-gray-border" role="group" aria-label="Tipo de transporte">
              <button
                type="button"
                onClick={() => onChange({ transportType: 'Aereo' })}
                aria-pressed={plan.transportType !== 'Terrestre'}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                  plan.transportType !== 'Terrestre'
                    ? 'bg-highlight-soft text-highlight-ink'
                    : 'text-slate-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                <Plane size={14} aria-hidden="true" className="inline mr-1" /> Aéreo
              </button>
              <button
                type="button"
                onClick={() => onChange({ transportType: 'Terrestre' })}
                aria-pressed={plan.transportType === 'Terrestre'}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                  plan.transportType === 'Terrestre'
                    ? 'bg-highlight-soft text-highlight-ink'
                    : 'text-slate-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                <Bus size={14} aria-hidden="true" className="inline mr-1" /> Terrestre
              </button>
              </div>
            }
          >
            {plan.transportType === 'Terrestre' ? 'Transporte terrestre del plan' : 'Vuelo del plan'}
          </SectionHeading>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <FormField label={plan.transportType === 'Terrestre' ? 'Empresa de transporte terrestre' : 'Aerolínea'}>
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
                    { value: "Transporte Especial Privado", label: "Transporte especial privado" },
                    { value: "Bus de Turismo", label: "Bus de turismo" },
                    { value: "Chiva Turística", label: "Chiva turística" },
                    { value: "Van Privada", label: "Van privada" },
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
      </>)}

      <div className="bg-white p-4 rounded-xl border border-gray-border">
        <SectionHeading as="h4">Finanzas</SectionHeading>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {!cotizando && (
          <FormField label="Nombre del proveedor">
            <Combobox
              value={plan.supplier}
              onChange={(val) => onChange({ supplier: val })}
              options={(data?.config?.suppliers || []).map((s) => ({ value: s.name, label: s.name }))}
              placeholder="Seleccionar proveedor..."
            />
          </FormField>
          )}
          <FormField label="Costo proveedor">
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

      <div className="bg-white p-4 rounded-xl border border-gray-border">
        {!cotizando && (
        <div className="flex items-center justify-between mb-4">
          <SectionHeading as="h4" className="!mb-0">Integrantes del plan</SectionHeading>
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
              className="w-full text-sm p-3 border border-gray-border rounded-lg outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary resize-none"
              rows={3}
              value={plan.observations || ""}
              onChange={(e) => onChange({ observations: e.target.value })}
              placeholder="Notas, inclusiones, excepciones..."
            />
          </FormField>
        </div>
      </div>

      {/* Sección de Servicios Adicionales Vinculados a este Paquete */}
      <div className="bg-white p-4 rounded-xl border border-gray-border space-y-4">
        <SectionHeading as="h4" className="!mb-0" description="Si este paquete requiere servicios extra no incluidos (tours, tiquetes, asistencia médica, etc.), añádelos aquí.">
          Servicios adicionales vinculados a este paquete
        </SectionHeading>

        {/* Lista de servicios ya vinculados a este paquete */}
        {linkedServices.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {linkedServices.map((item, idx) => (
              <div key={idx} className="flex items-center justify-between p-3 rounded-lg border border-gray-border">
                <span className="flex items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-slate-200">
                  <Link2 size={14} aria-hidden="true" className="shrink-0 text-slate-500" />
                  {item.label} #{item.idx + 1}
                </span>
                {onEditLinkedService && (
                  <button
                    type="button"
                    onClick={() => onEditLinkedService(item.productId, item.idx)}
                    className="text-xs font-semibold text-highlight-ink underline-offset-2 hover:underline"
                  >
                    Editar
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="p-3 rounded-lg border border-dashed border-gray-border text-center">
            <p className="text-xs text-slate-500">No hay otros servicios vinculados aún a este paquete.</p>
          </div>
        )}

        {/* Botones de acción rápida para añadir servicios directamente al paquete */}
        {onAddLinkedService && (
          <div className="pt-3 border-t border-gray-border">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">Añadir un servicio a este paquete:</p>
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'tour', label: 'Tour / excursión' },
                { id: 'ticket', label: 'Tiquete aéreo' },
                { id: 'hotel', label: 'Hotel adicional' },
                { id: 'insurance', label: 'Asistencia médica' },
                { id: 'car', label: 'Renta de vehículo' },
                { id: 'finca', label: 'Renta de finca' },
              ].map(btn => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => onAddLinkedService(btn.id as SaleProductId, planIndex)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-gray-border rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1"
                >
                  <Plus size={12} aria-hidden="true" />
                  {btn.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Spec 063: el voucher con la tarifa del proveedor. Al corregir no se ofrece: la corrección no sube archivos
          (los vouchers de una venta guardada se gestionan desde su detalle). */}
      {!cotizando && !lock && (
        <VoucherField
          multiple
          vouchers={plan.vouchers}
          sendVoucher={plan.sendVoucher}
          onChange={onChange}
          onError={triggerError}
        />
      )}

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
/** Lo que un paquete por proveedor no lleva: hotel, transporte y sus fechas (spec 060). */
const SUPPLIER_CLEARED_FIELDS: Partial<PlanData> = {
  hotelName: "", reservationNumber: "", startDate: "", startTime: "", endDate: "", endTime: "",
  airline: "", flightNumber: "", ticketNumber: "", confirmationNumber: "",
  flightDepartureDate: "", flightDepartureTime: "", flightDepartureArrivalDate: "", flightDepartureArrivalTime: "",
  flightReturnDate: "", flightReturnTime: "", flightReturnArrivalDate: "", flightReturnArrivalTime: "",
};

/**
 * Propio o Por proveedor (spec 060). Con un paquete del catálogo el tipo es el del paquete y no se cambia aquí:
 * se suelta el paquete para elegirlo a mano.
 */
function PlanTypePicker({ value, locked, onChange, onRelease }: {
  value: PackageOrigin; locked: boolean; onChange: (v: PackageOrigin) => void; onRelease: () => void;
}) {
  const options: { value: PackageOrigin; label: string }[] = [
    { value: 'own', label: 'Propio' },
    { value: 'supplier', label: 'Por proveedor' },
  ];
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-[var(--color-text-main)]">Tipo de paquete</legend>
      <div className="flex flex-wrap items-center gap-3">
        <div role="radiogroup" aria-label="Tipo de paquete" className="inline-flex gap-1 rounded-lg border border-gray-border p-1">
          {options.map((o) => {
            const selected = value === o.value;
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={locked && !selected}
                onClick={() => onChange(o.value)}
                className={`rounded-md px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${selected
                  ? 'bg-highlight-soft text-highlight-ink'
                  : 'text-slate-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-700'}`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
        {locked && (
          <button type="button" onClick={onRelease} className="text-xs font-semibold text-highlight-ink underline underline-offset-2 hover:opacity-80">
            Quitar el paquete del catálogo
          </button>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
        {value === 'supplier'
          ? 'Hotel y transporte vienen en el voucher del proveedor: aquí van los viajeros, el costo, la ganancia y el voucher.'
          : 'Se registran el hotel y el transporte del plan.'}
        {locked ? ' El tipo es el del paquete elegido.' : ''}
      </p>
    </fieldset>
  );
}
