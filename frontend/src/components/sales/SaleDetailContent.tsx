import { useState, useEffect, useCallback, useMemo, useRef, memo } from "react";
import { SKELETON } from '../ui/Skeleton';
import { AlertCircle, CheckCircle2, ChevronDown, History } from "lucide-react";
import * as api from "../../api";
import { Badge } from "../ui/Badge";
import { formatCurrency, formatDate, formatDayTime } from "../../utils/formatters";
import { saleStatusLabel } from "../../utils/saleStatus";
import { Sale, CorrectionEntry, CorrectionResult, PaymentRecord, ProductVoucher } from "../../types";
import { usePermissions } from "../../context/PermissionsContext";
import { useAuth } from "../../context/AuthContext";
import { useData } from "../../context/DataContext";
import { describeCorrection } from "../../utils/correctionLabels";
import CorrectServiceModal from "./CorrectServiceModal";
import { ServiceRow } from "./detail/ServiceRow";
import { LineVouchers } from "./detail/LineVouchers";
import { formaDe } from "./detail/serviceShapes";
import { SaleBalancePanel } from "./balances/SaleBalancePanel";
import { PaymentList } from "./payments/PaymentList";

interface SaleDetailContentProps {
  /** La venta de la lista (lo que ya se tiene); el detalle completo se pide por su id. */
  selectedSale: Sale;
  /** `panel`: el panel derecho (480 px); los metadatos van en dos columnas en vez de tres. */
  layout?: 'dialog' | 'panel';
  /** Una corrección cambió la venta (su total puede cambiar): quien la muestra relee lo que dependa de ella. */
  onSaleChanged?: () => void;
}

/**
 * El fondo de cada bloque del detalle al pasar el ratón. Una veladura y no un color: el detalle se monta sobre el
 * gris base (diálogo) o sobre blanco (panel), y un color fijo desaparecía en uno de los dos. Las filas y botones de
 * dentro usan `FILA_HOVER`, el doble de marcada, para seguir destacando encima.
 */
const SECCION = "transition-colors duration-150 motion-reduce:transition-none hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.03]";

/**
 * Un par etiqueta/valor de los metadatos. Fuera del componente y memoizado:
 * se pintan hasta doce y no dependen de nada más que de sus props.
 */
const Meta = memo(function Meta({ etiqueta, valor }: { etiqueta: string; valor: any }) {
  if (valor === null || valor === undefined || valor === "" ) return null;
  return (
    <div className="min-w-0">
      <dt className="text-xs text-accent dark:text-slate-400">{etiqueta}</dt>
      <dd className="text-sm font-medium text-primary dark:text-white break-words">{String(valor)}</dd>
    </div>
  );
});

/**
 * El contenido del detalle de una venta, sin marco: lo pinta `SaleDetailModal` (Ventas) dentro de
 * un diálogo y el panel del detalle de un usuario dentro del panel derecho. Quien lo usa lo monta
 * con `key={venta.id}`, así que su estado empieza de cero con cada venta.
 *
 * La jerarquía dice de qué va una venta: primero el dinero y su estado, luego
 * los servicios —que son el contenido real— y al final los metadatos, plegados.
 *
 * Antes eran siete secciones apiladas con el mismo peso visual (encabezado con
 * borde + tarjeta blanca con una rejilla de pares etiqueta/valor), y para ver
 * un servicio había que abrir un SEGUNDO modal, uno por categoría. Ahora cada
 * servicio se despliega en su sitio, con la forma que le corresponde.
 */
