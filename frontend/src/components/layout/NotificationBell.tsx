import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, PlaneTakeoff, CircleDollarSign, ArrowRight, Loader2 } from 'lucide-react';
import { useNotifications } from '../../hooks/useNotifications';
import type { CreditNotice, NotificationSummary } from '../../api';
import type { Flight } from '../../types';
import { formatCurrency, formatDate, formatSaleId, formatTime, todayInBogota } from '../../utils/formatters';

/** Días entre hoy de Bogotá y un día `AAAA-MM-DD` (negativo si ya pasó). */
const daysFromToday = (day: string) => Math.round((Date.parse(day) - Date.parse(todayInBogota())) / 86_400_000);

function relativeDay(day: string) {
  const d = daysFromToday(day);
  if (d === 0) return 'Hoy';
  if (d === 1) return 'Mañana';
  if (d === 2) return 'Pasado mañana';
  return formatDate(day);
}

function dueText(credit: CreditNotice) {
  const d = daysFromToday(credit.dueDate);
  if (d < 0) return d === -1 ? 'venció ayer' : `venció hace ${-d} días`;
  if (d === 0) return 'vence hoy';
  if (d === 1) return 'vence mañana';
  return `vence en ${d} días`;
}

/** El texto que dice el lector de pantalla: con contexto, no un número suelto (ui-ux-pro-max). */
const summaryLabel = (data: NotificationSummary | null) =>
  !data ? 'Avisos' : data.total === 0 ? 'Avisos: al día' : `Avisos: ${data.total} ${data.total === 1 ? 'pendiente' : 'pendientes'}`;

const rowClass = 'grid grid-cols-[2rem_1fr] items-start gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-highlight dark:hover:bg-slate-800/60';
const groupTitleClass = 'flex items-center justify-between gap-2 px-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400';
const moreClass = 'inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold text-highlight hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight';

function FlightRow({ flight, onNavigate }: { flight: Flight; onNavigate: () => void }) {
  const extra = flight.additionalPassengers ? ` y ${flight.additionalPassengers} más` : '';
  return (
    <li>
      <Link to="/flights?tab=checkin&status=critico" onClick={onNavigate} className={rowClass}>
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-highlight/10 text-highlight" aria-hidden="true"><PlaneTakeoff size={16} /></span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
            {flight.route.replace(' - ', ' → ')} · {flight.passenger}{extra}
          </span>
          <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
            {relativeDay(flight.date)}{flight.time ? `, ${formatTime(flight.time)}` : ''}
            {flight.reservationNumber ? ` · reserva ${flight.reservationNumber}` : ''}
          </span>
        </span>
      </Link>
    </li>
  );
}

function CreditRow({ credit, onNavigate }: { credit: CreditNotice; onNavigate: () => void }) {
  const tone = credit.overdue
    ? 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-400'
    : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400';
  return (
    <li>
      <Link to={credit.clientId ? `/sales?tab=credit&client=${credit.clientId}&sale=${credit.saleId}` : '/sales?tab=credit'} onClick={onNavigate} className={rowClass}>
        <span className={`grid h-8 w-8 place-items-center rounded-lg ${tone}`} aria-hidden="true"><CircleDollarSign size={16} /></span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
            Venta {formatSaleId(credit.saleNumber)} · {credit.client ?? 'Sin cliente'}
          </span>
          <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
            Saldo {formatCurrency(credit.balance)} · <span className={credit.overdue ? 'font-semibold text-red-700 dark:text-red-400' : ''}>{dueText(credit)}</span>
          </span>
        </span>
      </Link>
    </li>
  );
}

/**
 * La campana de avisos (spec 058, propuesta C): check-ins pendientes dentro de la ventana de la agencia y créditos
 * vencidos o por vencer. Vive en la barra superior (`Header.tsx`). El panel no es modal: se cierra con Escape, con
 * un clic fuera o al seguir un enlace, y devuelve el foco a la campana.
 */
