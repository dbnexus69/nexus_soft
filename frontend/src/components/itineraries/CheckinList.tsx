import { useState, useEffect, useRef } from 'react';
import { Plane, X, UserCheck, ChevronDown, Search, AlertCircle, AlertTriangle, Clock, CheckCircle2, XCircle, Package, MessageCircle, RotateCcw, Route, CalendarClock, CalendarDays } from 'lucide-react';
import { Card, CardHeader, CardBody } from '../ui/Card';
import { Button } from '../ui/Button';
import { Pagination } from '../ui/Pagination';
import { useData } from '../../context/DataContext';
import { usePermissions } from '../../context/PermissionsContext';
import { useCanEditFlight } from './useCanEditFlight';
import { formatDate, formatDayTime } from '../../utils/formatters';
import * as api from '../../api';
import type { Flight, CheckinCounts, CheckinStatusFilter } from '../../types';
import { CheckinActionsMenu, type CheckinMenuItem } from './CheckinActionsMenu';
import { SendCheckinModal, CancelCheckinModal, REASON_MIN } from './CheckinModals';
import {
  CHECKIN_FILTERS, EMPTY_COUNTS, CHECKIN_TITLES, emptyCheckinLabel, ROW_STATUS, rowStatusKey,
  StatusBadge, DEFAULT_SKELETON_ROWS, SkeletonRow, EmptySkeleton, getFlightStatus,
} from './checkinUi';

/** Vuelos de check-in por página. */
const CHECKIN_PER_PAGE = 10;

/** Hasta cuántos días se considera «próximo» un check-in pendiente. */
const UPCOMING_DAYS = 30;

type UrgencyGroup = 'overdue' | 'critical' | 'upcoming' | 'later';

/** Encabezado de cada grupo de urgencia en la lista de pendientes. */
function GroupHeader({ group, criticalHours }: { group: UrgencyGroup; criticalHours: number | null }) {
  const config = {
    overdue: { icon: AlertTriangle, label: 'Vencidos', tone: 'text-amber-700 dark:text-amber-400' },
    critical: { icon: AlertCircle, label: criticalHours !== null ? `Salen en las próximas ${criticalHours} horas` : 'Críticos', tone: 'text-red-600 dark:text-red-400' },
    upcoming: { icon: CalendarClock, label: `Próximos ${UPCOMING_DAYS} días`, tone: 'text-gray-600 dark:text-slate-300' },
    later: { icon: CalendarDays, label: 'Más adelante', tone: 'text-gray-600 dark:text-slate-300' },
  }[group];
  const Icon = config.icon;
  return (
    <div className={`flex items-center gap-2 border-t border-gray-border bg-gray-50/70 px-4 py-2 text-xs font-semibold uppercase tracking-wide dark:border-slate-800 dark:bg-slate-900/60 ${config.tone}`}>
      <Icon size={14} aria-hidden="true" />
      <h3>{config.label}</h3>
    </div>
  );
}

interface Props {
  /** Cambia cuando hay que releer la lista. */
  refreshKey: number;
  /** Tras cambiar un check-in: la pantalla relee esta lista y el calendario. */
  onCheckinChange: () => void;
  /** Los contadores por estado, para la insignia de la pestaña. */
  onCountsChange: (c: CheckinCounts) => void;
  notify: (ok: boolean, message: string, ms?: number) => void;
  /** Estado pedido por la URL (`?status=critico`, desde la campana de avisos, spec 058); uno desconocido se ignora. */
  requestedStatus?: string | null;
  /** Búsqueda pedida por la URL (`?search=`, desde el detalle de un día del calendario). */
  requestedSearch?: string | null;
  /**
   * `location.key` de la navegación que lo pidió. Cambia en cada clic aunque la URL sea la misma, así que volver
   * a pulsar un aviso vuelve a aplicar el filtro después de haber elegido otro.
   */
  requestKey?: string;
}