export function SaleDetailContent({ selectedSale, layout = "dialog", onSaleChanged }: SaleDetailContentProps) {
  const [fullSale, setFullSale] = useState<Sale | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  // Cada categoría se pide cuando el usuario la despliega, no al abrir.
  const [productos, setProductos] = useState<Record<string, any[]>>({});
  const [cargando, setCargando] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [verMeta, setVerMeta] = useState(false);
  // La venta abierta ahora. Una categoría que llega tarde, de una venta ya
  // cerrada, no debe caer en el estado de la siguiente.
  const ventaAbierta = useRef<number | null>(null);
  // Corregir un servicio (spec 045): la línea que se corrige, el resultado del último guardado y el historial.
  const { scopeOf } = usePermissions();
  const { user } = useAuth();
  const { data } = useData();
  // El historial guarda el id del método de pago al proveedor; se muestra su nombre.
  const nombreDeTarjeta = useCallback((id: string) => {
    const t = data.config?.cards?.find(c => String(c.id) === id);
    return t ? (t.lastFourDigits ? `${t.name} (**${t.lastFourDigits})` : t.name) : undefined;
  }, [data.config]);
  const [corrigiendo, setCorrigiendo] = useState<string | null>(null);
  const [aviso, setAviso] = useState("");
  const [historial, setHistorial] = useState<CorrectionEntry[] | null>(null);
  const [verHistorial, setVerHistorial] = useState(false);
  const [cargandoHistorial, setCargandoHistorial] = useState(false);
  // Spec 061: los vouchers del proveedor de todas las líneas, en una sola petición; se agrupan por línea al pintar.
  const [vouchers, setVouchers] = useState<ProductVoucher[]>([]);
  const cargarVouchers = useCallback(() => {
    const id = selectedSale.id;
    api.listProductVouchers(id)
      .then(lista => { if (ventaAbierta.current === id) setVouchers(lista); })
      .catch(err => console.warn('[PRODUCT_VOUCHERS_LOAD_FAILED]', err?.message));
  }, [selectedSale.id]);
  useEffect(() => { setVouchers([]); cargarVouchers(); }, [cargarVouchers]);

  useEffect(() => {
    ventaAbierta.current = selectedSale.id;
    let vivo = true;
    setLoading(true);
    setError("");
    setProductos({});
    setAbierta(null);
    api.getSale(selectedSale.id)
      .then(v => { if (vivo) setFullSale(v); })
      .catch(() => {
        if (!vivo) return;
        setFullSale(selectedSale);
        setError("No se pudieron cargar los detalles completos");
      })
      .finally(() => { if (vivo) setLoading(false); });
    return () => { vivo = false; ventaAbierta.current = null; };
    // `selectedSale.id`, no el objeto: una identidad nueva del padre repetiría
    // la petición sin que haya cambiado la venta.
  }, [selectedSale.id]);

  const sale = fullSale || selectedSale;

  /**
   * Al desplegar se pide la categoría si aún no está. Se guarda en `productos`
   * para que volver a abrirla no cueste otra petición.
   */
  const alternar = useCallback(async (slug: string) => {
    setAbierta(prev => (prev === slug ? null : slug));
    setProductos(prev => {
      if (prev[slug]) return prev;
      // La carga se dispara fuera del setState; aquí solo se comprueba.
      return prev;
    });
    if (productos[slug] || !sale) return;
    const id = sale.id;
    setCargando(slug);
    try {
      const data = await api.getSaleProductsByCategory(id, slug);
      if (ventaAbierta.current === id) setProductos(prev => ({ ...prev, [slug]: data }));
    } catch {
      if (ventaAbierta.current === id) setError(`No se pudo cargar ${formaDe(slug).label}`);
    } finally {
      if (ventaAbierta.current === id) setCargando(null);
    }
  }, [productos, sale]);

  /** El historial se pide al desplegarlo, y otra vez tras cada corrección. */
  const alternarHistorial = useCallback(async () => {
    const abrir = !verHistorial;
    setVerHistorial(abrir);
    if (!abrir || historial || !sale) return;
    const id = sale.id;
    setCargandoHistorial(true);
    try {
      const data = await api.listCorrections(id);
      if (ventaAbierta.current === id) setHistorial(data);
    } catch {
      if (ventaAbierta.current === id) setError("No se pudo cargar el historial de correcciones");
    } finally {
      if (ventaAbierta.current === id) setCargandoHistorial(false);
    }
  }, [verHistorial, historial, sale]);

  /** Tras corregir: la cabecera (total, estado, revisada) y la categoría abierta se vuelven a pedir. */
  const alGuardarCorreccion = useCallback(async (result: CorrectionResult) => {
    setCorrigiendo(null);
    setAviso(!result.changed
      ? "No había cambios que guardar."
      : result.voucherSent
        ? "Corrección guardada. El voucher ya se envió al cliente: reenvíalo si hace falta."
        : "Corrección guardada.");
    if (!result.changed || !sale) return;
    onSaleChanged?.();
    const id = sale.id;
    setHistorial(null);
    setVerHistorial(false);
    setProductos({});
    try {
      const [venta, data] = await Promise.all([
        api.getSale(id),
        abierta ? api.getSaleProductsByCategory(id, abierta) : Promise.resolve(null),
      ]);
      if (ventaAbierta.current !== id) return;
      setFullSale(venta);
      if (abierta && data) setProductos({ [abierta]: data });
    } catch {
      if (ventaAbierta.current === id) setError("La corrección se guardó, pero no se pudo recargar la venta");
    }
  }, [sale, abierta, onSaleChanged]);

  // Derivados durante el render, no en estado ni en efectos.
  const cifras = useMemo(() => {
    if (!sale) return null;
    // Spec 074: `sale.payments` también trae los revertidos (tachados en la lista); solo los vigentes cuentan.
    const pagos = (sale.payments || []).filter((p: any) => !p.reverted);
    const pagado = pagos.length
      ? pagos.reduce((a: number, p: any) => a + (Number(p.amount) || 0), 0)
      : Number(sale.creditPaidAmount) || 0;
    const total = Number(sale.total) || 0;
    const costo = Number(sale.supplierCost) || 0;
    const ta = Number(sale.ta) || 0;
    const iva = Number(sale.iva) || 0;
    const comision = Number(sale.commissionAgentNetPayment) || 0;
    return {
      total, pagado,
      pendiente: Math.max(0, total - pagado),
      costo, iva, comision,
      // TA neta menos comisión, nunca TA+IVA: el IVA no es ingreso de la
      // agencia, se traslada al Estado.
      ganancia: ta - comision,
    };
  }, [sale]);

  if (!sale || !cifras) return null;

  const inventario: { category: string; label: string; count: number }[] = (sale as any).products || [];
  // El mismo alcance que aplica el servidor (`sales.correct`, ya acotado por ver): todas, o solo las propias.
  const alcanceCorregir = scopeOf("sales", "correct");
  const puedeCorregir = sale.status !== "anulado"
    && (alcanceCorregir === "all" || (alcanceCorregir === "own" && user?.id != null && sale.asesorId === user.id));
  const conServicios = inventario.filter(p => p.count > 0);
  // La regla del servidor para agregar o quitar vouchers: crear ventas, y que sea suya o editar ventas en «todas».
  const puedeAdjuntar = scopeOf("sales", "create") !== "none"
    && ((user?.id != null && sale.asesorId === user.id) || scopeOf("sales", "edit") === "all");

  return (
    <>
      <div className="divide-y divide-gray-border dark:divide-slate-800">

        {/* ── El hecho principal: cuánto, cuánto falta, en qué estado ───── */}
        <header className={`px-4 sm:px-6 py-5 ${SECCION}`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm text-accent dark:text-slate-400">
                {sale.clientName || "Cliente"}
                {sale.date ? <span className="mx-1.5">·</span> : null}
                {sale.date ? formatDate(sale.date) : null}
              </p>
              {/* El importe es el dato que se busca al abrir: va grande y en
                  cifras tabulares para poder comparar entre ventas. */}
              <p className="font-heading text-[2.125rem] leading-none font-bold text-primary dark:text-white tabular-nums mt-1.5">
                {formatCurrency(cifras.total)}
              </p>
            </div>
            <Badge variant={sale.status as any} className="mt-1">{saleStatusLabel(sale.status)}</Badge>
          </div>

          {cifras.pendiente > 0 ? (
            <div className="mt-4 flex flex-wrap items-baseline gap-x-6 gap-y-1">
              <span className="text-sm text-accent dark:text-slate-400">
                Pagado <span className="font-semibold text-primary dark:text-white tabular-nums">{formatCurrency(cifras.pagado)}</span>
              </span>
              {/* El acento marca lo que pide atención, no decora. */}
              <span className="text-sm text-accent dark:text-slate-400">
                Falta <span className="font-semibold text-highlight tabular-nums">{formatCurrency(cifras.pendiente)}</span>
              </span>
            </div>
          ) : sale.status === "prestamo" ? (
            // Spec 073: pagada en lo suyo no es lo mismo que sin nada pendiente — un préstamo recibido
            // sin reponer sigue debiéndose (monto exacto en el panel de saldo, abajo).
            <p className="mt-4 text-sm text-highlight font-medium">
              Pagado {formatCurrency(cifras.pagado)}, pero sigue pendiente reponer un préstamo recibido
            </p>
          ) : (
            <p className="mt-4 text-sm text-success font-medium">Pagada por completo</p>
          )}

          {error ? (
            <p className="mt-4 flex items-center gap-2 text-xs text-warning">
              <AlertCircle size={14} /> {error}
            </p>
          ) : null}
          {aviso ? (
            <p role="status" className="mt-4 flex items-center gap-2 text-xs font-medium text-success">
              <CheckCircle2 size={14} /> {aviso}
            </p>
          ) : null}
        </header>

        {/* ── Los servicios: el contenido real de la venta ──────────────── */}
        <section className={SECCION}>
          <div className="flex items-baseline justify-between px-4 sm:px-6 pt-4 pb-2">
            <h3 className="font-heading text-sm font-semibold text-primary dark:text-white">
              Servicios
            </h3>
            {conServicios.length > 0 ? (
              <span className="text-xs text-accent dark:text-slate-400">
                {conServicios.reduce((a, p) => a + p.count, 0)} en esta venta
              </span>
            ) : null}
          </div>

          {loading ? (
            <ul className="divide-y divide-gray-border dark:divide-slate-800">
              {[0, 1, 2].map(i => (
                <li key={i} className={`${SKELETON} px-4 sm:px-5 py-3.5 flex items-center gap-3`}>
                  <div className="w-[18px] h-[18px] rounded bg-gray-200 dark:bg-slate-700/60 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-48 max-w-[50%] rounded bg-gray-200 dark:bg-slate-700/60" />
                    <div className="h-3 w-64 max-w-[70%] rounded bg-gray-100 dark:bg-slate-800" />
                  </div>
                </li>
              ))}
            </ul>
          ) : conServicios.length === 0 ? (
            <p className="px-4 sm:px-6 pb-5 text-sm text-accent dark:text-slate-400">
              Esta venta no tiene servicios registrados.
            </p>
          ) : (
            <ul className="border-t border-gray-border dark:border-slate-800">
              {conServicios.map(p => (
                <ServiceRow
                  key={p.category}
                  categoria={p.category}
                  cantidad={p.count}
                  items={productos[p.category]}
                  abierta={abierta === p.category}
                  cargando={cargando === p.category}
                  onToggle={alternar}
                  onCorrect={puedeCorregir ? (item) => { setAviso(""); setCorrigiendo(item.detalleId); } : undefined}
                  renderItemExtra={(item) => (item.detalleId ? (
                    <LineVouchers
                      saleId={sale.id}
                      detalleId={item.detalleId}
                      vouchers={vouchers.filter(v => v.detalleId === item.detalleId)}
                      canManage={puedeAdjuntar}
                      onChanged={cargarVouchers}
                    />
                  ) : null)}
                />
              ))}
            </ul>
          )}
        </section>

        {/* ── Pagos ─────────────────────────────────────────────────────── */}
        {(sale.payments || []).length > 0 ? (
          <section className={`px-4 sm:px-6 py-4 ${SECCION}`}>
            <div className="flex items-baseline justify-between mb-1">
              <h3 className="font-heading text-sm font-semibold text-primary dark:text-white">
                Pagos
              </h3>
              <span className="text-xs text-accent dark:text-slate-400 tabular-nums">
                {(sale.payments || []).filter((p: any) => !p.reverted).length}
              </span>
            </div>
            <PaymentList payments={sale.payments as PaymentRecord[]} />
          </section>
        ) : null}

        {/* ── Saldo sin aplicar y préstamos (spec 071) ────────────────────── */}
        <div className={SECCION}>
          <SaleBalancePanel saleId={sale.id} clienteId={sale.clientId} clienteName={sale.clientName} />
        </div>

        {/* ── Historial de correcciones (spec 045): lo ve quien ve la venta ── */}
        <section className={SECCION}>
          <button
            type="button"
            onClick={alternarHistorial}
            aria-expanded={verHistorial}
            className="w-full flex items-center justify-between px-4 sm:px-6 py-3.5 text-left hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.06] transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight/50 focus-visible:ring-inset"
          >
            <span className="flex items-center gap-2 font-heading text-sm font-semibold text-primary dark:text-white">
              <History size={15} className="text-accent" aria-hidden /> Historial de correcciones
            </span>
            <ChevronDown size={16} className={`text-accent transition-transform motion-reduce:transition-none ${verHistorial ? "rotate-180" : ""}`} />
          </button>
          {verHistorial ? (
            <div className="px-4 sm:px-6 pb-5">
              {cargandoHistorial ? (
                <p className="text-sm text-accent dark:text-slate-400">Cargando…</p>
              ) : !historial || historial.length === 0 ? (
                <p className="text-sm text-accent dark:text-slate-400">Esta venta no tiene correcciones.</p>
              ) : (
                <ol className="space-y-4">
                  {historial.map(h => (
                    <li key={h.id} className="border-l-2 border-highlight/40 pl-3">
                      <p className="text-xs text-accent dark:text-slate-400">
                        <span className="font-semibold text-primary dark:text-white">{h.author}</span>
                        {" · "}{formatDayTime(h.date, h.time)}{" · "}{formaDe(h.category).label}
                        {h.wasReviewed ? " · estaba revisada" : ""}
                      </p>
                      {h.changes.length ? (
                        <ul className="mt-1.5 space-y-0.5 text-xs text-primary dark:text-slate-300">
                          {h.changes.map((c, i) => (
                            <li key={i} className="break-words">{describeCorrection(c, nombreDeTarjeta)}</li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ) : null}
        </section>

        {/* ── Metadatos: plegados, porque casi nunca es lo que se busca ── */}
        <section className={SECCION}>
          <button
            type="button"
            onClick={() => setVerMeta(v => !v)}
            aria-expanded={verMeta}
            className="w-full flex items-center justify-between px-4 sm:px-6 py-3.5 text-left hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.06] transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight/50 focus-visible:ring-inset"
          >
            <span className="font-heading text-sm font-semibold text-primary dark:text-white">
              Cliente, asesor y finanzas
            </span>
            <ChevronDown size={16} className={`text-accent transition-transform motion-reduce:transition-none ${verMeta ? "rotate-180" : ""}`} />
          </button>

          {verMeta ? (
            <dl className={`px-4 sm:px-6 pb-5 grid grid-cols-2 ${layout === "panel" ? "" : "sm:grid-cols-3"} gap-x-6 gap-y-4`}>
              <Meta etiqueta="Cliente" valor={sale.clientName} />
              <Meta etiqueta="Documento" valor={(sale as any).clientDocNumber} />
              <Meta etiqueta="Correo" valor={sale.clientEmail} />
              <Meta etiqueta="Asesor" valor={sale.asesorName} />
              <Meta etiqueta="Deudor" valor={(sale as any).responsableName} />
              <Meta etiqueta="Fecha" valor={sale.date ? formatDate(sale.date) : null} />
              {/* Spec 047: una venta cargada con fecha anterior dice cuándo y quién la cargó. */}
              <Meta
                etiqueta="Cargada con fecha anterior"
                // Una venta tiene fecha anterior si se cargó otro día (en Bogotá) que el de su fecha. Quién la cargó solo
                // se conoce fuera de una suplantación; la fecha real de carga se muestra igual.
                // Spec 048: los dos son días de Bogotá; si difieren, la venta se cargó con fecha anterior.
                valor={sale.registeredDate && sale.date && sale.registeredDate !== sale.date
                  ? `${formatDayTime(sale.registeredDate, sale.registeredTime)}${sale.backdatedBy ? ` por ${sale.backdatedBy}` : ''}`
                  : null}
              />
              <Meta etiqueta="Costo proveedor" valor={cifras.costo ? formatCurrency(cifras.costo) : null} />
              <Meta etiqueta="Ganancia" valor={sale.ta ? formatCurrency(sale.ta) : null} />
              <Meta etiqueta="IVA" valor={cifras.iva ? formatCurrency(cifras.iva) : null} />
              <Meta etiqueta="Ganancia neta" valor={formatCurrency(cifras.ganancia)} />
              <Meta etiqueta="Comisionista" valor={sale.commissionAgentName} />
              <Meta etiqueta="Comisión neta" valor={cifras.comision ? formatCurrency(cifras.comision) : null} />
              <Meta etiqueta="Voucher enviado" valor={sale.lastVoucherSent ? `${formatDayTime(sale.lastVoucherSent.date, sale.lastVoucherSent.time)} a ${sale.lastVoucherSent.to}` : null} />
              <Meta etiqueta="Vence crédito" valor={sale.creditDueDate ? formatDate(sale.creditDueDate) : null} />
            </dl>
          ) : null}
        </section>

        {/* ── Observaciones ─────────────────────────────────────────────── */}
        {sale.observations ? (
          <section className={`px-4 sm:px-6 py-4 ${SECCION}`}>
            <h3 className="font-heading text-sm font-semibold text-primary dark:text-white mb-2">
              Observaciones
            </h3>
            <p className="text-sm text-primary dark:text-slate-300 whitespace-pre-wrap leading-relaxed border-l-2 border-highlight/40 pl-3">
              {sale.observations}
            </p>
          </section>
        ) : null}
      </div>
      {corrigiendo ? (
        <CorrectServiceModal
          isOpen
          saleId={sale.id}
          lineId={corrigiendo}
          onClose={() => setCorrigiendo(null)}
          onSaved={alGuardarCorreccion}
        />
      ) : null}
    </>
  );
}