export function NotificationBell() {
  const { data, error, loading, reload } = useNotifications(true);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const close = (returnFocus = true) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  const toggle = () => {
    if (!open) reload(); // al abrir se ve lo de ahora, no lo de hace hasta 5 minutos
    setOpen(o => !o);
  };

  const total = data?.total ?? 0;
  const hasOverdue = (data?.credits?.overdue.count ?? 0) > 0;
  const label = summaryLabel(data);
  const checkins = data?.checkins;
  const credits = data?.credits;
  const onNavigate = () => close(false);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-label={label}
        aria-expanded={open}
        aria-controls={panelId}
        className={`relative grid h-10 w-10 place-items-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-white ${
          open ? 'bg-slate-100 text-primary dark:bg-slate-800/60 dark:text-white' : ''
        }`}
      >
        <Bell size={20} aria-hidden="true" />
        {total > 0 && (
          <span
            aria-hidden="true"
            className={`absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full border-2 border-white px-1 text-[10px] font-bold leading-none text-white dark:border-[#090b11] ${
              hasOverdue ? 'bg-red-600' : 'bg-highlight'
            }`}
          >
            {total > 99 ? '99+' : total}
          </span>
        )}
      </button>
      {/* Un cambio del contador se anuncia una vez, con contexto, sin mover el foco. */}
      <span role="status" aria-atomic="true" className="sr-only">{data ? label : ''}</span>

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label="Avisos"
          tabIndex={-1}
          className="absolute right-0 top-full z-50 mt-2 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-800 shadow-xl outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <h2 className="font-heading text-sm font-bold">Avisos</h2>
            <span className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              {loading && <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
              {data && (total === 0 ? 'al día' : `${total} ${total === 1 ? 'pendiente' : 'pendientes'}`)}
            </span>
          </div>

          <div className="max-h-[min(32rem,70vh)] overflow-y-auto">
            {error && (
              <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-red-50 px-4 py-2 text-xs text-red-700 dark:border-slate-800 dark:bg-red-950/40 dark:text-red-400">
                <span>{data ? 'No se pudieron actualizar los avisos; se muestran los últimos.' : 'No se pudieron cargar los avisos.'}</span>
                <button type="button" onClick={() => reload()} className="rounded px-2 py-1 font-semibold underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-600">
                  Reintentar
                </button>
              </div>
            )}

            {!data && !error && (
              <p className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">Cargando avisos…</p>
            )}

            {data && total === 0 && (
              <div className="grid justify-items-center gap-1 px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                <strong className="text-base text-slate-800 dark:text-slate-100">Todo al día</strong>
                <span>
                  {[
                    checkins && `No hay check-ins en las próximas ${checkins.windowHours} h`,
                    credits && 'no hay créditos vencidos ni por vencer',
                  ].filter(Boolean).join(' y ')}.
                </span>
              </div>
            )}

            {checkins && checkins.count > 0 && (
              <section className="space-y-1 px-2 py-3" aria-label="Check-ins">
                <h3 className={groupTitleClass}>
                  <span>Check-ins en las próximas {checkins.windowHours} h</span>
                  <span>{checkins.count}</span>
                </h3>
                <ul>{checkins.items.map(f => <FlightRow key={f.id} flight={f} onNavigate={onNavigate} />)}</ul>
                <Link to="/flights?tab=checkin&status=critico" onClick={onNavigate} className={moreClass}>
                  Ver {checkins.count === 1 ? 'en' : `los ${checkins.count} en`} Itinerarios <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </section>
            )}

            {credits && credits.overdue.count + credits.dueSoon.count > 0 && (
              <section className={`space-y-1 px-2 py-3 ${checkins && checkins.count > 0 ? 'border-t border-slate-200 dark:border-slate-800' : ''}`} aria-label="Créditos">
                <h3 className={groupTitleClass}>
                  <span>Créditos</span>
                  <span className="flex gap-1 normal-case tracking-normal">
                    {credits.overdue.count > 0 && (
                      <span className="rounded-full bg-red-50 px-2 py-0.5 text-red-700 dark:bg-red-950/50 dark:text-red-400">
                        {credits.overdue.count} {credits.overdue.count === 1 ? 'vencido' : 'vencidos'}
                      </span>
                    )}
                    {credits.dueSoon.count > 0 && (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
                        {credits.dueSoon.count} por vencer
                      </span>
                    )}
                  </span>
                </h3>
                <ul>{credits.items.map(c => <CreditRow key={c.saleId} credit={c} onNavigate={onNavigate} />)}</ul>
                <Link to="/sales?tab=credit" onClick={onNavigate} className={moreClass}>
                  Ver la cartera <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
