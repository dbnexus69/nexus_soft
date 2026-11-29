import type { ReactNode } from 'react';
import { Building2, Bus, Check, ExternalLink, FileText, HeartPulse, Minus, PlaneTakeoff } from 'lucide-react';
import { formatCurrency, formatHotelType, formatMealPlan } from '../../utils/formatters';
import { calcularIva, TASA_IVA } from '../../utils/iva';
import { SKELETON } from '../ui/Skeleton';

/**
 * El cuerpo del modal «Ver detalle» de un paquete del catálogo (Configuración › Paquetes). Recibe el
 * item completo de `GET /config/packages/:id`, no la fila de la lista (ver `Config.tsx`).
 *
 * Orden: primero el precio (lo que decide si se ofrece), después lo que incluye —vuelo y alojamiento
 * en un paquete propio, el documento en uno «Por proveedor» (spec 060)— y al final incluye/no incluye.
 */

interface PackageDetailProps {
  pkg: any;
  loading: boolean;
  /** URL firmada del documento cuando es una imagen: se pinta grande, el documento trae todo el paquete. */
  documentImageUrl: string | null;
  openingDocument: boolean;
  onOpenDocument: (documentId: number) => void;
}

/** «Propio · Cartagena · 4 noches»: lo que identifica al paquete, bajo su nombre en el encabezado. */
export function packageSubtitle(pkg: any): string {
  if (!pkg) return '';
  const isSupplier = pkg.origin === 'supplier';
  return [
    isSupplier ? 'Por proveedor' : 'Propio',
    pkg.destination,
    !isSupplier && pkg.nights ? `${pkg.nights} ${pkg.nights === 1 ? 'noche' : 'noches'}` : null,
    isSupplier ? pkg.document?.supplierName : null,
  ].filter(Boolean).join(' · ');
}

const sectionTitle = 'text-sm font-semibold text-slate-700 dark:text-slate-200';
const card = 'rounded-xl border border-gray-border bg-white p-4';
const muted = 'text-sm text-slate-500 dark:text-slate-400';

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className={muted}>{label}</dt>
      <dd className="text-sm text-right text-slate-800 dark:text-slate-100">{value}</dd>
    </div>
  );
}

function PriceSummary({ rates }: { rates: any }) {
  if (!rates) {
    return <p className={muted}>Este paquete no tiene precio cargado. Agrégalo desde Editar.</p>;
  }
  const supplierCost = Number(rates.supplierCost) || 0;
  const ta = Number(rates.ta) || 0;
  const withIva = rates.incluyeIva !== false;
  const iva = calcularIva(ta, withIva);
  // Lo mismo que cobra una línea de venta con este paquete: costo + TA + IVA sobre la TA (spec 005).
  const clientPrice = supplierCost + ta + iva;
  const cells = [
    { label: 'Costo proveedor', value: formatCurrency(supplierCost) },
    { label: 'Ganancia (TA)', value: formatCurrency(ta) },
    { label: withIva ? `IVA ${TASA_IVA * 100} % de la TA` : 'IVA', value: withIva ? formatCurrency(iva) : 'No aplica' },
  ];
  return (
    <section aria-labelledby="package-price-title">
      <h3 id="package-price-title" className={`${sectionTitle} mb-2`}>Precio del paquete</h3>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {cells.map(cell => (
          <div key={cell.label} className="rounded-lg bg-white border border-gray-border px-3 py-2.5">
            <dt className="text-xs text-slate-500 dark:text-slate-400">{cell.label}</dt>
            <dd className="mt-0.5 text-[15px] font-semibold tabular-nums text-slate-800 dark:text-slate-100">{cell.value}</dd>
          </div>
        ))}
        <div className="rounded-lg bg-highlight-soft border border-highlight/30 px-3 py-2.5">
          <dt className="text-xs text-highlight-ink">Precio al cliente</dt>
          <dd className="mt-0.5 text-[15px] font-semibold tabular-nums text-highlight-ink">{formatCurrency(clientPrice)}</dd>
        </div>
      </dl>
    </section>
  );
}

function Leg({ label, leg }: { label: string; leg: any }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <span className="text-slate-800 dark:text-slate-100">
        <span className="text-slate-500 dark:text-slate-400">{label} </span>
        {leg.origin || '?'} → {leg.destination || '?'}
      </span>
      {leg.flightNumber && <span className="tabular-nums text-slate-500 dark:text-slate-400">{leg.flightNumber}</span>}
    </div>
  );
}

function TransportCard({ flight }: { flight: any }) {
  const isGround = flight?.transportType === 'Terrestre';
  const Icon = isGround ? Bus : PlaneTakeoff;
  const hasRoute = (leg: any) => leg && (leg.origin || leg.destination);
  const legs = (flight?.legs || []).filter(hasRoute);
  const returnLeg = hasRoute(flight?.returnLeg) ? flight.returnLeg : null;
  return (
    <div className={card}>
      <h4 className={`${sectionTitle} flex items-center gap-1.5 mb-1`}>
        <Icon size={15} aria-hidden="true" />
        {isGround ? 'Transporte terrestre' : 'Vuelo'}
        {flight?.airline && <span className="font-normal text-slate-500 dark:text-slate-400">· {flight.airline}</span>}
      </h4>
      {!flight ? (
        <p className={muted}>Este paquete no incluye transporte.</p>
      ) : (
        <>
          {legs.map((leg: any, i: number) => <Leg key={i} label={legs.length > 1 ? `Ida ${i + 1}` : 'Ida'} leg={leg} />)}
          {returnLeg && <Leg label="Regreso" leg={returnLeg} />}
          <dl>
            {!legs.length && !returnLeg && <Row label="Ruta" value={flight.route || '-'} />}
            {!isGround && <Row label="Equipaje" value={flight.baggagePlan || 'Sin plan'} />}
          </dl>
        </>
      )}
    </div>
  );
}

