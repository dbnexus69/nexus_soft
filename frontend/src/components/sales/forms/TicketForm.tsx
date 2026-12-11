import React, { useState, useEffect, useLayoutEffect, useRef, useId } from "react";
import { createPortal } from "react-dom";
import Datepicker from "react-tailwindcss-datepicker";
import dayjs from "dayjs";
import { Plane, MapPin, User, Briefcase, Trash2, PlusCircle, ArrowRight, ArrowLeftRight, ArrowLeft, Calendar, TriangleAlert } from "lucide-react";
import { FormField, Input, Combobox, Select, CurrencyInput } from "../../ui/Form";
import { Button } from "../../ui/Button";
import { ImagesField } from "./VoucherField";
import { TicketData, FlightLeg } from "../../../types";
import type { CorrectionLock } from "../../../types";
import { DateTimePicker } from "./ticket/DateTimePicker";
export { DateTimePicker };
import { useData } from "../../../context/DataContext";
import { useOptionalToast } from "../../../context/ToastContext";
import type { Client, ConfigData } from "../../../types";
import type { ClienteDelFormulario } from "../wizardData";
import { calcularIva } from "../../../utils/iva";
import { paymentSourceOptions } from "../../../utils/paymentSources";
import { SectionHeading } from "../../ui/SectionHeading";

interface TicketFormProps {
  ticket: TicketData;
  onChange: (updates: Partial<TicketData>) => void;
  airlines: { name: string }[];
  suppliers: { name: string }[];
  airports: ConfigData['airports'];
  /** Medios de pago de la agencia (`data.config.cards`). */
  paymentMethods: ConfigData['cards'];
  baggage: {
    id: number;
    airlineName: string;
    fareType: string;
    personalItem: string;
    carryOn: string;
    checkedBag: string;
    notes: string;
  }[];
  clients: Client[];
  triggerError?: (msg: string) => void;
  /** Cotizando (spec 007): sin pasajeros ni número de vuelo/tiquete — no existen todavía. */
  cotizando?: boolean;
  /** Solo al cargar una venta con fecha anterior y permiso (spec 047). */
  allowPastDates?: boolean;
  /** Spec 021: para las fotos del servicio, solo mientras se cotiza. */
  quoteId?: number;
  lineId?: string;
  /** Al corregir una venta (spec 045): lo bloqueado por el check-in. */
  lock?: CorrectionLock;
}

/** Un tramo con check-in hecho o cancelado no se corrige: hay que devolverlo a pendiente. */
function AvisoBloqueo() {
  return (
    <p role="note" className="flex items-start gap-1.5 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-500/30 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
      <TriangleAlert size={14} className="shrink-0 mt-px" aria-hidden />
      Check-in realizado: devuélvelo a pendiente para corregirlo
    </p>
  );
}

const FLIGHT_MODE_TABS = [
  {
    id: "one_way" as const,
    label: "Solo ida",
    icon: ArrowRight,
    description: "Un único trayecto de origen a destino",
  },
  {
    id: "round_trip" as const,
    label: "Ida y vuelta",
    icon: ArrowLeftRight,
    description: "Trayecto de ida con regreso incluido",
  },
];

const STOP_TYPE_PILLS = [
  { id: false, label: "Directo", desc: "Sin escalas intermedias" },
  { id: true,  label: "Con escalas", desc: "Paradas en aeropuertos intermedios" },
];

interface DatePickerProps {
  value: string;
  onChange: (val: string) => void;
  min?: string;
  max?: string;
  triggerError?: (msg: string) => void;
  fieldName: string;
  /** `id` del campo de texto, para asociarle un `<label htmlFor>` visible (spec 051). */
  id?: string;
  className?: string;
  popoverDirection?: "up" | "down";
  /** Tamaño de letra del campo; `text-xs` por defecto. Para alinearlo con los combos de al lado, `""`. */
  textClassName?: string;
  /**
   * Bloquea el campo y el calendario. Hace falta pasarlo aunque el campo esté en un `<fieldset disabled>`: la zona que
   * abre el calendario vive en un portal a `document.body`, fuera del fieldset, y seguiría abriéndolo.
   */
  disabled?: boolean;
}

// Alto aproximado del calendario de un mes (cabecera + días + margen), para
// decidir de qué lado abrirlo cuando nadie fija `popoverDirection`.
const ALTO_CALENDARIO = 340;

