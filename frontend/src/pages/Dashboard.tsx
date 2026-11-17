import { useState, useEffect, useRef, useCallback, memo } from "react";
import { SKELETON } from '../components/ui/Skeleton';
import {
  AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer,
} from "recharts";
import Datepicker from "react-tailwindcss-datepicker";
import { Plane, BedDouble, ShieldCheck, Package } from "lucide-react";
import { formatCurrency } from "../utils/formatters";
import {
  RANGE_STORAGE_KEY, LEGACY_RANGE_STORAGE_KEY, chooseRange, loadSelection, presetFromLabel, presetShortcuts,
  refreshSelection, serializeSelection, toDay, type PresetKey, type RangeSelection,
} from "../utils/dashboardRange";
import { useData } from "../context/DataContext";
import { useDashboardStats } from "../hooks/useDashboardStats";
import { AttentionPanel } from "../components/dashboard/AttentionPanel";
import { CreditBreakdownModal } from "../components/dashboard/CreditBreakdownModal";
import { IvaBreakdownModal } from "../components/dashboard/IvaBreakdownModal";
import * as api from "../api";
import { AttentionSummary } from "../types";

/**
 * Dashboard.
 *
 * La jerarquía dice qué importa: primero el dinero (lo que entró y lo que falta
 * por cobrar), luego los contadores operativos en una tira compacta, luego las
 * dos gráficas y al final lo que requiere acción.
 *
 * Antes eran ocho tarjetas KPI del mismo tamaño y el mismo peso —con lo que
 * ninguna mandaba—, un encabezado "premium" de `text-4xl font-black` sobre
 * destellos de degradado, y `font-black` dieciséis veces en el archivo. Las
 * métricas son las mismas; lo que cambia es cuál grita.
 */

const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

/** Colores de la cartera: pagado, abonado, pendiente. */
const CARTERA_COLORS = ["#16a34a", "var(--color-accent)", "var(--color-highlight)"];

// ── Piezas ──────────────────────────────────────────────────────────────────

/**
 * Cifra de titular. Dos por dashboard y nada más: si todo va grande, nada va
 * grande. `tabular-nums` para poder comparar entre periodos.
 */
const Titular = memo(function Titular({
  etiqueta, valor, apoyo, acento, cargando, onDetalle, detalleTexto,
}: {
  etiqueta: string; valor: number; apoyo: string; acento?: boolean; cargando: boolean;
  /** Si se pasa, la cifra abre su detalle. */
  onDetalle?: () => void; detalleTexto?: string;
}) {
  // La cifra es el disparador, y es un botón de verdad: se llega con el teclado
  // y se anuncia como lo que hace. Un `onClick` en el div no hace ni una cosa
  // ni la otra.
  const Cifra = onDetalle ? "button" : "p";
  return (
    <div className="min-w-0">
      <p className="text-sm text-accent dark:text-slate-400">{etiqueta}</p>
      {cargando ? (
        <div className={`${SKELETON} h-9 w-48 max-w-full mt-1.5`} />
      ) : (
        <Cifra
          {...(onDetalle
            ? { type: "button" as const, onClick: onDetalle, "aria-label": `${etiqueta}: ${formatCurrency(valor)}. ${detalleTexto || "Ver detalle"}` }
            : {})}
          className={`block font-heading text-[2.125rem] leading-none font-bold tabular-nums mt-1.5 text-left ${
            acento ? "text-highlight" : "text-primary dark:text-white"
          } ${onDetalle ? "rounded underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-highlight/50" : ""}`}
        >
          {formatCurrency(valor)}
        </Cifra>
      )}
      <p className="text-xs text-accent dark:text-slate-400 mt-2">
        {apoyo}
        {onDetalle && detalleTexto && !cargando && (
          <>
            {" · "}
            <button
              type="button"
              onClick={onDetalle}
              className="font-semibold text-highlight-ink underline-offset-2 hover:underline dark:text-highlight"
            >
              {detalleTexto}
            </button>
          </>
        )}
      </p>
    </div>
  );
});

/**
 * Contadores operativos. Antes eran cuatro tarjetas del mismo tamaño que las
 * financieras, lo que les daba un peso que no tienen: son apoyo, no titular.
 */