function AccommodationCard({ accommodation }: { accommodation: any }) {
  return (
    <div className={card}>
      <h4 className={`${sectionTitle} flex items-center gap-1.5 mb-1`}>
        <Building2 size={15} aria-hidden="true" /> Alojamiento
      </h4>
      {!accommodation ? (
        <p className={muted}>Este paquete no incluye alojamiento.</p>
      ) : (
        <dl>
          <Row label="Hotel" value={accommodation.hotel || '-'} />
          <Row label="Tipo" value={formatHotelType(accommodation.hotelType)} />
          <Row label="Régimen" value={formatMealPlan(accommodation.mealPlan)} />
          {accommodation.supplier && <Row label="Proveedor" value={accommodation.supplier} />}
        </dl>
      )}
    </div>
  );
}

/** Una línea por servicio: así se escriben en el formulario del catálogo. */
function ServiceList({ title, text, included }: { title: string; text?: string; included: boolean }) {
  const items = (text || '').split('\n').map(s => s.trim()).filter(Boolean);
  const Mark = included ? Check : Minus;
  return (
    <section>
      <h3 className={`${sectionTitle} mb-1.5`}>{title}</h3>
      {items.length ? (
        <ul className="space-y-1">
          {items.map((item, i) => (
            <li key={i} className="flex gap-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              <Mark size={15} aria-hidden="true" className={`mt-[3px] shrink-0 ${included ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
              {item}
            </li>
          ))}
        </ul>
      ) : (
        <p className={muted}>Sin especificar</p>
      )}
    </section>
  );
}

function documentKind(mimeType?: string): string {
  if (!mimeType) return 'Archivo';
  if (mimeType === 'application/pdf') return 'PDF';
  if (mimeType.startsWith('image/')) return 'Imagen';
  if (mimeType.includes('word')) return 'Word';
  return 'Archivo';
}

function SupplierDocument({ document, imageUrl, opening, onOpen }: {
  document: any; imageUrl: string | null; opening: boolean; onOpen: (id: number) => void;
}) {
  return (
    <section aria-labelledby="package-document-title">
      <h3 id="package-document-title" className={`${sectionTitle} mb-2`}>Documento del proveedor</h3>
      {!document ? (
        <p className={muted}>Este paquete aún no tiene documento. Súbelo desde Editar.</p>
      ) : (
        <div className="space-y-2">
          {imageUrl && (
            <button
              type="button"
              onClick={() => onOpen(document.id)}
              className="block w-full overflow-hidden rounded-xl border border-gray-border hover:opacity-90 transition-opacity focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight"
              title="Ver el documento completo"
            >
              <img src={imageUrl} alt={document.name} className="w-full max-h-[60vh] object-contain bg-gray-50 dark:bg-slate-900" />
            </button>
          )}
          <div className={`${card} flex items-center gap-3`}>
            <span className="flex h-11 w-9 shrink-0 items-center justify-center rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
              <FileText size={18} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{document.name}</p>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {[documentKind(document.mimeType), document.supplierName].filter(Boolean).join(' · ')}
              </p>
            </div>
            <button
              type="button"
              disabled={opening}
              onClick={() => onOpen(document.id)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-border px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight"
            >
              <ExternalLink size={14} aria-hidden="true" /> {opening ? 'Abriendo…' : 'Abrir'}
            </button>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Hotel, vuelo e itinerario están en este documento.</p>
        </div>
      )}
    </section>
  );
}

export function PackageDetail({ pkg, loading, documentImageUrl, openingDocument, onOpenDocument }: PackageDetailProps) {
  // Mientras llega el item completo, `pkg` es la fila de la lista: no trae el IVA del paquete ni lo
  // que incluye, así que pintarla mostraría un precio y un contenido que no son.
  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true">
        <span className="sr-only">Cargando detalle…</span>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {Array.from({ length: 4 }, (_, i) => <div key={i} className={`${SKELETON} h-14 rounded-lg`} />)}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className={`${SKELETON} h-32 rounded-xl`} />
          <div className={`${SKELETON} h-32 rounded-xl`} />
        </div>
      </div>
    );
  }
  const isSupplier = pkg.origin === 'supplier';
  const medical = pkg.medicalAssistance;
  return (
    <div className="space-y-6">
      <PriceSummary rates={pkg.rates} />
      {isSupplier ? (
        <SupplierDocument document={pkg.document} imageUrl={documentImageUrl} opening={openingDocument} onOpen={onOpenDocument} />
      ) : (
        <>
          <section className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <TransportCard flight={pkg.flight} />
              <AccommodationCard accommodation={pkg.accommodation} />
            </div>
            {medical?.amountUsd ? (
              <div className="flex items-baseline justify-between gap-4 px-1 text-sm">
                <span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                  <HeartPulse size={15} aria-hidden="true" /> Asistencia médica
                </span>
                <span className="tabular-nums text-slate-800 dark:text-slate-100">
                  USD {Number(medical.amountUsd).toLocaleString('es-CO')} · {medical.coverageDays || 0} {medical.coverageDays === 1 ? 'día' : 'días'}
                </span>
              </div>
            ) : null}
          </section>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <ServiceList title="Incluye" text={pkg.includedServices} included />
            <ServiceList title="No incluye" text={pkg.notIncluded} included={false} />
          </div>
        </>
      )}
    </div>
  );
}