export function DatePicker({
  value,
  onChange,
  min,
  max,
  triggerError,
  fieldName,
  id,
  className = "",
  popoverDirection,
  textClassName = "text-xs",
  disabled = false,
}: DatePickerProps) {
  const [displayValue, setDisplayValue] = useState("");
  // Sin `triggerError` (cliente, usuario, crédito, cotización, comisionistas) el campo avisa por su cuenta:
  // el motivo debajo del campo y un toast. Si no, una fecha rechazada volvía a la anterior sin decir por qué.
  const toast = useOptionalToast();
  const [aviso, setAviso] = useState<string | null>(null);
  const avisar = (motivo: string) => {
    if (triggerError) { triggerError(motivo); return; }
    setAviso(motivo);
    toast?.error(motivo);
  };
  const idAviso = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  // Cuando nadie fija `popoverDirection`, la librería decide con
  // `window.screen.height` —el alto FÍSICO de la pantalla, no el de la
  // ventana del navegador— así que en una ventana no maximizada cree que
  // sobra espacio abajo y nunca voltea el calendario hacia arriba. Dentro de
  // un modal con scroll (`overflow-y-auto`) eso deja el calendario medio
  // tapado: "por debajo de la modal y no se ve completo". Se mide aquí con
  // `getBoundingClientRect`, que sí es el viewport real, y se fuerza SIEMPRE
  // una dirección explícita (nunca `undefined`) para que la librería no
  // vuelva a aplicar su propia cuenta.
  const [direccionAuto, setDireccionAuto] = useState<"up" | "down">("down");
  // Dónde pintar, en coordenadas de ventana, la zona activa de 32×32 que abre
  // el calendario (el icono visible se queda donde está; ver más abajo).
  const [posicionActiva, setPosicionActiva] = useState<{ top: number; left: number } | null>(null);

  // Se mide al montar, al cambiar el tamaño de la ventana y al hacer scroll
  // (en captura, para enterarse también del scroll del cuerpo de una modal,
  // que no burbujea hasta `window`) — nunca al abrir el calendario: la
  // librería lee `popoverDirection` para decidir sus clases de posición en el
  // mismo instante síncrono en que el foco lo abre, así que calcularla justo
  // ahí llegaría tarde (el estado de React no se aplica hasta el siguiente
  // render). Midiendo antes, cuando el usuario por fin hace clic ya está
  // resuelta.
  useLayoutEffect(() => {
    const medir = () => {
      const rect = wrapperRef.current?.getBoundingClientRect();
      if (!rect) return;
      // 32×32, igual que el icono que se ve: 4px del borde derecho y
      // centrado en el alto del campo.
      setPosicionActiva({ top: rect.top + (rect.height - 32) / 2, left: rect.right - 36 });
      if (popoverDirection) return; // quien lo use ya decidió la dirección
      const espacioAbajo = window.innerHeight - rect.bottom;
      const espacioArriba = rect.top;
      setDireccionAuto(espacioAbajo < ALTO_CALENDARIO && espacioArriba > espacioAbajo ? "up" : "down");
    };
    medir();
    // El campo suele montar dentro de la animación de entrada del modal
    // (`animate-modal-in`, 150 ms): mientras escala, su posición real
    // en la ventana no es la que tendrá en reposo. Una segunda medición tras
    // la animación corrige esa primera lectura, sin que se note: el
    // calendario todavía no está abierto.
    const corregir = setTimeout(medir, 350);
    window.addEventListener("resize", medir);
    window.addEventListener("scroll", medir, true);
    // El campo puede moverse sin `resize` ni `scroll` — un tramo que se agrega o se quita más
    // arriba, un aviso que aparece debajo de otro campo — y entonces la zona activa de 32×32
    // quedaba flotando sobre la posición vieja, abriendo el calendario sobre lo que haya ahí
    // ahora (bug reportado: sobre «N° vuelo» en Tiquetería). Un `MutationObserver` del documento
    // entero, su callback coalescido al siguiente frame para no medir de más si varias cosas
    // cambian juntas.
    let programado = false;
    const alCambiarDOM = () => {
      if (programado) return;
      programado = true;
      requestAnimationFrame(() => { programado = false; medir(); });
    };
    // `jsdom` (las pruebas) no trae `MutationObserver`; sin él, el campo queda con la medición de
    // siempre (montar + 350ms + resize/scroll), sin esta corrección de más.
    const observador = typeof MutationObserver !== "undefined" ? new MutationObserver(alCambiarDOM) : null;
    observador?.observe(document.body, { childList: true, subtree: true, attributes: true });
    return () => {
      clearTimeout(corregir);
      window.removeEventListener("resize", medir);
      window.removeEventListener("scroll", medir, true);
      observador?.disconnect();
    };
  }, [popoverDirection]);

  const isoToDisplay = (iso: string): string => {
    if (!iso) return "";
    const datePart = iso.split("T")[0];
    const [y, m, d] = datePart.split("-");
    if (!y || !m || !d) return "";
    return `${d}/${m}/${y}`;
  };

  const displayToIso = (display: string): string => {
    if (!display || display.length < 10) return "";
    const [d, m, y] = display.split("/");
    if (!d || !m || !y || y.length !== 4) return "";
    return `${y}-${m}-${d}`;
  };

  useEffect(() => {
    if (value) {
      setDisplayValue(isoToDisplay(value));
    } else {
      setDisplayValue("");
    }
    // Un valor nuevo (aplicado aquí o desde fuera, p. ej. un botón «Limpiar») deja atrás el aviso anterior.
    // Un rechazo no cambia `value`, así que no borra el aviso que acaba de mostrar.
    setAviso(null);
  }, [value]);

  const formatAsDate = (val: string) => {
    const digits = val.replace(/\D/g, "").slice(0, 8);
    let formatted = "";
    if (digits.length > 0) {
      formatted += digits.slice(0, 2);
    }
    if (digits.length > 2) {
      formatted += "/" + digits.slice(2, 4);
    }
    if (digits.length > 4) {
      formatted += "/" + digits.slice(4, 8);
    }
    return formatted;
  };

  // Que el día exista y quede dentro de `min`/`max` (comparados como día: `min` puede traer hora). Antes
  // siempre devolvía `true`: se podía escribir 31/02/2026 y elegir días fuera del rango.
  const motivoInvalida = (iso: string): string | null => {
    const [y, m, d] = iso.split("-").map(Number);
    const fecha = new Date(Date.UTC(y, m - 1, d));
    if (!y || fecha.getUTCFullYear() !== y || fecha.getUTCMonth() !== m - 1 || fecha.getUTCDate() !== d) {
      return `${fieldName}: esa fecha no existe.`;
    }
    if (min && iso < min.slice(0, 10)) return `${fieldName}: no puede ser anterior al ${isoToDisplay(min)}.`;
    if (max && iso > max.slice(0, 10)) return `${fieldName}: no puede ser posterior al ${isoToDisplay(max)}.`;
    return null;
  };

  const validateAndTrigger = (isoVal: string): boolean => {
    const motivo = motivoInvalida(isoVal);
    if (motivo) avisar(motivo);
    else setAviso(null);
    return !motivo;
  };

  // Una fecha inválida o incompleta no se aplica: el campo vuelve a la que tenía. Antes se cambiaba por
  // `min` o `max`, así que un «Desde» a medio escribir quedaba en silencio en la fecha de hoy.
  const volverAlValor = () => setDisplayValue(isoToDisplay(value));

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const formatted = formatAsDate(e.target.value);
    setDisplayValue(formatted);

    if (formatted.length === 10) {
      const iso = displayToIso(formatted);
      if (iso) {
        if (validateAndTrigger(iso)) onChange(iso);
        else volverAlValor();
      }
    }
  };

  const handleBlur = () => {
    if (!displayValue) {
      // Vaciar el campo es válido: si ya estaba vacío, `value` no cambia y el efecto no limpiaría el aviso.
      setAviso(null);
      onChange("");
      return;
    }
    const iso = displayToIso(displayValue);
    if (!iso || displayValue.length < 10) {
      avisar(`${fieldName}: fecha incompleta.`);
      volverAlValor();
    } else if (!validateAndTrigger(iso)) {
      volverAlValor();
    }
  };

  return (
    <div>
    <div ref={wrapperRef} className={`relative flex items-center ${className}`}>
      <input
        id={id}
        type="text"
        aria-invalid={aviso ? true : undefined}
        aria-describedby={aviso ? idAviso : undefined}
        value={displayValue}
        onChange={handleTextChange}
        onBlur={handleBlur}
        disabled={disabled}
        placeholder="DD/MM/AAAA"
        className={`w-full px-3 py-2 pr-10 border border-gray-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#00828a]/50 ${textClassName} bg-white text-gray-700`}
      />
      <div className="absolute right-2 text-gray-500 p-1 pointer-events-none z-10">
        <Calendar size={15} />
      </div>
      {/*
        La zona activa (y el calendario que abre) vive en un portal a
        `document.body`, no aquí dentro.
        El icono de arriba se queda donde está —no es lo que falla—; lo que
        sí cuelga es el calendario de la librería, que se pinta como hijo
        DIRECTO de esta zona. Dentro de una modal con scroll
        (`overflow-y-auto`), ese hijo quedaba recortado por el borde del
        contenedor sin importar qué dirección (arriba/abajo) se le pidiera:
        "por debajo de la modal y no se ve completo". Sacándolo del árbol de
        la modal escapa del recorte; `posicionActiva` lo deja pintado en el
        mismo sitio exacto de siempre, con coordenadas de ventana.
      */}
      {posicionActiva && !disabled && createPortal(
        <div
          style={{ position: "fixed", top: posicionActiva.top, left: posicionActiva.left, width: 32, height: 32 }}
          className="z-[300] cursor-pointer [&>div]:w-full [&>div]:h-full [&_input]:w-full [&_input]:h-full [&_input]:cursor-pointer [&_input]:opacity-0 [&_input]:absolute [&_input]:inset-0 [&_div.absolute]:right-0 [&_div.absolute]:left-auto"
        >
          <Datepicker
            popoverDirection={popoverDirection ?? direccionAuto}
            // El campo de la librería es `absolute` dentro de la zona activa, así que no ocupa sitio y el
            // calendario se pintaba desde el borde de arriba de la zona: tapaba el propio campo y su fecha.
            // Hacia abajo, `top-full` lo baja al borde inferior; hacia arriba la librería ya pone `bottom-full`.
            popupClassName={(base: string) => ((popoverDirection ?? direccionAuto) === "down" ? `${base} top-full` : base)}
            asSingle={true}
            useRange={false}
            // El calendario no ofrece días fuera del rango (antes `min`/`max` no se le pasaban).
            minDate={min ? dayjs(min.slice(0, 10)).toDate() : undefined}
            maxDate={max ? dayjs(max.slice(0, 10)).toDate() : undefined}
            value={{
              startDate: value || null,
              endDate: value || null,
            } as any}
            onChange={(newValue: any) => {
              if (newValue && newValue.startDate) {
                const formattedDate = dayjs(newValue.startDate).format("YYYY-MM-DD");
                if (validateAndTrigger(formattedDate)) onChange(formattedDate);
              }
            }}
            inputClassName="w-full h-full cursor-pointer"
            toggleClassName="hidden"
          />
        </div>,
        document.body
      )}
    </div>
    {aviso && (
      <p id={idAviso} role="alert" className="mt-1 text-xs font-medium text-red-600 dark:text-red-300">{aviso}</p>
    )}
    </div>
  );
}

