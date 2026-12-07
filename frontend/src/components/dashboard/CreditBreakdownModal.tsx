import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { SKELETON } from '../ui/Skeleton';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { SegmentedBar, type Segmento } from '../ui/SegmentedBar';
import { usePermissions } from '../../context/PermissionsContext';
import * as api from '../../api';
import { formatCurrency } from '../../utils/formatters';

interface SupplierDebt {
  id: number | null;
  name: string | null;
  pending: number;
  /** Spec 070: lo ya cobrado al cliente para este proveedor en estas ventas (no lo que se le pagó). */
  collected: number;
  salesCount: number;
}

interface ClientDebt {
  id: number;
  name: string;
  pending: number;
  overdue: number;
  activeCredits: number;
}

/**
 * `GET /stats/credit-breakdown`. Todo sale de las mismas ventas —mismo rango, mismo alcance—, así que las tres
 * partes, los proveedores y los clientes cuadran con el pendiente.
 */
interface Breakdown {
  pending: number;
  composition: { supplier: number; agency: number; unclassified: number };
  salesCount: number;
  salesWithoutBreakdown: number;
  suppliersCount: number;
  suppliers: SupplierDebt[];
  clientsCount: number;
  clients: ClientDebt[];
}

interface CreditBreakdownModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Mismo rango que el dashboard, para que las cifras coincidan. */
  dateFrom?: string;
  dateTo?: string;
}

/**
 * Las tres partes del pendiente.
 *
 * No son una escala como los tramos de antigüedad: son tres cosas distintas
 * según de quién sea el dinero. El coste de proveedor es un neutro —no es un
 * problema, es dinero de paso—, el margen lleva el acento porque es la única
 * parte que se queda la oficina, y lo no desglosado va en ámbar, que en esta
 * interfaz ya significa "esto hay que atenderlo".
 */
const PARTS = [
  {
    key: 'supplier' as const,
    title: 'Para los proveedores',
    help: 'Coste de servicios ya comprados que habrá que pagarles, según el reparto de cada abono.',
    dot: 'bg-slate-400 dark:bg-slate-500',
    text: 'text-slate-700 dark:text-slate-200',
  },
  {
    key: 'agency' as const,
    title: 'Para la agencia',
    help: 'La TA, que se queda la oficina, y su IVA, que se traslada al Estado.',
    dot: 'bg-highlight',
    text: 'text-highlight-ink dark:text-highlight',
  },
  {
    key: 'unclassified' as const,
    title: 'Sin desglosar',
    help: 'Ventas antiguas cuyo precio se guardó sin separar coste y margen.',
    dot: 'bg-amber-400 dark:bg-amber-500/80',
    text: 'text-amber-700 dark:text-amber-300',
  },
];

type TabId = 'clients' | 'suppliers' | 'split';

const ROW = 'flex items-baseline justify-between gap-4 py-2.5';
const AMOUNT = 'shrink-0 tabular-nums font-semibold text-primary dark:text-white';
const HELP = 'text-xs text-accent dark:text-slate-400';
// El tope del servidor (`topeDe(limit, 20)`), para proveedores y clientes.
const LIST_LIMIT = 20;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * El detalle de «Por cobrar». Arriba, fijo, el total y a quién pertenece; debajo, tres pestañas que separan los
 * dos sentidos de la deuda: quién nos debe (clientes), a quién va ese dinero (proveedores) y cuánto es de cada
 * parte (reparto).
 */