const Contador = memo(function Contador({
  Icono, etiqueta, valor, cargando,
}: { Icono: typeof Plane; etiqueta: string; valor: number; cargando: boolean }) {
  return (
    <div className="flex items-center gap-3 min-w-0">
      <Icono size={16} className="shrink-0 text-accent dark:text-slate-500" />
      <span className="text-sm text-accent dark:text-slate-400 truncate">{etiqueta}</span>
      {cargando ? (
        <span className={`${SKELETON} h-4 w-8`} />
      ) : (
        <span className="font-semibold text-primary dark:text-white tabular-nums ml-auto">{valor}</span>
      )}
    </div>
  );
});

const Panel = ({ titulo, children, className = "" }: { titulo: string; children: React.ReactNode; className?: string }) => (
  <section className={`bg-[#ffffff] dark:bg-[#131524] border border-gray-border dark:border-slate-800 rounded-2xl ${className}`}>
    <h2 className="font-heading text-sm font-semibold text-primary dark:text-white px-5 py-4 border-b border-gray-border dark:border-slate-800">
      {titulo}
    </h2>
    <div className="p-5">{children}</div>
  </section>
);

// ── La página ───────────────────────────────────────────────────────────────

export default function Dashboard() {
  const { dashboardData, dashboardLoading, fetchDashboard } = useData();
  const stats = useDashboardStats();

  // El rango y su intención (`utils/dashboardRange.ts`): un atajo se recalcula con la fecha de hoy, un rango
  // a mano queda fijo. Lo guardado con el formato anterior (solo fechas) se descarta una vez.
  const [selection, setSelection] = useState<RangeSelection>(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(RANGE_STORAGE_KEY);
      localStorage.removeItem(LEGACY_RANGE_STORAGE_KEY);
    } catch { /* sin almacenamiento se abre en el mes en curso */ }
    return loadSelection(stored);
  });
  const dateRange = selection.range;

  // El atajo pulsado en el selector. El clic se escucha en fase de captura, antes de que el atajo llame a
  // `onChange` (lo hace en el mismo clic); cualquier otro clic lo deja en `null`.
  const atajoPulsado = useRef<PresetKey | null>(null);

  /** Solo aquí se decide y se guarda la intención: cuando el usuario elige en el selector. */
  const elegirRango = (value: { startDate?: unknown; endDate?: unknown } | null) => {
    const next = chooseRange(value, atajoPulsado.current);
    atajoPulsado.current = null;
    setSelection(next);
    try {
      const stored = serializeSelection(next);
      if (stored) localStorage.setItem(RANGE_STORAGE_KEY, stored);
      else localStorage.removeItem(RANGE_STORAGE_KEY);
    } catch { /* sin almacenamiento solo se pierde recordar el rango */ }
  };

  const [desgloseAbierto, setDesgloseAbierto] = useState(false);
  const [ivaAbierto, setIvaAbierto] = useState(false);
  const [iva, setIva] = useState<{ total: number } | null>(null);
  const [atencion, setAtencion] = useState<AttentionSummary | null>(null);
  const [atencionCargando, setAtencionCargando] = useState(true);
  const primeraCarga = useRef(true);

  /** Los parámetros de fecha, derivados del rango elegido. */
  const paramsDeFecha = useCallback(() => {
    const params: Record<string, unknown> = {};
    // El servidor espera días AAAA-MM-DD de Bogotá (ambos incluidos): se envía el día elegido
    // tal cual, sin pasar por instantes ni por la zona del navegador.
    const desde = toDay(dateRange?.startDate);
    if (desde) params.dateFrom = desde;
    const hasta = toDay(dateRange?.endDate);
    if (hasta) params.dateTo = hasta;
    return params;
  }, [dateRange]);

  useEffect(() => {
    // En la primera carga con caché ya pintada, el refresco va en segundo plano
    // para no vaciar la pantalla.
    fetchDashboard(paramsDeFecha(), primeraCarga.current && dashboardData !== null);
    primeraCarga.current = false;

    const t = setInterval(() => {
      // Con un atajo, si cambió el día o el mes con la pestaña abierta, su rango pasa al de hoy (el
      // cambio vuelve a correr este efecto y pide los datos).
      const actual = refreshSelection(selection);
      if (actual) {
        setSelection(actual);
        return;
      }
      fetchDashboard(paramsDeFecha(), true);
    }, 300_000);
    return () => clearInterval(t);
    // `dashboardData` fuera de las dependencias a propósito: solo se consulta
    // para decidir si el primer refresco es en segundo plano, y ponerlo aquí
    // provocaría un bucle (el fetch lo cambia).
  }, [selection, fetchDashboard, paramsDeFecha]);

  /**
   * `attention` va en su propia petición, no dentro del dashboard.
   *
   * No depende del rango de fechas —un crédito vencido lo está hoy, mire uno el
   * mes que mire— así que meterlo en /stats/dashboard obligaría a recalcularlo
   * en cada cambio de filtro sin que su respuesta cambie.
   */
  useEffect(() => {
    let vivo = true;
    setAtencionCargando(true);
    api.getAttention()
      .then(d => { if (vivo) setAtencion(d); })
      .catch(() => { if (vivo) setAtencion(null); })
      .finally(() => { if (vivo) setAtencionCargando(false); });
    return () => { vivo = false; };
  }, []);

  /**
   * El IVA sigue el mismo rango que la pantalla. Pide una sola fila: lo que
   * importa son los totales de `meta`, que cubren el rango entero.
   */
  useEffect(() => {
    let vivo = true;
    api.getIva({ ...paramsDeFecha(), page: 1, perPage: 1 })
      .then(r => { if (vivo) setIva({ total: r.meta.totals.iva }); })
      .catch(() => { if (vivo) setIva(null); });
    return () => { vivo = false; };
  }, [dateRange, paramsDeFecha]);

  const cargando = dashboardLoading && !dashboardData;

  const tendencia = stats.yearlyTrendData;
  const anioActual = new Date().getFullYear();

  return (
    <div className="space-y-6 pb-8">

      {/* ── Titular: qué entró y qué falta por cobrar ─────────────────── */}
      <section className="bg-[#ffffff] dark:bg-[#131524] border border-gray-border dark:border-slate-800 rounded-2xl px-5 sm:px-6 py-6">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="flex flex-wrap gap-x-12 gap-y-6">
            <Titular
              etiqueta="Ingresado en el periodo"
              valor={stats.totalIngresos}
              apoyo={`${stats.totalOperaciones} ${stats.totalOperaciones === 1 ? "operación" : "operaciones"}`}
              cargando={cargando}
            />
            {/* El acento marca lo que pide atención, no decora. */}
            <Titular
              etiqueta="Por cobrar"
              valor={stats.totalPendiente}
              apoyo={`${stats.PendienteCount} ${stats.PendienteCount === 1 ? "venta a crédito" : "ventas a crédito"}`}
              acento
              cargando={cargando}
              onDetalle={() => setDesgloseAbierto(true)}
              detalleTexto="ver de quién es"
            />
          </div>

          <div
            className="w-full sm:w-72 shrink-0"
            onClickCapture={(e) => {
              atajoPulsado.current = presetFromLabel((e.target as HTMLElement).closest("li")?.textContent);
            }}
          >
            <Datepicker
              value={dateRange ?? { startDate: null, endDate: null }}
              onChange={elegirRango}
              showShortcuts
              configs={{ shortcuts: presetShortcuts() }}
              primaryColor="teal"
              displayFormat="DD/MM/YYYY"
              inputClassName="w-full text-sm rounded-lg border border-gray-border dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-primary dark:text-white focus:outline-none focus:ring-2 focus:ring-highlight/40"
            />
          </div>
        </div>

        {/* Costos y clientes: cifras de contexto, no titulares. */}
        <dl className="grid grid-cols-2 sm:grid-cols-5 gap-x-8 gap-y-4 mt-7 pt-6 border-t border-gray-border dark:border-slate-800">
          <div>
            <dt className="text-xs text-accent dark:text-slate-400">Costos de proveedor</dt>
            <dd className="text-base font-semibold text-primary dark:text-white tabular-nums">{formatCurrency(stats.totalProveedores)}</dd>
          </div>
          <div>
            <dt className="text-xs text-accent dark:text-slate-400">IVA del periodo</dt>
            <dd className="text-base font-semibold tabular-nums">
              <button
                type="button"
                onClick={() => setIvaAbierto(true)}
                disabled={!iva}
                aria-label={iva ? `IVA del periodo: ${formatCurrency(iva.total)}. Ver las ventas` : 'IVA del periodo'}
                className="rounded text-amber-600 underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-highlight/50 disabled:cursor-default disabled:no-underline dark:text-amber-400"
              >
                {iva ? formatCurrency(iva.total) : '—'}
              </button>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-accent dark:text-slate-400">Proveedores activos</dt>
            <dd className="text-base font-semibold text-primary dark:text-white tabular-nums">{stats.supplierCount}</dd>
          </div>
          <div>
            <dt className="text-xs text-accent dark:text-slate-400">Clientes registrados</dt>
            <dd className="text-base font-semibold text-primary dark:text-white tabular-nums">{stats.totalClients}</dd>
          </div>
          <div>
            <dt className="text-xs text-accent dark:text-slate-400">Clientes activos</dt>
            <dd className="text-base font-semibold text-primary dark:text-white tabular-nums">{stats.activeClients}</dd>
          </div>
        </dl>
      </section>

      {/* ── Tira operativa: apoyo, no titular ─────────────────────────── */}
      <section className="bg-[#ffffff] dark:bg-[#131524] border border-gray-border dark:border-slate-800 rounded-2xl px-5 py-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-3">
          <Contador Icono={Plane} etiqueta="Tiquetes emitidos" valor={stats.totalFlights} cargando={cargando} />
          <Contador Icono={BedDouble} etiqueta="Reservas de hotel" valor={stats.hotelesCount} cargando={cargando} />
          <Contador Icono={ShieldCheck} etiqueta="Pólizas emitidas" valor={stats.segurosCount} cargando={cargando} />
          <Contador Icono={Package} etiqueta="Paquetes" valor={stats.planesCount} cargando={cargando} />
        </div>
      </section>

      {/* ── Gráficas ──────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Panel titulo={`Ingresos ${anioActual} frente a ${anioActual - 1}`} className="lg:col-span-2">
          <div className="h-72 w-full">
            {cargando ? (
              <div className={`${SKELETON} w-full h-full rounded-xl`} />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={tendencia} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="areaActual" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-highlight)" stopOpacity={0.18} />
                      <stop offset="100%" stopColor="var(--color-highlight)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-main)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: "var(--color-text-muted)" }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 12, fill: "var(--color-text-muted)" }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => (v >= 1_000_000 ? `${Math.round(v / 1_000_000)}M` : `${Math.round(v / 1000)}k`)}
                  />
                  <Tooltip
                    formatter={(v: any) => formatCurrency(Number(v))}
                    contentStyle={{
                      background: "var(--color-bg-card)",
                      border: "1px solid var(--color-border-main)",
                      borderRadius: 12,
                      fontSize: 12,
                    }}
                  />
                  {/* El año en curso lleva el acento; el anterior queda en gris
                      discontinuo, que es lo que se compara contra. */}
                  <Area type="monotone" dataKey="current" name={String(anioActual)} stroke="var(--color-highlight)" strokeWidth={2} fill="url(#areaActual)" />
                  <Area type="monotone" dataKey="previous" name={String(anioActual - 1)} stroke="var(--color-accent)" strokeWidth={1.5} strokeDasharray="4 4" fill="none" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </Panel>

        <Panel titulo="Estado de cartera">
          <div className="h-44 w-full">
            {cargando ? (
              <div className={`${SKELETON} w-full h-full rounded-xl`} />
            ) : (
              <ResponsiveContainer width="99%" height="100%">
                <PieChart>
                  <Pie data={stats.carteraData} cx="50%" cy="50%" innerRadius="64%" outerRadius="86%" paddingAngle={3} dataKey="value" stroke="none">
                    {stats.carteraData.map((_, i) => (
                      <Cell key={i} fill={CARTERA_COLORS[i % CARTERA_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: any) => formatCurrency(Number(v))} contentStyle={{ background: "var(--color-bg-card)", border: "1px solid var(--color-border-main)", borderRadius: 12, fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>

          <dl className="mt-4 space-y-2">
            {stats.carteraData.map((c, i) => (
              <div key={c.name} className="flex items-center gap-2.5 text-sm">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: CARTERA_COLORS[i % CARTERA_COLORS.length] }} />
                <dt className="text-accent dark:text-slate-400">{c.name}</dt>
                <dd className="ml-auto font-semibold text-primary dark:text-white tabular-nums">{formatCurrency(c.value)}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>

      {/* ── Lo que requiere acción ────────────────────────────────────── */}
      <AttentionPanel resumen={atencion} cargando={atencionCargando} />

      {/* El detalle de "Por cobrar": el mismo rango de fechas, para que las
          cifras de la modal y las del panel no se contradigan. */}
      <CreditBreakdownModal
        isOpen={desgloseAbierto}
        onClose={() => setDesgloseAbierto(false)}
        dateFrom={paramsDeFecha().dateFrom as string | undefined}
        dateTo={paramsDeFecha().dateTo as string | undefined}
      />

      <IvaBreakdownModal
        isOpen={ivaAbierto}
        onClose={() => setIvaAbierto(false)}
        dateFrom={paramsDeFecha().dateFrom as string | undefined}
        dateTo={paramsDeFecha().dateTo as string | undefined}
      />
    </div>
  );
}