export function TicketForm({
  ticket,
  onChange,
  airlines,
  suppliers,
  airports,
  paymentMethods,
  baggage,
  clients,
  mainClient,
  triggerError,
  cotizando = false, allowPastDates = false,
  quoteId,
  lineId,
  lock,
}: TicketFormProps & { mainClient?: ClienteDelFormulario }) {
  const bloqueado = (leg?: FlightLeg) => Boolean(lock && leg?.id && lock.legIds.includes(leg.id));
  const pasajerosBloqueados = Boolean(lock?.passengersLocked);
  // Un id por instancia: con dos servicios iguales en pantalla, un id fijo hacía que el texto del segundo marcara el primero.
  const idIva = useId();
  const { data } = useData();
  const airportOptions = airports.map((a) => ({
    value: a.abbreviation,
    label: `${a.abbreviation} - ${a.name} (${a.location})`,
  }));

  React.useEffect(() => {
    // Cotizando no hay titular que ponerle (spec 007): un pasajero en blanco con
    // `esTitular: true` igual exige su número de reserva al convertir en venta —
    // y aquí todavía no hay ninguna. En una venta real este efecto no cambia nada.
    if (cotizando) return;
    const pax = ticket.passengers || ((ticket as any).passengerInfo ? [{ ...(ticket as any).passengerInfo, esTitular: true, asiento: '', nroReserva: '', nroTiquete: '' }] : []);
    if (pax.length === 0) {
      onChange({
        passengers: [{
          name: mainClient?.name || mainClient ? `${mainClient.firstName} ${mainClient.lastName || ''}`.trim() : '',
          docType: mainClient?.docType || '',
          docNumber: mainClient?.docNumber || '',
          birthDate: mainClient?.birthDate ? mainClient.birthDate.split('T')[0] : '',
          esTitular: true,
          asiento: '',
          nroReserva: '',
          nroTiquete: ''
        }]
      });
    }
  }, [ticket.passengers, (ticket as any).passengerInfo, mainClient, cotizando]);

  // Obtener fecha y hora actual en la zona horaria local para la validación de min
  const minDateTime = allowPastDates ? "" : (() => {
    const now = new Date();
    const tzOffset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - tzOffset).toISOString().slice(0, 16);
  })();

  const validateDateInput = (value: string, fieldName: string): boolean => {
    return true;
  };

  /* ─── Legs ─────────────────────────────────────────────────── */
  // Los tramos en el orden en que los guarda el servidor (spec 012): un asiento se identifica por ese orden.
  const tramosEnOrden: FlightLeg[] = [
    ...(ticket.legs || []), ...(ticket.outboundStops || []),
    ...(ticket.returnLeg ? [ticket.returnLeg] : []), ...(ticket.returnStops || []),
  ];
  const tramosDelTiquete = tramosEnOrden.map((l, k) => (l?.origin && l?.destination ? `${l.origin} → ${l.destination}` : `Tramo ${k + 1}`));
  // Al corregir (spec 045) el asiento sigue a su tramo por `legId`: quitar un tramo anterior no lo corre de sitio.
  const esDelTramo = (a: { tramo: number; legId?: string | null }, k: number) => {
    const id = tramosEnOrden[k]?.id;
    return id && a.legId ? a.legId === id : a.tramo === k + 1;
  };

  const updateLeg = (idx: number, updates: Partial<FlightLeg>) => {
    const next = [...ticket.legs];
    next[idx] = { ...next[idx], ...updates };
    onChange({ legs: next });
  };
  const addLeg = () =>
    onChange({ legs: [...ticket.legs, { origin: "", destination: "", flightNumber: "", seat: "", date: "", arrivalDate: "", airline: "", baggagePlan: "" }] });
  const removeLeg = (idx: number) =>
    onChange({ legs: ticket.legs.filter((_, i) => i !== idx) });

  /* ─── Stops ─────────────────────────────────────────────────── */
  const addStop = (type: "outbound" | "return") => {
    const key = type === "outbound" ? "outboundStops" : "returnStops";
    const currentStops = ticket[key] || [];
    onChange({
      [key]: [
        ...currentStops,
        { origin: "", destination: "", flightNumber: "", seat: "", date: "", arrivalDate: "", airline: "", baggagePlan: "" },
      ],
    });
  };
  const updateStop = (
    type: "outbound" | "return",
    idx: number,
    updates: Partial<FlightLeg>
  ) => {
    const key = type === "outbound" ? "outboundStops" : "returnStops";
    const next = [...(ticket[key] || [])];
    next[idx] = { ...next[idx], ...updates };
    onChange({ [key]: next });
  };
  const removeStop = (type: "outbound" | "return", idx: number) => {
    const key = type === "outbound" ? "outboundStops" : "returnStops";
    onChange({ [key]: (ticket[key] || []).filter((_, i) => i !== idx) });
  };

  /* ─── Helpers ─────────────────────────────────────────────── */
  const setFlightMode = (mode: "one_way" | "round_trip") => {
    onChange({ flightMode: mode, returnLeg: undefined, returnStops: [] });
  };

  const isRoundTrip = ticket.flightMode === "round_trip";

  /* ─── Shared stop-list renderer ─────────────────────────── */
  const renderStopList = ({
    type,
    color = "primary",
  }: {
    type: "outbound" | "return";
    color?: "primary" | "blue";
  }) => {
    const stops = type === "outbound" ? ticket.outboundStops : ticket.returnStops;
    // Ida y vuelta se distinguían por color (marca y azul); ahora las separa su título (spec 064).
    const c = { btn: "border border-gray-border text-slate-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-800", empty: "text-slate-500" };
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            Escalas {type === "outbound" ? "de ida" : "de vuelta"}
          </span>
          <button
            type="button"
            onClick={() => addStop(type)}
            className={`flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-lg transition-colors ${c.btn}`}
          >
            <PlusCircle size={10} /> Añadir escala
          </button>
        </div>
        <div className="space-y-4">
          {(stops || []).map((stop, sIdx) => (
            <div
              key={sIdx}
              className="p-4 rounded-lg border border-gray-border relative"
            >
              <div className="absolute -top-2.5 left-3 bg-white px-2 py-0.5 rounded-full border border-gray-border flex items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Escala #{sIdx + 1}
                </span>
              </div>
              
              {!bloqueado(stop) && <button
                type="button"
                onClick={() => removeStop(type, sIdx)}
                className="absolute -top-2.5 right-3 bg-red-50 text-red-600 border border-red-200 rounded-full p-1 hover:bg-red-100 transition-colors"
                title="Eliminar escala"
              >
                <Trash2 size={11} />
              </button>}

              <fieldset disabled={bloqueado(stop)} className="space-y-3 pt-1 min-w-0">
                {bloqueado(stop) && <AvisoBloqueo />}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <FormField label={<span>Origen <span className="text-red-500">*</span></span>}>
                    <Combobox
                      value={stop.origin || ""}
                      onChange={(val) => updateStop(type, sIdx, { origin: val })}
                      options={airportOptions}
                      placeholder="BOG"
                      className="text-xs"
                    />
                  </FormField>
                  
                  <FormField label={<span>Destino <span className="text-red-500">*</span></span>}>
                    <Combobox
                      value={stop.destination || ""}
                      onChange={(val) => updateStop(type, sIdx, { destination: val })}
                      options={airportOptions}
                      placeholder="MDE"
                      className="text-xs"
                    />
                  </FormField>
                  
                  {!cotizando && (
                  <FormField label={<span>N° vuelo <span className="text-red-500">*</span></span>}>
                    <Input
                      required
                      maxLength={6}
                      value={stop.flightNumber || ""}
                      onChange={(e) => {
                        const cleaned = e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 6);
                        updateStop(type, sIdx, { flightNumber: cleaned });
                      }}
                      placeholder="AV93"
                      className="text-xs"
                    />
                    {stop.flightNumber?.length > 0 && stop.flightNumber.length < 3 && (
                      <p className="text-xs text-amber-500 mt-1 font-medium"><TriangleAlert size={12} aria-hidden="true" className="inline -mt-0.5 mr-1" /> Mínimo 3 caracteres.</p>
                    )}
                  </FormField>
                  )}

                </div>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label="Aerolínea">
                    <Combobox
                      value={stop.airline || ticket.airline || ""}
                      onChange={(val) => updateStop(type, sIdx, { airline: val })}
                      options={airlines.map((a) => ({ value: a.name, label: a.name }))}
                      placeholder="Ej: Avianca"
                    />
                  </FormField>
                  <FormField label="Plan de equipaje">
                    <Combobox
                      value={stop.baggagePlan || ticket.baggagePlan || ""}
                      onChange={(val) => updateStop(type, sIdx, { baggagePlan: val })}
                      options={baggage
                        .filter((b) => !(stop.airline || ticket.airline) || b.airlineName.toLowerCase() === (stop.airline || ticket.airline).toLowerCase())
                        .map((b) => ({
                          value: `${b.airlineName} - ${b.fareType}`,
                          label: `${b.airlineName} - ${b.fareType}`,
                        }))}
                      placeholder="Seleccionar plan..."
                    />
                  </FormField>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <FormField label={<span>Salida <span className="text-red-500">*</span></span>}>
                    <DateTimePicker
                      disabled={bloqueado(stop)}
                      date={stop.date || ""}
              time={stop.time || ""}
                      onChange={(d, t) => updateStop(type, sIdx, { date: d, time: t })}
                      min={minDateTime}
                      triggerError={triggerError}
                      fieldName="Salida de la escala"
                    />
                  </FormField>
                  
                  <FormField label={<span>Llegada <span className="text-red-500">*</span></span>}>
                    <DateTimePicker
                      disabled={bloqueado(stop)}
                      date={stop.arrivalDate || ""}
              time={stop.arrivalTime || ""}
                      onChange={(d, t) => updateStop(type, sIdx, { arrivalDate: d, arrivalTime: t })}
                      min={minDateTime}
                      triggerError={triggerError}
                      fieldName="Llegada de la escala"
                    />
                  </FormField>

                  {!cotizando && (
                  <FormField label="N° tiquete (opcional)">
                    <Input
                      minLength={8}
                      maxLength={16}
                      value={stop.ticketNumber || ""}
                      onChange={(e) => {
                        const cleaned = e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
                        updateStop(type, sIdx, { ticketNumber: cleaned });
                      }}
                      placeholder="Tiquete de escala"
                      className="text-xs"
                    />
                    {stop.ticketNumber && stop.ticketNumber.length > 0 && stop.ticketNumber.length < 8 && (
                      <p className="text-xs text-amber-500 mt-1 font-medium">
                        <TriangleAlert size={12} aria-hidden="true" className="inline -mt-0.5 mr-1" /> Mínimo 8 caracteres.
                      </p>
                    )}
                  </FormField>
                  )}
                </div>
              </fieldset>
            </div>
          ))}
          {(stops || []).length === 0 && (
            <p className={`text-xs italic col-span-full text-center py-1 ${c.empty}`}>
              No hay escalas registradas.
            </p>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <datalist id="cities-list-ticket">
        {airports?.map((a) => <option key={a.abbreviation} value={a.abbreviation} />)}
      </datalist>

      {/* ── Información General ─────────────────────────────── */}
      <div className="bg-white p-4 rounded-xl border border-gray-border">
        <SectionHeading as="h4">Información general del vuelo</SectionHeading>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FormField label="Aerolínea principal" required>
            <Combobox
              value={ticket.airline || ""}
              onChange={(val) => onChange({ airline: val })}
              options={airlines.map((a) => ({ value: a.name, label: a.name }))}
              placeholder="Ej: Avianca"
            />
          </FormField>
        </div>
      </div>

      {/* ── Modo de Vuelo ─────────────────────────────────────── */}
      <div className="bg-white p-4 rounded-xl border border-gray-border">
        <SectionHeading as="h4">Tipo de trayecto</SectionHeading>
        <div className="grid grid-cols-2 gap-3 mb-4">
          {FLIGHT_MODE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = ticket.flightMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFlightMode(tab.id)}
                aria-pressed={active}
                className={`flex items-center gap-3 p-3 rounded-lg border transition-colors duration-150 text-left ${
                  active
                    ? "border-highlight bg-highlight-soft"
                    : "border-gray-border hover:border-slate-400 bg-white"
                }`}
              >
                <Icon size={18} aria-hidden="true" className={`shrink-0 ${active ? "text-highlight-ink" : "text-slate-500 dark:text-slate-400"}`} />
                <div>
                  <p className={`text-sm font-semibold ${active ? "text-highlight-ink" : "text-gray-700"}`}>{tab.label}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{tab.description}</p>
                </div>
              </button>
            );
          })}
        </div>

        {/* ── Tipo de Paradas (Ida) ── */}
        <div className="mb-4">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">Paradas de ida</p>
          <div className="flex gap-2">
            {STOP_TYPE_PILLS.map((pill) => (
              <button
                key={String(pill.id)}
                type="button"
                onClick={() => onChange({ hasStops: pill.id })}
                aria-pressed={ticket.hasStops === pill.id}
                className={`flex-1 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                  ticket.hasStops === pill.id
                    ? "border-highlight bg-highlight-soft text-highlight-ink"
                    : "border-gray-border text-slate-600 dark:text-slate-300 hover:border-slate-400"
                }`}
              >
                {pill.label}
                <span className="block text-xs font-normal mt-0.5">{pill.desc}</span>
              </button>
            ))}
          </div>
        </div>

        {/* ── Tipo de Paradas (Vuelta) ── */}
        {isRoundTrip && (
          <div className="mb-4">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">Paradas de vuelta</p>
            <div className="flex gap-2">
              {STOP_TYPE_PILLS.map((pill) => (
                <button
                  key={String(pill.id)}
                  type="button"
                  onClick={() => onChange({ returnHasStops: pill.id })}
                  aria-pressed={ticket.returnHasStops === pill.id}
                className={`flex-1 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                    ticket.returnHasStops === pill.id
                      ? "border-highlight bg-highlight-soft text-highlight-ink"
                      : "border-gray-border text-slate-600 dark:text-slate-300 hover:border-slate-400"
                  }`}
                >
                  {pill.label}
                  <span className="block text-xs font-normal mt-0.5">{pill.desc}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ── Tramos de Ida ──────────────────────────────────────── */}
      <div className="bg-white p-4 rounded-xl border border-gray-border">
        <div className="flex items-center justify-between mb-4">
          <SectionHeading as="h4" className="!mb-0">Trayecto de ida</SectionHeading>
          <button
            type="button"
            onClick={addLeg}
            className="flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-gray-border hover:bg-gray-100 dark:hover:bg-slate-800 px-2.5 py-1.5 rounded-lg transition-colors"
          >
            <PlusCircle size={12} /> Añadir tramo
          </button>
        </div>
        <div className="space-y-4">
          {ticket.legs.map((leg, idx) => (
            <div key={idx} className="p-4 rounded-lg border border-gray-border relative">
              <div className="absolute -top-2.5 left-3 bg-white px-2 py-0.5 rounded-full border border-gray-border flex items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Tramo #{idx + 1}</span>
              </div>
              {ticket.legs.length > 1 && !bloqueado(leg) && (
                <button
                  type="button"
                  onClick={() => removeLeg(idx)}
                  className="absolute -top-2.5 right-3 bg-red-50 text-red-600 border border-red-200 rounded-full p-1 hover:bg-red-100 transition-colors"
                  title="Eliminar tramo"
                >
                  <Trash2 size={11} />
                </button>
              )}
              <fieldset disabled={bloqueado(leg)} className="space-y-3 pt-1 min-w-0">
                {bloqueado(leg) && <AvisoBloqueo />}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <FormField label={<span>Origen <span className="text-red-500">*</span></span>}>
                    <Combobox
                      value={leg.origin || ""}
                      onChange={(val) => updateLeg(idx, { origin: val })}
                      options={airportOptions}
                      placeholder="BOG"
                      className="text-xs"
                    />
                  </FormField>
                  <FormField label={<span>Destino <span className="text-red-500">*</span></span>}>
                    <Combobox
                      value={leg.destination || ""}
                      onChange={(val) => updateLeg(idx, { destination: val })}
                      options={airportOptions}
                      placeholder="MDE"
                      className="text-xs"
                    />
                  </FormField>
                  {!cotizando && (
                  <FormField label={<span>N° vuelo <span className="text-red-500">*</span></span>}>
                    <Input
                      required
                      maxLength={6}
                      value={leg.flightNumber || ""}
                      onChange={(e) => {
                        const cleaned = e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 6);
                        updateLeg(idx, { flightNumber: cleaned });
                      }}
                      placeholder="AV93"
                      className="text-xs"
                    />
                    {leg.flightNumber?.length > 0 && leg.flightNumber.length < 3 && (
                      <p className="text-xs text-amber-500 mt-1 font-medium"><TriangleAlert size={12} aria-hidden="true" className="inline -mt-0.5 mr-1" /> Mínimo 3 caracteres.</p>
                    )}
                  </FormField>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label="Aerolínea">
                    <Combobox
                      value={leg.airline || ticket.airline || ""}
                      onChange={(val) => updateLeg(idx, { airline: val })}
                      options={airlines.map((a) => ({ value: a.name, label: a.name }))}
                      placeholder="Ej: Avianca"
                    />
                  </FormField>
                  <FormField label="Plan de equipaje">
                    <Combobox
                      value={leg.baggagePlan || ticket.baggagePlan || ""}
                      onChange={(val) => updateLeg(idx, { baggagePlan: val })}
                      options={baggage
                        .filter((b) => !(leg.airline || ticket.airline) || b.airlineName.toLowerCase() === (leg.airline || ticket.airline).toLowerCase())
                        .map((b) => ({
                          value: `${b.airlineName} - ${b.fareType}`,
                          label: `${b.airlineName} - ${b.fareType}`,
                        }))}
                      placeholder="Seleccionar plan..."
                    />
                  </FormField>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label={<span>Fecha y hora salida <span className="text-red-500">*</span></span>}>
                    <DateTimePicker
                      disabled={bloqueado(leg)}
                      date={leg.date || ""}
              time={leg.time || ""}
                      onChange={(d, t) => updateLeg(idx, { date: d, time: t })}
                      min={minDateTime}
                      triggerError={triggerError}
                      fieldName="Salida"
                    />
                  </FormField>
                  <FormField label={<span>Fecha y hora llegada <span className="text-red-500">*</span></span>}>
                    <DateTimePicker
                      disabled={bloqueado(leg)}
                      date={leg.arrivalDate || ""}
              time={leg.arrivalTime || ""}
                      onChange={(d, t) => updateLeg(idx, { arrivalDate: d, arrivalTime: t })}
                      min={minDateTime}
                      triggerError={triggerError}
                      fieldName="Llegada"
                    />
                  </FormField>
                </div>
              </fieldset>
            </div>
          ))}
        </div>

        {/* ── Escalas de Ida ── */}
        {ticket.hasStops && (
          <div className="mt-4">
            {renderStopList({ type: "outbound", color: "primary" })}
          </div>
        )}
      </div>

      {/* ── Tramo de Vuelta ────────────────────────────────────── */}
      {isRoundTrip && (
        <div className="bg-white p-4 rounded-xl border border-gray-border">
          <SectionHeading as="h4">Trayecto de vuelta</SectionHeading>
          <div className="p-4 rounded-lg border border-gray-border relative">
            <div className="absolute -top-2.5 left-3 bg-white px-2 py-0.5 rounded-full border border-gray-border flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Retorno</span>
            </div>
            <fieldset disabled={bloqueado(ticket.returnLeg)} className="space-y-3 pt-1 min-w-0">
                {bloqueado(ticket.returnLeg) && <AvisoBloqueo />}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <FormField label={<span>Origen <span className="text-red-500">*</span></span>}>
                  <Combobox
                    value={ticket.returnLeg?.origin || ""}
                    onChange={(val) => onChange({ returnLeg: { ...(ticket.returnLeg || { origin: "", destination: "", flightNumber: "", seat: "", date: "", arrivalDate: "", airline: "", baggagePlan: "" }), origin: val } })}
                    options={airportOptions}
                    placeholder="MDE"
                    className="text-xs"
                  />
                </FormField>
                <FormField label={<span>Destino <span className="text-red-500">*</span></span>}>
                  <Combobox
                    value={ticket.returnLeg?.destination || ""}
                    onChange={(val) => onChange({ returnLeg: { ...(ticket.returnLeg || { origin: "", destination: "", flightNumber: "", seat: "", date: "", arrivalDate: "", airline: "", baggagePlan: "" }), destination: val } })}
                    options={airportOptions}
                    placeholder="BOG"
                    className="text-xs"
                  />
                </FormField>
                {!cotizando && (
                <FormField label={<span>N° vuelo <span className="text-red-500">*</span></span>}>
                  <Input
                    required
                    maxLength={6}
                    value={ticket.returnLeg?.flightNumber || ""}
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 6);
                      onChange({ returnLeg: { ...(ticket.returnLeg || { origin: "", destination: "", flightNumber: "", seat: "", date: "", arrivalDate: "", airline: "", baggagePlan: "" }), flightNumber: cleaned } });
                    }}
                    placeholder="AV94"
                    className="text-xs"
                  />
                </FormField>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Aerolínea">
                  <Combobox
                    value={ticket.returnLeg?.airline || ticket.airline || ""}
                    onChange={(val) => onChange({ returnLeg: { ...(ticket.returnLeg || { origin: "", destination: "", flightNumber: "", seat: "", date: "", arrivalDate: "", airline: "", baggagePlan: "" }), airline: val } })}
                    options={airlines.map((a) => ({ value: a.name, label: a.name }))}
                    placeholder="Ej: Avianca"
                  />
                </FormField>
                <FormField label="Plan de equipaje">
                  <Combobox
                    value={ticket.returnLeg?.baggagePlan || ticket.baggagePlan || ""}
                    onChange={(val) => onChange({ returnLeg: { ...(ticket.returnLeg || { origin: "", destination: "", flightNumber: "", seat: "", date: "", arrivalDate: "", airline: "", baggagePlan: "" }), baggagePlan: val } })}
                    options={baggage
                      .filter((b) => !(ticket.returnLeg?.airline || ticket.airline) || b.airlineName.toLowerCase() === (ticket.returnLeg?.airline || ticket.airline).toLowerCase())
                      .map((b) => ({
                        value: `${b.airlineName} - ${b.fareType}`,
                        label: `${b.airlineName} - ${b.fareType}`,
                      }))}
                    placeholder="Seleccionar plan..."
                  />
                </FormField>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label={<span>Fecha y hora salida <span className="text-red-500">*</span></span>}>
                  <DateTimePicker
                    disabled={bloqueado(ticket.returnLeg)}
                    date={ticket.returnLeg?.date || ""}
                    time={ticket.returnLeg?.time || ""}
                    onChange={(d, t) => onChange({ returnLeg: { ...(ticket.returnLeg || { origin: "", destination: "", flightNumber: "", seat: "", date: "", arrivalDate: "", airline: "", baggagePlan: "" }), date: d, time: t } })}
                    min={minDateTime}
                    triggerError={triggerError}
                    fieldName="Salida vuelta"
                  />
                </FormField>
                <FormField label={<span>Fecha y hora llegada <span className="text-red-500">*</span></span>}>
                  <DateTimePicker
                    disabled={bloqueado(ticket.returnLeg)}
                    date={ticket.returnLeg?.arrivalDate || ""}
                    time={ticket.returnLeg?.arrivalTime || ""}
                    onChange={(d, t) => onChange({ returnLeg: { ...(ticket.returnLeg || { origin: "", destination: "", flightNumber: "", seat: "", date: "", arrivalDate: "", airline: "", baggagePlan: "" }), arrivalDate: d, arrivalTime: t } })}
                    min={minDateTime}
                    triggerError={triggerError}
                    fieldName="Llegada vuelta"
                  />
                </FormField>
              </div>
            </fieldset>
          </div>

          {/* ── Escalas de Vuelta ── */}
          {ticket.returnHasStops && (
            <div className="mt-4">
              {renderStopList({ type: "return", color: "blue" })}
            </div>
          )}
        </div>
      )}
        
      {/* ── Información de Pasajeros ─────────────────────────── */}
      {!cotizando && (
      <div className="bg-white p-4 rounded-xl border border-gray-border">
        <div className="flex items-center justify-between mb-4">
          <SectionHeading as="h4" className="!mb-0">Información de pasajeros</SectionHeading>
          {!pasajerosBloqueados && <button
            type="button"
            onClick={() => {
              const currentPax = ticket.passengers || [];
              onChange({
                passengers: [...currentPax, { name: "", docType: "", docNumber: "", birthDate: "", esTitular: currentPax.length === 0, asiento: "", nroReserva: "", nroTiquete: "" }],
              });
            }}
            className="flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-gray-border hover:bg-gray-100 dark:hover:bg-slate-800 px-2.5 py-1.5 rounded-lg transition-colors"
          >
            <PlusCircle size={12} /> Añadir pasajero
          </button>}
        </div>
        <div className="space-y-4">
          {(ticket.passengers || []).map((pax, pIdx: number) => (
            <div key={pIdx} className="p-4 rounded-lg border border-gray-border relative">
              <div className="absolute -top-2.5 left-3 bg-white px-2 py-0.5 rounded-full border border-gray-border flex items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Pasajero #{pIdx + 1}
                </span>
                {pax.esTitular && (
                  <span className="text-xs bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded-full font-bold">Titular</span>
                )}
              </div>
              {(ticket.passengers || []).length > 1 && !pasajerosBloqueados && (
                <button
                  type="button"
                  onClick={() => {
                    const newPax = (ticket.passengers || []).filter((_, i: number) => i !== pIdx);
                    if (pax.esTitular && newPax.length > 0) newPax[0].esTitular = true;
                    onChange({ passengers: newPax });
                  }}
                  className="absolute -top-2.5 right-3 bg-red-50 text-red-600 border border-red-200 rounded-full p-1 hover:bg-red-100 transition-colors"
                  title="Eliminar pasajero"
                >
                  <Trash2 size={11} />
                </button>
              )}
              <div className="space-y-3 pt-2">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <FormField label={<span>Nombre completo <span className="text-red-500">*</span></span>}>
                    <Combobox
                      value={pax.name || ""}
                      onChange={(val) => {
                        const cl = clients.find((c) => c.name === val || `${c.firstName} ${c.lastName || ''}`.trim() === val);
                        const updatedPax = [...(ticket.passengers || [])];
                        updatedPax[pIdx] = {
                          ...updatedPax[pIdx],
                          name: val,
                          ...(cl ? { docType: cl.docType || "", docNumber: cl.docNumber || "", birthDate: cl.birthDate ? cl.birthDate.split("T")[0] : "" } : {}),
                        };
                        onChange({ passengers: updatedPax });
                      }}
                      options={(clients || [])
                        .filter((c) => c.name || c.firstName)
                        .map((c) => ({
                          value: c.name || `${c.firstName} ${c.lastName || ''}`.trim(),
                          label: c.name || `${c.firstName} ${c.lastName || ''}`.trim(),
                        }))
                        .filter(opt => {
                          if (opt.value === pax.name) return true;
                          const titularName = (ticket.passengers || []).find((p) => p.esTitular)?.name;
                          if (!pax.esTitular && titularName && opt.value === titularName) return false;
                          return true;
                        })
                      }
                      placeholder="Nombre del pasajero"
                    />
                  </FormField>
                  <FormField label="Tipo de documento">
                    <Combobox
                      value={pax.docType || ""}
                      onChange={(val) => {
                        const updatedPax = [...(ticket.passengers || [])];
                        updatedPax[pIdx] = { ...updatedPax[pIdx], docType: val, docNumber: "" };
                        onChange({ passengers: updatedPax });
                      }}
                      options={(data?.config?.documentTypes || []).map((d) => ({
                        value: d.abbreviation || d.name,
                        label: d.name || d.abbreviation,
                      }))}
                      placeholder="Seleccionar..."
                    />
                  </FormField>
                  <FormField label="Número de documento">
                    <Input
                      value={pax.docNumber || ""}
                      onChange={(e) => {
                        let cleaned = e.target.value;
                        if (pax.docType === "CC" || pax.docType === "TI") {
                          cleaned = cleaned.replace(/[^0-9]/g, "");
                        } else {
                          cleaned = cleaned.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
                        }
                        const updatedPax = [...(ticket.passengers || [])];
                        updatedPax[pIdx] = { ...updatedPax[pIdx], docNumber: cleaned };
                        onChange({ passengers: updatedPax });
                      }}
                      placeholder="Número de documento"
                      maxLength={20}
                    />
                  </FormField>
                </div>
                <div className={`grid grid-cols-2 ${pax.esTitular ? 'sm:grid-cols-3' : 'sm:grid-cols-4'} gap-3`}>
                  <FormField label="Fecha de nacimiento">
                    <DatePicker
                      value={pax.birthDate || ""}
                      onChange={(val) => {
                        const updatedPax = [...(ticket.passengers || [])];
                        updatedPax[pIdx] = { ...updatedPax[pIdx], birthDate: val };
                        onChange({ passengers: updatedPax });
                      }}
                      max={new Date().toISOString().split("T")[0]}
                      triggerError={triggerError}
                      fieldName="Fecha de nacimiento"
                    />
                  </FormField>
                  
                  <FormField
                    label={pax.esTitular ? <span>N° reserva (PNR) <span className="text-red-500">*</span></span> : "N° Reserva (PNR)"}
                    error={pax.nroReserva && pax.nroReserva.trim().length > 0 && pax.nroReserva.trim().length < 3 ? "Debe tener entre 3 y 8 caracteres" : undefined}
                  >
                    <Input
                      value={pax.nroReserva || ""}
                      onChange={(e) => {
                        const updatedPax = [...(ticket.passengers || [])];
                        updatedPax[pIdx] = { ...updatedPax[pIdx], nroReserva: e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase() };
                        onChange({ passengers: updatedPax });
                      }}
                      placeholder={pax.esTitular ? "Ej: AB12CD" : "Igual al titular"}
                      maxLength={8}
                    />
                  </FormField>

                  <FormField 
                    label={pax.esTitular ? <span>N° tiquete <span className="text-red-500">*</span></span> : "N° Tiquete (Opcional)"}
                    error={
                      pax.nroTiquete && pax.nroTiquete.trim().length > 0 && (pax.nroTiquete.trim().length < 8 || pax.nroTiquete.trim().length > 16)
                        ? "Debe tener entre 8 y 16 caracteres"
                        : undefined
                    }
                  >
                    <Input
                      value={pax.nroTiquete || ""}
                      onChange={(e) => {
                        const updatedPax = [...(ticket.passengers || [])];
                        updatedPax[pIdx] = { ...updatedPax[pIdx], nroTiquete: e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase() };
                        onChange({ passengers: updatedPax });
                      }}
                      placeholder="Número tiquete"
                      maxLength={16}
                    />
                  </FormField>
                  
                </div>
                {tramosDelTiquete.length > 0 && (
                  <fieldset className="mt-3">
                    <legend className="mb-1 text-xs font-semibold text-gray-500 dark:text-slate-400">Asientos</legend>
                    <div className="flex flex-wrap gap-2">
                      {tramosDelTiquete.map((ruta, k) => (
                        <label key={k} className="flex flex-col gap-1 text-xs text-gray-500 dark:text-slate-400">
                          {ruta}
                          <Input
                            className="w-24 text-xs"
                            maxLength={4}
                            placeholder="12A"
                            aria-label={`Asiento de ${pax.name || `pasajero ${pIdx + 1}`} en ${ruta}`}
                            value={(pax.asientos || []).find(a => esDelTramo(a, k))?.asiento || ""}
                            disabled={bloqueado(tramosEnOrden[k])}
                            onChange={(e) => {
                              const asiento = e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 4);
                              const otros = (pax.asientos || []).filter(a => !esDelTramo(a, k));
                              const legId = tramosEnOrden[k]?.id;
                              const nuevo = legId ? { tramo: k + 1, asiento, legId } : { tramo: k + 1, asiento };
                              const updatedPax = [...(ticket.passengers || [])];
                              updatedPax[pIdx] = { ...updatedPax[pIdx], asientos: asiento ? [...otros, nuevo] : otros };
                              onChange({ passengers: updatedPax });
                            }}
                          />
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}
                {!pax.esTitular && (
                  <button
                    type="button"
                    onClick={() => {
                      const updatedPax = (ticket.passengers || []).map((p, i: number) => ({
                        ...p,
                        esTitular: i === pIdx,
                      }));
                      onChange({ passengers: updatedPax });
                    }}
                    className="text-xs text-violet-600 hover:text-violet-800 font-medium underline"
                  >
                    Marcar como titular
                  </button>
                )}
              </div>
            </div>
          ))}
          {(ticket.passengers || []).length === 0 && (
            <p className="text-xs italic text-gray-500 text-center py-2">No hay pasajeros registrados.</p>
          )}
        </div>
      </div>
      )}

      {/* ── Detalles Financieros ──────────────────────────────── */}
      <div className="bg-white p-4 rounded-xl border border-gray-border">
        <SectionHeading as="h4">Detalles financieros</SectionHeading>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {!cotizando && (
          <FormField label="Proveedor" required>
            <Combobox
              value={ticket.supplier || ""}
              onChange={(val) => onChange({ supplier: val })}
              options={suppliers.map((s) => ({ value: s.name, label: s.name }))}
              placeholder="Ej: Viajes Éxito"
            />
          </FormField>
          )}
          <FormField label="Valor pagado al proveedor">
            <CurrencyInput
              required
              value={ticket.supplierCost === 0 ? "" : ticket.supplierCost}
              onChange={(val) => onChange({ supplierCost: val === "" ? 0 : Number(val) })}
            />
          </FormField>
          <FormField label="Ganancia">
            <CurrencyInput
              required
              value={ticket.ta === 0 ? "" : ticket.ta}
              onChange={(val) => onChange({ ta: val === "" ? 0 : Number(val) })}
            />
          </FormField>
          {!cotizando && (
          <FormField label="Pagado al proveedor con">
            <Combobox
              value={ticket.supplierPaymentMethod || ""}
              onChange={(val) => onChange({ supplierPaymentMethod: val })}
              options={paymentSourceOptions(paymentMethods, ticket.supplierPaymentMethod)}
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
            checked={ticket.incluyeIva !== false}
            onChange={(e) => onChange({ incluyeIva: e.target.checked })}
            className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary"
          />
          <label htmlFor={idIva} className="text-sm font-medium text-gray-700 dark:text-slate-300">
            Este servicio lleva IVA (19% sobre la ganancia)
            {ticket.incluyeIva !== false && (ticket.ta || 0) > 0 && ` — $${calcularIva(Number(ticket.ta) || 0).toLocaleString('es-CO', { minimumFractionDigits: 0 })}`}
          </label>
        </div>
      </div>

      {cotizando && (
        <ImagesField
          images={ticket.images}
          quoteId={quoteId}
          lineId={lineId}
          onChange={(images) => onChange({ images })}
          onError={triggerError}
        />
      )}
    </div>
  );
}