export function CreditBreakdownModal({
  isOpen,
  onClose,
  dateFrom,
  dateTo,
}: CreditBreakdownModalProps) {
  const [breakdown, setBreakdown] = useState<Breakdown | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<TabId>('clients');
  const requestId = useRef(0);
  // La cartera es de Ventas: sin permiso de verlas, los clientes se listan sin enlace.
  const canOpenPortfolio = usePermissions().canView('sales');

  // Se pide al abrir, no con el dashboard: es el detalle de una cifra y la
  // mayoría de las visitas al panel no lo abren.
  useEffect(() => {
    if (!isOpen) return;
    const mine = ++requestId.current;
    setLoading(true);
    setTab('clients');
    api.getCreditBreakdown({ dateFrom, dateTo, limit: LIST_LIMIT })
      .then((data: Breakdown) => { if (mine === requestId.current) setBreakdown(data); })
      .catch(() => { if (mine === requestId.current) setBreakdown(null); })
      .finally(() => { if (mine === requestId.current) setLoading(false); });
  }, [isOpen, dateFrom, dateTo]);

  const comp = breakdown?.composition;
  const partsWithMoney = comp ? PARTS.filter(p => comp[p.key] > 0) : [];
  const segments: Segmento[] = partsWithMoney.map(p => ({
    clave: p.key,
    valor: comp![p.key],
    color: p.dot,
    etiqueta: `${p.title}: ${formatCurrency(comp![p.key])}`,
  }));

  const tabs: { id: TabId; label: string }[] = [
    { id: 'clients', label: `Clientes (${breakdown?.clientsCount ?? 0})` },
    { id: 'suppliers', label: `Proveedores (${breakdown?.suppliersCount ?? 0})` },
    { id: 'split', label: 'Reparto' },
  ];

  // Teclado de un `tablist` (como `ui/PageHeader`): flechas, Inicio y Fin mueven el foco y eligen.
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number;
    switch (event.key) {
      case 'ArrowRight': next = (index + 1) % tabs.length; break;
      case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break;
      case 'Home': next = 0; break;
      case 'End': next = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    setTab(tabs[next].id);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };

  const hasDebt = !!breakdown && breakdown.pending > 0;

  const clientRow = (cl: ClientDebt): ReactNode => {
    const body = (
      <>
        <div className="min-w-0">
          <span className={`block truncate text-sm text-primary dark:text-white ${canOpenPortfolio ? 'group-hover:underline underline-offset-2' : ''}`}>{cl.name}</span>
          <span className="block text-xs text-accent dark:text-slate-400">
            {plural(cl.activeCredits, 'crédito', 'créditos')}
            {cl.overdue > 0 && (
              <span className="text-rose-600 dark:text-rose-400"> · {formatCurrency(cl.overdue)} en mora</span>
            )}
          </span>
        </div>
        <span className="flex shrink-0 items-baseline gap-1.5">
          <span className={AMOUNT}>{formatCurrency(cl.pending)}</span>
          {canOpenPortfolio && (
            <ArrowRight size={14} className="self-center text-accent transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden />
          )}
        </span>
      </>
    );
    if (!canOpenPortfolio) return <div className={ROW}>{body}</div>;
    // A su crédito: la cartera con ese cliente solo y su fila abierta (spec 058). Allí se ven todos sus
    // créditos, no solo los del rango del dashboard.
    return (
      <Link
        to={`/sales?tab=credit&client=${cl.id}`}
        onClick={onClose}
        className={`group -mx-2 rounded-md px-2 ${ROW} hover:bg-gray-light dark:hover:bg-slate-800/60 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight/50`}
      >
        {body}
        {/* El lector lee la fila tal como se ve (nombre, créditos, mora, saldo) y luego a dónde lleva. */}
        <span className="sr-only">Ver su crédito en la cartera</span>
      </Link>
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Por cobrar"
      size="lg"
      contentClassName="!p-0"
      footer={hasDebt && canOpenPortfolio ? (
        // Un cierre que lleva a algún sitio, visible desde cualquier pestaña.
        <Link
          to="/sales?tab=credit"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline dark:text-accent"
        >
          Ir a la cartera para cobrar
          <ArrowRight size={15} aria-hidden />
        </Link>
      ) : undefined}
    >
      {loading && !breakdown ? (
        <div className="space-y-3 px-4 sm:px-6 py-5">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className={`${SKELETON} h-10`} />
          ))}
        </div>
      ) : !breakdown ? (
        <p className="px-4 sm:px-6 py-10 text-center text-sm text-accent dark:text-slate-400">
          No se pudo cargar el desglose. Vuelve a abrirlo en un momento.
        </p>
      ) : !hasDebt ? (
        <div className="px-4 sm:px-6 py-10 text-center">
          <p className="font-semibold text-primary dark:text-white">No hay nada por cobrar</p>
          <p className="mt-1 text-sm text-accent dark:text-slate-400">
            Toda la cartera está liquidada en este periodo.
          </p>
        </div>
      ) : (
        <>
          {/* ── El total y a quién pertenece: fijo, sea cual sea la pestaña ── */}
          <header className="px-4 sm:px-6 pt-5">
            <p className="font-heading text-[2.125rem] leading-none font-bold tabular-nums text-primary dark:text-white">
              {formatCurrency(breakdown.pending)}
            </p>
            <p className="mt-3 text-sm leading-relaxed text-accent dark:text-slate-400">
              Lo deben{' '}
              <strong className="font-semibold text-primary dark:text-white">{plural(breakdown.clientsCount, 'cliente', 'clientes')}</strong>
              {' '}en {plural(breakdown.salesCount, 'venta a crédito', 'ventas a crédito')}. De eso:{' '}
              {partsWithMoney.map((p, i) => (
                <span key={p.key}>
                  {i > 0 && (i === partsWithMoney.length - 1 ? ' y ' : ', ')}
                  <span className={`mr-1 inline-block h-2 w-2 rounded-full align-middle ${p.dot}`} aria-hidden />
                  <strong className={`font-semibold tabular-nums ${p.text}`}>{formatCurrency(comp![p.key])}</strong>
                  {' '}{p.title.toLowerCase()}
                </span>
              ))}.
            </p>

            <div role="tablist" aria-label="Detalle de lo por cobrar" className="mt-5 flex flex-wrap gap-x-6 border-b border-gray-border dark:border-slate-800">
              {tabs.map((t, i) => {
                const selected = tab === t.id;
                return (
                  <button
                    key={t.id}
                    id={`credit-breakdown-tab-${t.id}`}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-controls="credit-breakdown-panel"
                    tabIndex={selected ? 0 : -1}
                    onClick={() => setTab(t.id)}
                    onKeyDown={(e) => onTabKeyDown(e, i)}
                    className={`-mb-px flex min-h-11 items-center border-b-[3px] py-2.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-highlight motion-reduce:transition-none ${
                      selected
                        ? 'border-highlight text-highlight-ink'
                        : 'border-transparent text-slate-600 hover:text-primary dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </header>

          {/* Alto mínimo: la ventana no salta al cambiar de pestaña. */}
          <div
            id="credit-breakdown-panel"
            role="tabpanel"
            aria-labelledby={`credit-breakdown-tab-${tab}`}
            tabIndex={0}
            className="min-h-[18rem] px-4 sm:px-6 py-4 focus-visible:outline-none"
          >
            {tab === 'clients' && (
              breakdown.clients.length === 0 ? (
                <p className="text-sm text-accent dark:text-slate-400">Ningún cliente tiene saldo en este periodo.</p>
              ) : (
                <>
                  <p className={HELP}>
                    Quién nos debe, de mayor a menor.
                    {canOpenPortfolio && ' Pulsa un cliente para ver su crédito en la cartera.'}
                  </p>
                  <ul className="mt-1 divide-y divide-gray-border dark:divide-slate-800">
                    {breakdown.clients.map(cl => <li key={cl.id}>{clientRow(cl)}</li>)}
                  </ul>
                  {breakdown.clientsCount > breakdown.clients.length && (
                    <p className={`mt-2 ${HELP}`}>
                      Los {breakdown.clients.length} que más deben de {breakdown.clientsCount} clientes.
                    </p>
                  )}
                </>
              )
            )}

            {tab === 'suppliers' && (
              breakdown.suppliers.length === 0 ? (
                <p className="text-sm text-accent dark:text-slate-400">Ninguna de estas ventas tiene servicios con proveedor.</p>
              ) : (
                <>
                  <p className={HELP}>
                    De lo que deben los clientes, cuánto es de cada proveedor. «Cobrado» es lo ya cobrado para él en esas
                    ventas, no lo que se le ha pagado.
                  </p>
                  <ul className="mt-1 divide-y divide-gray-border dark:divide-slate-800">
                    {breakdown.suppliers.map(s => (
                      <li key={s.id ?? 'sin-proveedor'} className={ROW}>
                        <div className="min-w-0">
                          <span className="block truncate text-sm text-primary dark:text-white">
                            {s.name || 'Sin proveedor asignado'}
                          </span>
                          {!s.id && (
                            <span className="block text-xs text-amber-700 dark:text-amber-300">
                              Estas líneas de venta no dicen a quién se le compró el servicio.
                            </span>
                          )}
                          <span className="block text-xs tabular-nums text-accent dark:text-slate-400">
                            Cobrado {formatCurrency(s.collected)} · {plural(s.salesCount, 'venta', 'ventas')}
                          </span>
                        </div>
                        <span className={AMOUNT}>
                          {formatCurrency(s.pending)}
                          <span className="block text-right text-xs font-normal text-accent dark:text-slate-400">falta</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  {breakdown.suppliers.length < breakdown.suppliersCount && (
                    <p className={`mt-2 ${HELP}`}>
                      Los {breakdown.suppliers.length} mayores de {breakdown.suppliersCount} proveedores.
                    </p>
                  )}
                </>
              )
            )}

            {tab === 'split' && (
              <>
                <SegmentedBar segmentos={segments} grosor="gruesa" titulo="Reparto de lo pendiente" className="mt-1" />
                <dl className="mt-3 divide-y divide-gray-border dark:divide-slate-800">
                  {partsWithMoney.map(p => (
                    <div key={p.key} className={ROW}>
                      <div className="min-w-0">
                        <dt className="flex items-center gap-2 text-sm font-semibold text-primary dark:text-white">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${p.dot}`} aria-hidden />
                          {p.title}
                        </dt>
                        <p className={`mt-0.5 pl-4 ${HELP}`}>
                          {p.help}
                          {p.key === 'unclassified' && breakdown.salesWithoutBreakdown > 0 && (
                            <> Son {plural(breakdown.salesWithoutBreakdown, 'venta', 'ventas')}.</>
                          )}
                        </p>
                      </div>
                      <dd className={`shrink-0 tabular-nums font-semibold ${p.text}`}>{formatCurrency(comp![p.key])}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
          </div>
        </>
      )}
    </Modal>
  );
}