/** La gestión de check-in: lista paginada y filtrada en el servidor, sus acciones y los dos diálogos. */
export function CheckinList({ refreshKey, onCheckinChange, onCountsChange, notify, requestedStatus, requestedSearch, requestKey }: Props) {
  const { data, updateFlight } = useData();
  const { canEdit: canEditItinerary } = usePermissions();
  // El check-in de un vuelo ajeno se oculta con alcance de editar 'own' (spec 020).
  const canEditFlight = useCanEditFlight();
  const [checkinSearch, setCheckinSearch] = useState('');
  const [isCheckinModalOpen, setIsCheckinModalOpen] = useState(false);
  const [selectedFlightForCheckin, setSelectedFlightForCheckin] = useState<Flight | null>(null);
  const [checkinFiles, setCheckinFiles] = useState<File[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [flightToCancel, setFlightToCancel] = useState<Flight | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [isCanceling, setIsCanceling] = useState(false);

  // ── Check-in: una sola petición, paginada y buscada en el servidor ───────
  //
  // Antes eran tres llamadas a GET /flights con filtros distintos: la lista y
  // dos con perPage:1 de las que solo se leía meta.total. Ahora los contadores
  // vienen en meta.counts de esta misma respuesta, calculados en SQL.
  const [pending, setPending] = useState<Flight[]>([]);
  const [pendingMeta, setPendingMeta] = useState({ total: 0, totalPages: 0 });
  const [pendingPage, setPendingPage] = useState(1);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [counts, setCounts] = useState<CheckinCounts>(EMPTY_COUNTS);
  // Ventana de «crítico» de la agencia; llega con la primera respuesta (spec 058).
  const [criticalHours, setCriticalHours] = useState<number | null>(null);
  /**
   * Si los contadores en memoria sirven para predecir la próxima respuesta.
   *
   * Falso en la primera carga (aún son cero, y "cero" no es lo mismo que
   * "todavía no sé") y tras cambiar la búsqueda: los contadores se calculan
   * sobre el filtro base, que INCLUYE la búsqueda, así que al cambiarla los que
   * hay en memoria son de la búsqueda anterior. Con el estado, en cambio, siguen
   * siendo válidos, porque no dependen de él.
   */
  const [countsPredictable, setCountsPredictable] = useState(false);
  const [checkinStatus, setCheckinStatus] = useState<CheckinStatusFilter>('pendiente');
  const [listError, setListError] = useState<string | null>(null);

  // El reseteo de página va en los manejadores, NO en un efecto.
  //
  // Con `useEffect(() => setPendingPage(1), [checkinStatus])` el cambio de
  // filtro disparaba DOS peticiones: la primera con el estado nuevo y la página
  // vieja, y la segunda ya con página 1. Estando en la página 2 y cambiando de
  // filtro, la primera pedía una página que en el estado nuevo puede no existir
  // y la lista aparecía vacía; si además las respuestas se cruzaban, se quedaba
  // vacía. Un filtro que responde con una lista vacía parece un filtro roto.
  const changeStatus = (status: CheckinStatusFilter) => {
    setCheckinStatus(status);
    setPendingPage(1);
  };

  const changeSearch = (text: string) => {
    setCheckinSearch(text);
    setPendingPage(1);
    // Los contadores que hay en memoria son de la búsqueda anterior: dejan de
    // servir para predecir la forma de la espera.
    setCountsPredictable(false);
  };

  // Un enlace (`/flights?tab=checkin&status=critico`, de la campana; `&search=<reserva>`, del calendario) deja la
  // lista con ese filtro y esa búsqueda, o sin búsqueda. Corre en cada navegación (`requestKey`), también si la URL
  // no cambió.
  useEffect(() => {
    const requested = CHECKIN_FILTERS.find(f => f.id === requestedStatus);
    if (!requested) return;
    changeStatus(requested.id);
    const search = requestedSearch?.trim() ?? '';
    if (checkinSearch !== search) changeSearch(search);
  }, [requestedStatus, requestedSearch, requestKey]);

  useEffect(() => {
    let alive = true;
    setPendingLoading(true);
    setListError(null);
    const t = setTimeout(() => {
      api.listCheckins({
        status: checkinStatus,
        search: checkinSearch || undefined,
        page: pendingPage,
        perPage: CHECKIN_PER_PAGE,
      })
        .then((res) => {
          if (!alive) return;
          const totalPages = res?.meta?.totalPages || 0;
          // Tras cambiar un estado (o cancelar el último de la página) la página
          // pedida puede haber dejado de existir: se vuelve a la última en vez de
          // mostrar una lista vacía con contadores que dicen lo contrario.
          if (totalPages > 0 && pendingPage > totalPages) {
            setPendingPage(totalPages);
            return;
          }
          setPending(res?.data || []);
          setPendingMeta({ total: res?.meta?.total || 0, totalPages: totalPages });
          setCounts(res?.meta?.counts || EMPTY_COUNTS);
          setCriticalHours(res?.meta?.criticalHours ?? null);
          setCountsPredictable(true);
        })
        .catch((err: any) => {
          if (!alive) return;
          // Un fallo no es una lista vacía: se avisa y se deja reintentar.
          setPending([]);
          setListError(err?.response?.data?.error?.message || 'No se pudo cargar la lista de check-in.');
        })
        .finally(() => { if (alive) setPendingLoading(false); });
    }, checkinSearch ? 300 : 0);
    return () => { alive = false; clearTimeout(t); };
  }, [pendingPage, checkinSearch, checkinStatus, refreshKey]);

  // El vuelo ya trae los datos de su titular: no hace falta cruzarlo con el
  // catálogo de clientes.
  const modalClient = selectedFlightForCheckin
    ? {
        docType: selectedFlightForCheckin.clientDocType,
        docNumber: selectedFlightForCheckin.clientDocNumber,
        email: selectedFlightForCheckin.clientEmail,
      }
    : null;

  // La lista del check-in ya viene filtrada y paginada del servidor.
  const filteredPending = pending;

  /**
   * Cuántas filas fantasma pintar mientras llega la respuesta.
   *
   * Los contadores de `meta.counts` NO dependen del filtro de estado —se
   * calculan sobre el filtro base—, así que al cambiar de filtro el contador del
   * estado nuevo ya está en memoria y predice exactamente cuántas filas trae la
   * página 1. El esqueleto sale con la altura final y no hay salto.
   *
   * Un 0 no significa "no esperes": significa que la espera se dibuja con la
   * forma del bloque vacío en vez de con filas (ver EmptySkeleton).
   */
  const skeletonRows = countsPredictable
    ? Math.min(counts[checkinStatus], CHECKIN_PER_PAGE)
    : DEFAULT_SKELETON_ROWS;

  // Mientras carga se muestra esqueleto SIEMPRE. La predicción no decide si
  // esperar, solo qué forma tiene la espera: filas si se esperan filas, o el
  // bloque vacío si se espera que no haya ninguna.
  const showSkeleton = pendingLoading;

  /**
   * Total y páginas que muestra el paginador.
   *
   * `pendingMeta` es del filtro ANTERIOR mientras la petición está en vuelo, así
   * que durante la carga mostraría "Mostrando 1-6 de 6" junto a un esqueleto de
   * dos filas. Se usa el contador del estado nuevo, que ya es el valor correcto:
   * `meta.total` y `counts[status]` cuentan lo mismo con el mismo filtro.
   */
  const paginationTotal = pendingLoading && countsPredictable ? counts[checkinStatus] : pendingMeta.total;
  const paginationPages = pendingLoading && countsPredictable
    ? Math.ceil(counts[checkinStatus] / CHECKIN_PER_PAGE)
    : pendingMeta.totalPages;

  const handleMarkCheckin = (flightId: string, passenger: string) => {
    if (!canEditItinerary('itineraries')) return;
    const flight = pending.find(f => f.id === flightId);
    if (flight) {
      setSelectedFlightForCheckin(flight);
      setIsCheckinModalOpen(true);
      setCheckinFiles([]);
    }
  };

  const handleOpenCancel = (flight: Flight) => {
    setFlightToCancel(flight);
    setCancelReason('');
  };

  // El mínimo se comprueba también aquí para dar aviso inmediato; el servidor lo
  // valida igual y es quien manda (422 con el detalle por campo).
  const cancelReasonValid = cancelReason.trim().length >= REASON_MIN;

  // Tras una acción la lista se relee y sus filas se desmontan (primero el
  // esqueleto, luego la página nueva), así que el foco caería en `document.body`.
  // Al terminar la recarga vuelve al menú de la misma fila si sigue en la lista,
  // o a la lista si la acción la sacó. Solo si el foco se había perdido: si
  // quien usa la pantalla ya está en otro sitio (la búsqueda), no se le mueve.
  const listRef = useRef<HTMLDivElement>(null);
  const focusAfterReload = useRef<string | null>(null);
  const reloadKeepingFocus = (flightId: string) => {
    focusAfterReload.current = flightId;
    onCheckinChange();
  };
  useEffect(() => {
    const flightId = focusAfterReload.current;
    const list = listRef.current;
    if (pendingLoading || !flightId || !list) return;
    focusAfterReload.current = null;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const row = Array.from(list.querySelectorAll<HTMLElement>('[data-flight-id]')).find(el => el.dataset.flightId === flightId);
    (row?.querySelector<HTMLElement>('[aria-haspopup="menu"]') ?? list).focus();
  }, [pendingLoading, pending]);

  const confirmCancel = async () => {
    if (!flightToCancel || !cancelReasonValid) return;
    setIsCanceling(true);
    try {
      await api.cancelCheckin(flightToCancel.id, cancelReason.trim());
      setFlightToCancel(null);
      setCancelReason('');
      reloadKeepingFocus(flightToCancel.id);
      notify(true, `Check-in cancelado para ${flightToCancel.passenger}`, 3000);
    } catch (err: any) {
      const errorBody = err?.response?.data?.error;
      notify(false, errorBody?.details?.[0]?.message || errorBody?.message || 'Error al cancelar el check-in', 5000);
    } finally {
      setIsCanceling(false);
    }
  };

  const [revertingId, setRevertingId] = useState<string | null>(null);
  const [markingId, setMarkingId] = useState<string | null>(null);

  // Check-in "a mano", sin modal ni adjunto ni correo: el pasajero lo hizo por WhatsApp
  // u otro canal ajeno a la aerolínea. El flujo con el modal sigue para cuando hay comprobante.
  const handleQuickCheckin = async (flight: Flight) => {
    if (!canEditItinerary('itineraries')) return;
    setMarkingId(flight.id);
    try {
      await updateFlight(flight.id, { checkin: 'realizado', sinEnvio: true });
      reloadKeepingFocus(flight.id);
      notify(true, `Check-in de ${flight.passenger} registrado (realizado por otro medio)`, 3000);
    } catch (err: any) {
      notify(false, err?.response?.data?.error?.message || 'No se pudo registrar el check-in', 5000);
    } finally {
      setMarkingId(null);
    }
  };

  const handleRevertCheckin = async (flight: Flight) => {
    if (!canEditItinerary('itineraries')) return;
    setRevertingId(flight.id);
    try {
      await updateFlight(flight.id, { checkin: 'pendiente' });
      reloadKeepingFocus(flight.id);
      notify(true, `Check-in de ${flight.passenger} marcado como pendiente`, 3000);
    } catch (err: any) {
      notify(false, err?.response?.data?.error?.message || 'No se pudo marcar el check-in como pendiente', 5000);
    } finally {
      setRevertingId(null);
    }
  };

  const confirmCheckin = async () => {
    if (!selectedFlightForCheckin) return;

    setIsSending(true);
    try {
      if (checkinFiles.length > 0) {
        const formData = new FormData();
        formData.append('checkin', 'realizado');
        checkinFiles.forEach(file => {
          formData.append('files', file);
        });
        await updateFlight(selectedFlightForCheckin.id, formData);
      } else {
        await updateFlight(selectedFlightForCheckin.id, { checkin: 'realizado' });
      }
      setIsCheckinModalOpen(false);
      // Las listas viven en el servidor: se releen en vez de parchearse aquí.
      reloadKeepingFocus(selectedFlightForCheckin.id);
      notify(true, `Check-in enviado a ${selectedFlightForCheckin.passenger} y marcado como realizado`, 3000);
    } catch (err: any) {
      // Si el correo no salió (cliente sin correo, fallo de envío), el servidor no lo marca y dice por qué;
      // el diálogo se queda abierto para reintentar.
      const msg = err?.response?.data?.error?.message || 'Error al realizar check-in';
      notify(false, msg, 5000);
    } finally {
      setIsSending(false);
    }
  };

  useEffect(() => { onCountsChange(counts); }, [counts, onCountsChange]);
  const retry = onCheckinChange;

  // Grupos por urgencia, solo en «Pendientes»: el servidor ordena por salida, así
  // que cada grupo llega seguido. Se calculan sobre la página visible; si un
  // grupo sigue en la página siguiente, allí vuelve a salir su encabezado.
  const groupOf = (flight: Flight): UrgencyGroup => {
    const { isOverdue, isUrgent } = getFlightStatus(flight, criticalHours);
    if (isOverdue) return 'overdue';
    if (isUrgent) return 'critical';
    const departure = new Date(`${flight.date}T${flight.time || '00:00'}:00-05:00`).getTime();
    return departure - Date.now() <= UPCOMING_DAYS * 24 * 60 * 60 * 1000 ? 'upcoming' : 'later';
  };
  const showGroups = checkinStatus === 'pendiente';

  // Filas con la lista de pasajeros desplegada (vuelos de grupo).
  const [openPassengers, setOpenPassengers] = useState<Set<string>>(new Set());
  const togglePassengers = (flightId: string) => setOpenPassengers(prev => {
    const next = new Set(prev);
    if (next.has(flightId)) next.delete(flightId); else next.add(flightId);
    return next;
  });

  const actionsFor = (flight: Flight): CheckinMenuItem[] => {
    if (!canEditFlight(flight) || flight.checkin === 'cancelado') return [];
    const cancel: CheckinMenuItem = { label: 'Cancelar check-in', icon: XCircle, danger: true, onSelect: () => handleOpenCancel(flight) };
    if (flight.checkin === 'realizado') {
      return [
        // Deshacer un check-in marcado por error.
        { label: 'Marcar como pendiente', icon: RotateCcw, disabled: revertingId === flight.id, onSelect: () => handleRevertCheckin(flight) },
        cancel,
      ];
    }
    return [
      // El pasajero ya lo hizo por WhatsApp u otro medio: se deja constancia sin
      // el diálogo de adjuntar comprobante.
      { label: 'Ya lo hizo por otro medio', icon: MessageCircle, disabled: markingId === flight.id, onSelect: () => handleQuickCheckin(flight) },
      // Los vuelos de paquete también se cancelan con motivo (spec 004, T6).
      cancel,
    ];
  };

  return (
    <>
      <div className="animate-fade-in">
        <Card className="overflow-visible">
          <CardHeader actions={
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              {/* Filtro de estado con sus contadores: hacen de resumen, así que
                  ya no hace falta un panel aparte con los mismos números. */}
              <div className="flex items-center gap-1 overflow-x-auto bg-gray-50 dark:bg-slate-800/80 p-1 rounded-lg">
                {CHECKIN_FILTERS.map(f => (
                  <button
                    key={f.id}
                    onClick={() => changeStatus(f.id)}
                    aria-pressed={checkinStatus === f.id}
                    title={f.id === 'critico' && criticalHours !== null ? `Salen en las próximas ${criticalHours} horas` : undefined}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-all whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight ${
                      checkinStatus === f.id
                        ? 'bg-[#ffffff] dark:bg-slate-700 text-primary dark:text-white shadow-sm'
                        : 'text-gray-500 dark:text-slate-400 hover:text-primary dark:hover:text-white'
                    }`}
                  >
                    {f.label}
                    <span className={`min-w-5 rounded-full px-1.5 tabular-nums ${
                      f.id === 'critico' && counts.critico > 0
                        ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                        : 'bg-gray-200/70 text-gray-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}>
                      {counts[f.id]}
                    </span>
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" size={16} />
                <input
                  type="text"
                  aria-label="Buscar check-ins"
                  placeholder="Buscar pasajero, reserva o vuelo..."
                  className="pl-9 pr-10 py-1.5 text-sm bg-gray-50 dark:bg-slate-800/80 border border-gray-border dark:border-slate-700 rounded-lg w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-primary/20 dark:text-white"
                  value={checkinSearch}
                  onChange={e => changeSearch(e.target.value)}
                />
                {checkinSearch ? (
                  <button onClick={() => changeSearch('')} aria-label="Limpiar búsqueda" className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-600 p-0.5 rounded">
                    <X size={14} />
                  </button>
                ) : null}
              </div>
            </div>
          }>
            {CHECKIN_TITLES[checkinStatus]}
          </CardHeader>
          <CardBody className="p-0">
            <div ref={listRef} tabIndex={-1} aria-label="Lista de check-ins" className="outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-highlight">
            {/* El esqueleto va PRIMERO: sin él la lista seguía mostrando
                las filas del filtro anterior hasta que llegaba la
                respuesta, y eso es lo que se percibe como retardo. */}
            {showSkeleton ? (
              <div role="status" aria-busy="true" aria-label="Cargando check-ins">
                {skeletonRows > 0 ? (
                  <div className="divide-y divide-gray-border dark:divide-slate-800">
                    {Array.from({ length: skeletonRows }, (_, i) => <SkeletonRow key={i} />)}
                  </div>
                ) : (
                  <EmptySkeleton />
                )}
              </div>
            ) : listError ? (
              <div role="alert" className="flex flex-col items-center gap-3 py-10 px-4 text-center text-sm text-red-700">
                <AlertCircle size={28} className="opacity-60" />
                <p>{listError}</p>
                <Button size="sm" onClick={retry}>Reintentar</Button>
              </div>
            ) : filteredPending.length > 0 ? (
              <ul>
                {filteredPending.map((flight, index) => {
                  const { isOverdue, isUrgent } = getFlightStatus(flight, criticalHours);
                  const rowKey = rowStatusKey(flight.checkin, isOverdue, isUrgent);
                  const group = showGroups ? groupOf(flight) : null;
                  const startsGroup = group !== null && (index === 0 || groupOf(filteredPending[index - 1]) !== group);
                  // Los vuelos de grupo traen a todos en `passenger` separados por comas.
                  const names = flight.passenger.split(',').map(n => n.trim()).filter(Boolean);
                  const extraNames = names.length - 1;
                  // Los documentos llegan en el mismo orden; solo se emparejan si cuadran.
                  const docs = (flight.passengerDocs ?? '').split(',').map(d => d.trim()).filter(Boolean);
                  const passengersOpen = openPassengers.has(flight.id);
                  const actions = actionsFor(flight);

                  return (
                    <li key={flight.id} data-flight-id={flight.id}>
                      {startsGroup && group && (
                        <GroupHeader group={group} criticalHours={criticalHours} />
                      )}
                      <div className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-gray-border dark:border-slate-800 hover:bg-gray-50/50 dark:hover:bg-slate-800/40 transition-colors ${startsGroup ? 'border-t-0' : ''}`}>
                        <div className="flex items-start gap-3 min-w-0">
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 ${
                            rowKey === 'pendiente' && flight.source === 'plan'
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-100 dark:border-emerald-900/40 text-emerald-500 dark:text-emerald-400'
                              : ROW_STATUS[rowKey].icon
                          }`}>
                            {rowKey === 'cancelado' ? (
                              <XCircle size={20} />
                            ) : rowKey === 'realizado' ? (
                              <CheckCircle2 size={20} />
                            ) : flight.source === 'plan' ? (
                              <Package size={20} />
                            ) : (
                              <Plane size={20} className={flight.type === 'regreso' ? 'rotate-180' : ''} />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="font-bold text-primary dark:text-white truncate">
                                {names[0] ?? flight.passenger}
                              </span>
                              {extraNames > 0 && (
                                <button
                                  type="button"
                                  aria-expanded={passengersOpen}
                                  aria-controls={`passengers-${flight.id}`}
                                  onClick={() => togglePassengers(flight.id)}
                                  className="flex items-center gap-0.5 rounded text-xs font-semibold text-gray-500 underline-offset-2 hover:text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-400 dark:hover:text-white"
                                >
                                  +{extraNames} {extraNames === 1 ? 'pasajero' : 'pasajeros'}
                                  <ChevronDown size={14} aria-hidden="true" className={`transition-transform ${passengersOpen ? 'rotate-180' : ''}`} />
                                </button>
                              )}
                              <StatusBadge statusKey={rowKey} />
                              {flight.source === 'plan' && flight.additionalPassengers && flight.additionalPassengers > 0 ? (
                                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                  +{flight.additionalPassengers} acompañantes
                                </span>
                              ) : null}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-slate-400 mt-1">
                              {flight.route && (
                                <span className="flex items-center gap-1"><Route size={12} aria-hidden="true" /> {flight.route}</span>
                              )}
                              <span className="flex items-center gap-1"><Clock size={12} aria-hidden="true" /> {formatDate(flight.date)} · {flight.time}</span>
                              {flight.airline && <span>{flight.airline}</span>}
                              {flight.reservationNumber ? (
                                <span>Reserva <span className="font-mono font-semibold text-gray-700 dark:text-slate-200">{flight.reservationNumber}</span></span>
                              ) : null}
                              {flight.passengerDocs && extraNames === 0 && <span>{flight.passengerDocs}</span>}
                            </div>
                            {extraNames > 0 && (
                              <ul id={`passengers-${flight.id}`} hidden={!passengersOpen} className="mt-2 space-y-0.5 text-xs text-gray-600 dark:text-slate-300">
                                {names.map((name, i) => (
                                  <li key={i}>
                                    {name}
                                    {docs.length === names.length && docs[i] ? <span className="text-gray-500 dark:text-slate-400"> · {docs[i]}</span> : null}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {flight.checkin === 'cancelado' && flight.reasonCanceled ? (
                              <p className="text-xs text-red-600 dark:text-red-400 mt-1.5 flex items-start gap-1">
                                <XCircle size={12} className="shrink-0 mt-0.5" />
                                <span className="italic">{flight.reasonCanceled}</span>
                              </p>
                            ) : null}
                          </div>
                        </div>
                        {/* Cancelado es terminal: se muestra cuándo, sin acciones.
                            En realizado se muestra la fecha y se deja cancelar,
                            porque una aerolínea puede cancelar el vuelo después. */}
                        <div className="flex items-center justify-end gap-2 shrink-0">
                          {flight.checkin === 'cancelado' ? (
                            <span className="flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400 whitespace-nowrap">
                              <XCircle size={14} />
                              {flight.canceledDate ? formatDayTime(flight.canceledDate, flight.canceledTime) : 'Cancelado'}
                            </span>
                          ) : flight.checkin === 'realizado' ? (
                            <span className="flex items-center gap-1.5 text-xs font-semibold text-green-600 dark:text-green-400 whitespace-nowrap">
                              <CheckCircle2 size={14} />
                              {flight.checkinDate ? formatDayTime(flight.checkinDate, flight.checkinTime) : 'Realizado'}
                            </span>
                          ) : canEditFlight(flight) ? (
                            <button
                              type="button"
                              onClick={() => handleMarkCheckin(flight.id, flight.passenger)}
                              className="flex h-9 flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg bg-highlight px-3 text-sm font-semibold text-white transition-colors hover:bg-highlight/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight dark:text-slate-950"
                            >
                              <UserCheck size={16} /> Check-in
                            </button>
                          ) : null}
                          <CheckinActionsMenu items={actions} label={`Más acciones para ${names[0] ?? flight.passenger}`} />
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="flex flex-col items-center justify-center p-12 text-gray-500 dark:text-slate-500">
                <div className="w-16 h-16 bg-green-50 dark:bg-green-950/40 text-green-500 dark:text-green-400 rounded-full flex items-center justify-center mb-4">
                  <CheckCircle2 size={32} />
                </div>
                <p className="font-bold text-gray-600 dark:text-slate-400">
                  {checkinSearch
                    ? 'Sin coincidencias'
                    : checkinStatus === 'realizado'
                      ? 'Aún no hay check-ins realizados'
                      : checkinStatus === 'cancelado'
                        ? 'No hay check-ins cancelados'
                        : '¡Todo al día!'}
                </p>
                <p className="text-sm">
                  {checkinSearch
                    ? `Ningún check-in ${emptyCheckinLabel(checkinStatus, criticalHours)} coincide con la búsqueda.`
                    : `No hay check-ins ${emptyCheckinLabel(checkinStatus, criticalHours)}.`}
                </p>
              </div>
            )}
            </div>
            <Pagination
              currentPage={pendingPage}
              totalPages={paginationPages}
              total={paginationTotal}
              perPage={CHECKIN_PER_PAGE}
              loading={pendingLoading}
              onPageChange={setPendingPage}
              // Con 10 por página y menos de 10 check-ins hay una sola
              // página y el componente se ocultaba entero, incluido el
              // total. En una lista con filtros eso parece falta de
              // paginación, así que aquí el rango se muestra siempre.
              alwaysShowRange
              className="px-4 py-3 border-t border-gray-border dark:border-slate-800 mt-0"
            />
          </CardBody>
        </Card>
      </div>

      <SendCheckinModal
        open={isCheckinModalOpen}
        sending={isSending}
        flight={selectedFlightForCheckin}
        client={modalClient}
        airlines={data.config?.airlines || []}
        files={checkinFiles}
        setFiles={setCheckinFiles}
        onClose={() => setIsCheckinModalOpen(false)}
        onConfirm={confirmCheckin}
      />

      <CancelCheckinModal
        flight={flightToCancel}
        reason={cancelReason}
        setReason={setCancelReason}
        canceling={isCanceling}
        valid={cancelReasonValid}
        onClose={() => setFlightToCancel(null)}
        onConfirm={confirmCancel}
      />
    </>
  );
}
