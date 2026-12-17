import { useState, useEffect, useRef } from "react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { Badge } from "../ui/Badge";
import { Input, Select, FormField, CurrencyInput } from "../ui/Form";
import * as api from "../../api";
import { formatSaleId, formatCurrency, formatDate, todayInBogota } from "../../utils/formatters";
import { DatePicker } from "./forms/TicketForm";
import { saleStatusFromPayments } from "../../utils/saleStatus";
import { Sale, PaymentRecord, SaleBalances } from "../../types";
import { PaymentAllocationEditor } from "./payments/PaymentAllocationEditor";
import { PaymentList } from "./payments/PaymentList";
import { usePaymentLines } from "./payments/usePaymentLines";
import { UnallocatedPaymentField } from "./payments/UnallocatedPaymentField";
import { SaleBalancePanel } from "./balances/SaleBalancePanel";
import { ReversalDialog } from "./balances/ReversalDialog";
import {
  type AllocationDraft, cents, draftProblem, draftToItems, draftTotal, formatPesos, onlyUnclassifiedLeft,
} from "../../utils/paymentAllocation";

const ETIQUETA_ESTADO: Record<string, string> = {
  pagado: "Finalizada",
  abonado: "Abonada",
  credito: "Crédito",
  prestamo: "Préstamo pendiente",
};

/**
 * Los abonos de una venta: registrarlos, borrarlos y ajustar la fecha de
 * vencimiento del crédito. Se llamaba `SaleEditModal`, pero una venta no se
 * edita desde ninguna pantalla —sus productos tampoco—: esto es lo único que
 * se le cambia después de crearla.
 */
interface SalePaymentsModalProps {
  isOpen: boolean;
  onClose: () => void;
  sale: Sale | null;
  onUpdateSale?: (id: number, data: any) => void;
  /** Spec 069/071: `{ amount, method, reference, allocations: [{ lineId, supplierAmount, agencyAmount }] }`. */
  onRegisterPayment: (saleId: number, data: Record<string, unknown>) => Promise<any>;
}

/** Los servicios en una línea de texto: aquí son contexto, el reparto ya los lista uno por uno. */
function servicesText(sale: Sale): string | null {
  const services = sale.servicesSummary;
  if (services && services.length > 0) {
    return services.map(s => (s.detail ? `${s.label} (${s.detail})` : s.label)).join(" · ");
  }
  const lineas = (sale.observations || "").split("\n").map(l => l.trim()).filter(Boolean);
  return lineas.length > 0 ? lineas.join(" · ") : null;
}

const toDateInput = (d?: string | Date | null) => (d ? new Date(d).toISOString().split("T")[0] : "");

export default function SalePaymentsModal({
  isOpen,
  onClose,
  sale: saleProp,
  onUpdateSale,
  onRegisterPayment,
}: SalePaymentsModalProps) {
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [newPayment, setNewPayment] = useState({
    method: "Efectivo",
    reference: "",
  });
  // Spec 069: el abono se reparte por servicio. Spec 071: el monto transferido se escribe aparte — el reparto puede
  // sumar menos, y lo que sobra queda sin aplicar en la venta (para repartir después o prestar a otra).
  const [reparto, setReparto] = useState<AllocationDraft>({});
  const [montoTransferido, setMontoTransferido] = useState("");
  // Venta antigua sin desglose (decisión 5a): el monto se escribe directo y va sin repartir.
  const [unallocatedAmount, setUnallocatedAmount] = useState("");
  const [errorAbono, setErrorAbono] = useState<string | null>(null);
  const [avisoAbono, setAvisoAbono] = useState<string | null>(null);
  const [registrando, setRegistrando] = useState(false);
  // Spec 071: aplicar a esta misma venta lo que ya transfirió y quedó sin aplicar — no es plata nueva,
  // así que viaja como `ingresoId` en vez de `amount`/`isTotal` (ver registerPaymentSchema).
  const [aplicandoSaldo, setAplicandoSaldo] = useState(false);
  const [repartoSaldo, setRepartoSaldo] = useState<AllocationDraft>({});
  const [errorSaldo, setErrorSaldo] = useState<string | null>(null);
  // `SaleBalancePanel` (préstamos) lleva su propio refresco interno; cambiarle la `key` es la forma de
  // que vuelva a pedir los saldos cuando algo de aquí (aplicar o abonar) los cambió por fuera de él.
  const [balancePanelKey, setBalancePanelKey] = useState(0);
  // Spec 074: corregir un abono ya aplicado — el pago que se está revirtiendo, o `null` si el diálogo está cerrado.
  const [revertingPayment, setRevertingPayment] = useState<PaymentRecord | null>(null);
  // El abono (ya revertido) cuyo ingreso se está anulando, o `null`.
  const [voidingPayment, setVoidingPayment] = useState<PaymentRecord | null>(null);
  const [localCreditDueDate, setLocalCreditDueDate] = useState<string>("");
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  // La fecha que hay guardada: el botón solo aparece si la del campo es otra, y tras guardar avisa sin cerrar.
  const [savedDueDate, setSavedDueDate] = useState<string>("");
  const [dueDateNotice, setDueDateNotice] = useState<string | null>(null);

  const saleId = saleProp?.id ?? null;
  const { lines, error: errorLineas, loaded: linesLoaded, reload: recargarLineas } = usePaymentLines(saleId, isOpen);

  // Un abono a medio escribir es de su venta: la ventana sigue montada al cerrarse, y sin esto el reparto de una
  // venta pasaba a la siguiente con ids de servicios que no son suyos (400 al registrar).
  useEffect(() => {
    setReparto({});
    setMontoTransferido("");
    setUnallocatedAmount("");
    setNewPayment({ method: "Efectivo", reference: "" });
    setErrorAbono(null);
    setAvisoAbono(null);
    setAplicandoSaldo(false);
    setRepartoSaldo({});
    setErrorSaldo(null);
    setBalancePanelKey(0);
  }, [isOpen, saleId]);

  // Sync payments, status and credit limits from pre-loaded sale data
  useEffect(() => {
    if (saleProp) {
      setPayments((saleProp.payments as PaymentRecord[]) || []);
      setLocalCreditDueDate(toDateInput(saleProp.creditDueDate));
      setSavedDueDate(toDateInput(saleProp.creditDueDate));
      setDueDateNotice(null);
      setLocalErrors({});
    }
  }, [saleProp]);

  // Los abonos se releen del servidor al abrir.
  //
  // `saleProp` es la fila del listado tal como estaba cuando se pulsó, y ese
  // listado puede llevar minutos en memoria. Un cobro registrado desde la
  // pantalla de cartera —o por otra persona— quedaba guardado en la base pero
  // no aparecía aquí, así que la gestión de abonos mostraba menos de lo que el
  // cliente había pagado. `GET /sales/:id/payments` existía y no lo usaba nadie.
  //
  // La guarda por número de petición evita que la respuesta de una venta pise
  // la de otra si se abren dos seguidas.
  const peticionPagos = useRef(0);
  useEffect(() => {
    if (!isOpen || !saleId) return;
    const mia = ++peticionPagos.current;
    api.getSalePayments(saleId)
      .then((frescos: PaymentRecord[]) => {
        if (mia === peticionPagos.current && Array.isArray(frescos)) setPayments(frescos);
      })
      .catch(() => { /* se conserva lo que trajera el listado */ });
  }, [isOpen, saleId]);

  // Spec 071: lo sin aplicar de esta venta, aunque venga de un abono registrado hace rato — sin esto
  // no había dónde verlo de vuelta al reabrir «Abonos» (el aviso de `avisoAbono` es solo del instante).
  const [saldos, setSaldos] = useState<SaleBalances | null>(null);
  const refrescarSaldos = () => {
    if (!saleId) return;
    api.getSaleBalances(saleId).then(setSaldos).catch(() => { /* se queda sin este dato puntual */ });
  };
  useEffect(() => {
    if (!isOpen || !saleId) { setSaldos(null); return; }
    refrescarSaldos();
  }, [isOpen, saleId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Prestar, devolver o revertir desde `SaleBalancePanel` cambia también lo pagado a cada servicio y la lista de
  // abonos (un préstamo crea su propia aplicación): sin recargarlos, «Saldar todo» repartía lo que el préstamo ya
  // había pagado y el servidor lo rechazaba. El aviso del último abono deja de ser cierto tras cualquiera de ellos.
  const alCambiarSaldos = () => {
    if (!saleId) return;
    setAvisoAbono(null);
    api.getSalePayments(saleId)
      .then((frescos: PaymentRecord[]) => { if (Array.isArray(frescos)) setPayments(frescos); })
      .catch(() => { /* se conserva la lista anterior */ });
    recargarLineas();
    refrescarSaldos();
  };

  const totalSaleAmount = saleProp?.total || 0;
  // Spec 074: `payments` ahora también trae los revertidos (tachados, para el historial) — ningún
  // cálculo de dinero los cuenta, solo los `vigente`.
  const vigentes = payments.filter(p => !p.reverted);
  const totalPaidAmount = vigentes.reduce((acc, p) => acc + p.amount, 0);
  const remainingBalance = totalSaleAmount - totalPaidAmount;
  // Spec 073: si la venta recibió un préstamo sin reponer, lo que exceda `remainingBalance` no queda sin
  // aplicar — el servidor lo usa para reponerlo. Sin esto, con `remainingBalance` ya en 0, la sección de abono
  // desaparecía y no había forma de cobrar solo la reposición.
  const recibidoPrestamoPendiente = saldos?.recibidoPrestamoPendiente ?? 0;
  // Lo mismo que topa el servidor (`registerPayment`): lo que aún cabe como ingreso propio —el pendiente menos lo
  // que ya está sin aplicar o prestado— más el préstamo por reponer.
  const topeCobro = saldos
    ? cents(Math.max(0, saldos.pendiente - saldos.sinAplicar - saldos.prestadoPendiente) + recibidoPrestamoPendiente)
    : 0;

  // El estado no se elige: lo dicen los pagos.
  //
  // Aquí había un desplegable "Estado de la Venta *" que no podía cambiar
  // nada: un efecto lo forzaba al valor que sale del dinero, `getStatusOptions`
  // solo ofrecía ese mismo valor, y el PUT al que se enviaba lo ignoraba. Tres
  // capas para no mover un dato.
  //
  // La regla es la del backend (`saleStatusFromPayments`), para que la interfaz
  // no anuncie un estado distinto del que va a quedar guardado.
  const estado = saleStatusFromPayments(totalPaidAmount, totalSaleAmount, saldos?.recibidoPrestamoPendiente ?? 0);

  if (!isOpen || !saleProp) return null;

  const sale = saleProp;
  const servicesLine = servicesText(sale);
  const dueDateChanged = localCreditDueDate !== savedDueDate;
  // Con el estado de los abonos recién leídos, no con el de la fila del listado, que puede llevar minutos en memoria.
  // Spec 073: también se puede cobrar con `remainingBalance` ya en 0 si queda un préstamo recibido por reponer.
  const canAddPayment = (remainingBalance > 0 || recibidoPrestamoPendiente > 0) && estado !== "pagado";
  const unallocated = linesLoaded && onlyUnclassifiedLeft(lines);
  const paymentAmount = unallocated ? cents(unallocatedAmount) : cents(montoTransferido);
  // Lo mismo que rechaza el servidor, dicho antes de enviarlo: con algo sin aplicar, la venta ya no puede recibir
  // todo lo que le falta a sus servicios.
  const topeSuperado = saldos != null && paymentAmount > topeCobro
    ? `Esta venta solo puede recibir ${formatCurrency(topeCobro)} más${saldos.sinAplicar > 0
      ? `: ya tiene ${formatCurrency(saldos.sinAplicar)} sin aplicar. Aplica ese saldo en lugar de registrarlo de nuevo.`
      : "."}`
    : null;

  // Sin abono optimista: el reparto lo comprueba el servidor contra lo ya abonado a cada servicio, y un rechazo
  // tiene que decir por qué en lugar de hacer desaparecer la fila. Spec 071: ya no hay tope contra el saldo
  // restante de la venta aquí — lo transferido puede ser más de lo que se reparte ahora, y lo que sobra queda sin
  // aplicar (el servidor lo valida contra el total real de la venta, no esta pantalla).
  const handleAddPayment = async () => {
    const problema = unallocated
      ? (paymentAmount > 0 ? null : "Escribe el monto del abono")
      : (paymentAmount > 0 ? draftProblem(lines, reparto, paymentAmount) : "Escribe el monto transferido");
    if (problema) { setErrorAbono(problema); return; }
    if (topeSuperado) return;
    const amount = paymentAmount;
    setRegistrando(true);
    setErrorAbono(null);
    setAvisoAbono(null);
    try {
      const result = await onRegisterPayment(sale.id, {
        amount,
        method: newPayment.method,
        reference: newPayment.reference || undefined,
        allocations: unallocated ? [] : draftToItems(reparto).map(a => ({
          lineId: a.key, supplierAmount: a.supplierAmount, agencyAmount: a.agencyAmount,
        })),
      });
      // Spec 071: si todo quedó sin aplicar (p. ej. nada repartido todavía), el servidor no crea ninguna
      // aplicación — `payment` viene null. El ingreso sí se registró; no hay fila que agregar a esta lista.
      // Spec 072: el servidor devuelve el pago con la forma de la lista (método, origen, proveedor de cada parte).
      if (result.payment) setPayments(prev => [...prev, result.payment as PaymentRecord]);
      const aplicado = result.payment?.amount ?? 0;
      const repuesto = result.loanRepayment?.amount ?? 0;
      const sinAplicarAhora = cents(amount - aplicado - repuesto);
      // Spec 073: si parte de lo transferido repuso un préstamo recibido, se avisa aparte del sin aplicar.
      const avisos = [
        repuesto > 0 ? `Se usaron ${formatCurrency(repuesto)} para reponer el préstamo recibido.` : null,
        sinAplicarAhora > 0 ? `Quedaron ${formatCurrency(sinAplicarAhora)} sin aplicar en esta venta.` : null,
      ].filter(Boolean);
      setAvisoAbono(avisos.length > 0 ? `Se registró la transferencia de ${formatCurrency(amount)}. ${avisos.join(" ")}` : null);
      setNewPayment({ method: "Efectivo", reference: "" });
      setReparto({});
      setMontoTransferido("");
      setUnallocatedAmount("");
      recargarLineas();
      refrescarSaldos();
      setBalancePanelKey(k => k + 1);
    } catch (err: any) {
      setErrorAbono(err?.response?.data?.error?.message || "No se pudo registrar el abono.");
    } finally {
      setRegistrando(false);
    }
  };

  // Spec 071: repartir a los servicios de esta venta lo que ya transfirió y quedó sin aplicar. Mismo editor y
  // misma validación que un abono nuevo, pero sin monto que escribir (lo que le queda al ingreso más antiguo,
  // `saldos.ingresoDisponibleMonto`; el resto sale después del siguiente) y sin
  // plata nueva: el servidor identifica el ingreso por `ingresoId`, nunca por `amount`/`isTotal`.
  const handleApplySaldo = async () => {
    if (!saldos?.ingresoDisponibleId) return;
    const monto = saldos.ingresoDisponibleMonto;
    // Venta antigua sin desglose (069, decisión 5a): a ningún servicio le falta nada, así que el saldo se aplica a lo
    // no desglosado, sin reparto — el servidor lo acepta solo en ese caso.
    if (!unallocated) {
      const problema = draftProblem(lines, repartoSaldo, monto);
      if (problema) { setErrorSaldo(problema); return; }
      if (draftTotal(repartoSaldo) <= 0) { setErrorSaldo("Reparte algo del saldo a algún servicio"); return; }
    }
    setRegistrando(true);
    setErrorSaldo(null);
    try {
      const result = await onRegisterPayment(sale.id, {
        ingresoId: saldos.ingresoDisponibleId,
        allocations: unallocated ? [] : draftToItems(repartoSaldo).map(a => ({
          lineId: a.key, supplierAmount: a.supplierAmount, agencyAmount: a.agencyAmount,
        })),
      });
      // Spec 072: el servidor devuelve el pago con la forma de la lista (método, origen, proveedor de cada parte).
      if (result.payment) setPayments(prev => [...prev, result.payment as PaymentRecord]);
      setAplicandoSaldo(false);
      setRepartoSaldo({});
      recargarLineas();
      refrescarSaldos();
      setBalancePanelKey(k => k + 1);
    } catch (err: any) {
      setErrorSaldo(err?.response?.data?.error?.message || "No se pudo aplicar el saldo.");
    } finally {
      setRegistrando(false);
    }
  };

  // Spec 074: revierte una aplicación mal registrada (monto, método, reparto o un duplicado). Lo
  // que libera vuelve a quedar sin aplicar en su ingreso — mismo refresco que aplicar/prestar.
  const handleRevertPayment = async (motivo: string) => {
    if (!revertingPayment) return;
    await api.revertPayment(revertingPayment.id, motivo);
    setAvisoAbono(null);
    const frescos = await api.getSalePayments(sale.id);
    if (Array.isArray(frescos)) setPayments(frescos);
    recargarLineas();
    refrescarSaldos();
    setBalancePanelKey(k => k + 1);
  };

  // Anula el ingreso de un abono ya revertido: ese dinero deja de contar como recibido. Es el ingreso de ESE abono
  // (`receipt.id`), no el más antiguo de la venta. Mismo refresco que revertir.
  const handleVoidReceipt = async (motivo: string) => {
    if (!voidingPayment?.receipt) return;
    await api.voidReceipt(voidingPayment.receipt.id, motivo);
    setAvisoAbono(null);
    const frescos = await api.getSalePayments(sale.id);
    if (Array.isArray(frescos)) setPayments(frescos);
    refrescarSaldos();
    setBalancePanelKey(k => k + 1);
  };
  // Si el mismo ingreso se aplicó en varias veces, todas tienen que estar revertidas: el servidor lo exige (409).
  const otrasAplicaciones = voidingPayment?.receipt
    ? vigentes.filter(p => p.receipt?.id === voidingPayment.receipt!.id).length
    : 0;

  /**
   * Guarda lo único de la cabecera que se edita en esta ventana: la fecha de
   * vencimiento del crédito. Los abonos no pasan por aquí: cada uno se guarda
   * al registrarlo. Por eso el botón va junto a la fecha y no en el pie, donde
   * parecía guardar los abonos.
   *
   * Antes mandaba `{ status, isCredit }` —los dos derivados— a un endpoint que
   * respondía 200 sin escribir. Y arrancaba con `if (payments.length === 0)
   * return;`, así que en una venta a crédito sin abonos el botón no hacía
   * nada y tampoco lo decía; ahora no hay nada que justifique esa guarda,
   * porque la fecha de vencimiento es justo lo que hay que poder editar
   * cuando aún no se ha cobrado nada.
   */
  const handleUpdate = async () => {
    // Con saldo pendiente la fecha es obligatoria: sin ella la venta no cae en
    // ningún tramo de mora y no hay nada que reclamar. El backend la exige
    // igual; comprobarlo aquí solo ahorra el viaje.
    if (remainingBalance > 0 && !localCreditDueDate) {
      setLocalErrors({ creditDueDate: "Con saldo pendiente, la fecha de vencimiento es obligatoria" });
      return;
    }
    setIsSaving(true);
    setLocalErrors({});
    try {
      if (onUpdateSale) {
        await onUpdateSale(sale.id, { creditDueDate: localCreditDueDate || null });
      }
      setSavedDueDate(localCreditDueDate);
      setDueDateNotice("Fecha de vencimiento guardada");
    } catch (err) {
      // Antes era un `console.error`: la ventana se quedaba abierta sin decir
      // nada y no había forma de saber que había fallado.
      setLocalErrors({
        general: (err as any)?.response?.data?.error?.message || "No se pudo guardar la fecha de vencimiento",
      });
    } finally {
      setIsSaving(false);
    }
  };


  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Abonos"
      subtitle={`Venta #${formatSaleId(sale.numero ?? sale.id)} · ${sale.clientName}`}
      size="lg"
      contentClassName="!p-0"
      footer={
        <Button variant="outline" onClick={onClose} disabled={isSaving}>
          Cerrar
        </Button>
      }
    >
      <div className="divide-y divide-gray-border dark:divide-slate-800">

        {/* ── Cuánto vale, cuánto se ha pagado y cuánto falta ─────────── */}
        <header className="px-4 sm:px-6 py-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm text-accent dark:text-slate-400">
                {formatDate(sale.date)}
                <span className="mx-1.5">·</span>
                {sale.asesorName}
                {sale.commissionAgentName && (
                  <>
                    <span className="mx-1.5">·</span>
                    Comisionista {sale.commissionAgentName}
                  </>
                )}
              </p>
              <p className="font-heading text-[2.125rem] leading-none font-bold text-primary dark:text-white tabular-nums mt-1.5">
                {formatCurrency(totalSaleAmount)}
              </p>
            </div>
            {/* El estado del listado puede llevar minutos en memoria; el
                derivado de los abonos que se están viendo, no. Lo calculan
                los pagos: no se elige a mano. */}
            <Badge variant={estado} className="mt-1">{ETIQUETA_ESTADO[estado]}</Badge>
          </div>

          <div className="mt-4 flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm text-accent dark:text-slate-400">
            <span>
              Pagado <span className="font-semibold text-primary dark:text-white tabular-nums">{formatCurrency(totalPaidAmount)}</span>
            </span>
            {remainingBalance > 0 ? (
              <span>
                Falta <span className="font-semibold text-highlight tabular-nums">{formatCurrency(remainingBalance)}</span>
              </span>
            ) : recibidoPrestamoPendiente > 0 ? (
              // Spec 073: pagada en lo suyo no es lo mismo que sin nada pendiente — un préstamo recibido
              // sin reponer sigue debiéndose, aunque esta venta ya no tenga nada propio por cobrar.
              <span className="font-medium text-highlight">
                Préstamo pendiente de reponer <span className="tabular-nums">{formatCurrency(recibidoPrestamoPendiente)}</span>
              </span>
            ) : (
              <span className="font-medium text-success">Pagada por completo</span>
            )}
          </div>

          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:max-w-md">
            <div>
              <dt className="text-xs text-accent dark:text-slate-400">Pago a proveedores</dt>
              <dd className="font-medium text-primary dark:text-white tabular-nums">{formatCurrency(sale.supplierCost || 0)}</dd>
            </div>
            <div>
              <dt className="text-xs text-accent dark:text-slate-400">Ganancia de la oficina</dt>
              <dd className="font-medium text-primary dark:text-white tabular-nums">
                {formatCurrency(
                  // TA neta menos comisión, nunca TA+IVA: el IVA no es
                  // ingreso de la agencia, se traslada al Estado.
                  (sale.ta || 0) - (sale.commissionAgentNetPayment || 0),
                )}
              </dd>
            </div>
          </dl>

          {servicesLine && (
            <p className="mt-4 text-sm text-primary dark:text-slate-300">
              <span className="text-accent dark:text-slate-400">Servicios: </span>{servicesLine}
            </p>
          )}
        </header>

        {/* ── Sin aplicar, prestado pendiente y prestar a otra venta (spec 071): componente compartido, no lo dupliques ── */}
        <SaleBalancePanel
          key={`${saleId}-${balancePanelKey}`}
          saleId={sale.id}
          clienteId={sale.clientId}
          clienteName={sale.clientName}
          onChange={alCambiarSaldos}
        />

        {/* ── Aplicar a esta misma venta lo ya transferido y sin aplicar (spec 071) ──────────────────── */}
        {linesLoaded && !errorLineas && saldos?.ingresoDisponibleId && (
          <section className="px-4 sm:px-6 py-5" aria-labelledby="aplicar-saldo">
            <div className="flex items-baseline justify-between gap-3">
              <h3 id="aplicar-saldo" className="font-heading text-sm font-semibold text-primary dark:text-white">
                Aplicar el saldo sin aplicar
              </h3>
              {unallocated ? (
                <Button type="button" variant="outline" onClick={handleApplySaldo} disabled={registrando}>
                  {registrando ? "Aplicando..." : `Aplicar ${formatPesos(saldos.ingresoDisponibleMonto)}`}
                </Button>
              ) : !aplicandoSaldo && (
                <Button type="button" variant="outline" onClick={() => setAplicandoSaldo(true)}>
                  Aplicar {formatPesos(saldos.ingresoDisponibleMonto)}
                </Button>
              )}
            </div>
            {unallocated && (
              <p className="mt-1.5 text-xs text-accent dark:text-slate-400">
                Los servicios ya están cubiertos: el saldo se aplica a lo que la venta no tiene desglosado.
              </p>
            )}
            {unallocated && errorSaldo && (
              <p role="alert" className="mt-2 text-sm font-medium text-danger">{errorSaldo}</p>
            )}
            {aplicandoSaldo && !unallocated && (
              <div className="mt-3 space-y-3">
                <p className="text-xs text-accent dark:text-slate-400">
                  Por cada servicio, cuánto de los {formatPesos(saldos.ingresoDisponibleMonto)} sin aplicar va al proveedor y
                  cuánto a la agencia. No es obligatorio repartirlo todo ahora.
                  {saldos.sinAplicar > saldos.ingresoDisponibleMonto
                    ? ` Son de un solo ingreso: los otros ${formatPesos(cents(saldos.sinAplicar - saldos.ingresoDisponibleMonto))} sin aplicar se reparten después, desde el suyo.`
                    : ""}
                </p>
                <PaymentAllocationEditor
                  lines={lines}
                  value={repartoSaldo}
                  onChange={(v) => { setRepartoSaldo(v); setErrorSaldo(null); }}
                  amount={saldos.ingresoDisponibleMonto}
                  disabled={registrando}
                  bySupplier
                />
                <div className="flex items-center gap-3">
                  <Button type="button" onClick={handleApplySaldo} disabled={registrando || draftTotal(repartoSaldo) <= 0}>
                    {registrando ? "Aplicando..." : "Aplicar"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => { setAplicandoSaldo(false); setRepartoSaldo({}); setErrorSaldo(null); }}
                    disabled={registrando}
                  >
                    Cancelar
                  </Button>
                </div>
                {errorSaldo && (
                  <p role="alert" className="text-sm font-medium text-danger">{errorSaldo}</p>
                )}
              </div>
            )}
          </section>
        )}

        {/* ── Registrar un abono: monto transferido y, si hay servicios, su reparto (spec 069/071) ──── */}
        {canAddPayment && (
          <section className="px-4 sm:px-6 py-5" aria-labelledby="abono-nuevo">
            <h3 id="abono-nuevo" className="font-heading text-sm font-semibold text-primary dark:text-white">
              Registrar abono
            </h3>
            {recibidoPrestamoPendiente > 0 && (
              <p className="mt-1.5 text-xs text-accent dark:text-slate-400">
                Esta venta recibió un préstamo de {formatCurrency(recibidoPrestamoPendiente)} sin reponer: puedes
                transferir hasta {formatCurrency(topeCobro)} en total —lo que
                exceda lo que falta por sus propios servicios repone ese préstamo solo, sin que tengas que
                registrarlo aparte.
              </p>
            )}
            {errorLineas ? (
              <p role="alert" className="mt-1.5 text-sm font-medium text-danger">{errorLineas}</p>
            ) : unallocated ? (
              <div className="mt-1.5">
                <UnallocatedPaymentField value={unallocatedAmount} onChange={(v) => { setUnallocatedAmount(v); setErrorAbono(null); }} pending={remainingBalance} disabled={registrando} />
              </div>
            ) : (
              <div className="mt-1.5 space-y-3">
                <FormField label="Monto transferido" className="mb-0 sm:max-w-xs">
                  <CurrencyInput value={montoTransferido} onChange={(v) => { setMontoTransferido(v); setErrorAbono(null); }} placeholder="0" disabled={registrando} />
                </FormField>
                <p className="text-xs text-accent dark:text-slate-400">
                  Por cada servicio, cuánto va al proveedor y cuánto a la agencia. No es obligatorio repartirlo todo
                  ahora: lo que sobre queda sin aplicar en esta venta.
                </p>
                <PaymentAllocationEditor
                  lines={lines}
                  value={reparto}
                  onChange={(v) => { setReparto(v); setErrorAbono(null); }}
                  amount={paymentAmount}
                  disabled={registrando}
                  bySupplier
                />
              </div>
            )}

            <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <FormField label="Método de pago" className="mb-0">
                <Select
                  value={newPayment.method}
                  onChange={(e) => setNewPayment({ ...newPayment, method: e.target.value })}
                  options={[
                    { value: "Efectivo", label: "Efectivo" },
                    { value: "Transferencia", label: "Transferencia" },
                    { value: "Tarjeta de Crédito", label: "Tarjeta de Crédito" },
                  ]}
                />
              </FormField>
              <FormField label="Referencia (opcional)" className="mb-0">
                <Input
                  value={newPayment.reference}
                  onChange={(e) => setNewPayment({ ...newPayment, reference: e.target.value })}
                  placeholder="Nro. de transferencia"
                />
              </FormField>
              <Button
                type="button"
                onClick={handleAddPayment}
                className="whitespace-nowrap"
                disabled={registrando || paymentAmount <= 0 || topeSuperado != null}
              >
                {registrando ? "Registrando..." : `Registrar ${formatPesos(paymentAmount)}`}
              </Button>
            </div>
            {topeSuperado && (
              <p role="alert" className="mt-2 text-sm font-medium text-danger">{topeSuperado}</p>
            )}
            {errorAbono && (
              <p role="alert" className="mt-2 text-sm font-medium text-danger">{errorAbono}</p>
            )}
          </section>
        )}

        {/* Fuera de la sección de abono: si el cobro dejó la venta pagada, la sección desaparece y el aviso de lo que
            quedó sin aplicar o repuso un préstamo no llegaba a verse. */}
        {avisoAbono && (
          <p role="status" className="px-4 sm:px-6 pb-5 text-sm font-medium text-amber-700 dark:text-amber-400">{avisoAbono}</p>
        )}

        {/* ── Vencimiento: con saldo pendiente es obligatorio ─────────── */}
        {remainingBalance > 0 && (
          <section className="px-4 sm:px-6 py-5">
            <div className="flex flex-wrap items-end gap-3">
              <FormField label="Vencimiento del crédito" required error={localErrors.creditDueDate} className="mb-0 w-full sm:w-64">
                <DatePicker
                  value={localCreditDueDate}
                  onChange={(val) => {
                    setLocalCreditDueDate(val);
                    setDueDateNotice(null);
                    if (localErrors.creditDueDate || localErrors.general) setLocalErrors({});
                  }}
                  min={todayInBogota()}
                  fieldName="Vencimiento del crédito"
                  textClassName=""
                  disabled={isSaving}
                />
              </FormField>
              {/* Solo con una fecha distinta de la guardada: si no, no hay nada que guardar. */}
              {dueDateChanged && (
                <Button variant="outline" onClick={handleUpdate} disabled={isSaving} className="mb-0.5">
                  {isSaving ? "Guardando..." : "Guardar fecha"}
                </Button>
              )}
            </div>
            {dueDateNotice && (
              <p role="status" className="mt-2 text-sm font-medium text-success">{dueDateNotice}</p>
            )}
            {localErrors.general && (
              <p role="alert" className="mt-2 text-sm font-medium text-danger">{localErrors.general}</p>
            )}
          </section>
        )}

        {/* ── Lo ya abonado ──────────────────────────────────────────── */}
        <section className="px-4 sm:px-6 py-5" aria-labelledby="abonos-registrados">
          <div className="flex items-baseline justify-between mb-2">
            <h3 id="abonos-registrados" className="font-heading text-sm font-semibold text-primary dark:text-white">
              Abonos registrados
            </h3>
            {vigentes.length > 0 && (
              <span className="text-xs text-accent dark:text-slate-400 tabular-nums">{vigentes.length}</span>
            )}
          </div>
          <PaymentList payments={payments} emptyText="Aún no hay abonos registrados." onRevert={setRevertingPayment} onVoidReceipt={setVoidingPayment} />
        </section>
      </div>
      <ReversalDialog
        open={revertingPayment != null}
        title="Revertir este abono"
        description="El abono vuelve a quedar sin aplicar en su ingreso: se puede volver a repartir con el reparto correcto, o anularlo si el monto o el método en sí estaban mal. Esto no borra lo que el cliente transfirió, solo deshace cómo se aplicó."
        confirmLabel="Revertir abono"
        onConfirm={handleRevertPayment}
        onClose={() => setRevertingPayment(null)}
      />
      <ReversalDialog
        open={voidingPayment != null}
        title="Anular el ingreso de este abono"
        description={
          `Se anula todo lo que entró con este abono (${formatCurrency(voidingPayment?.receipt?.amount ?? 0)}): deja de contar como dinero recibido por esta venta. Un ingreso se anula entero, nunca a medias; si el monto estaba mal, anúlalo y registra el abono con el monto correcto.`
          + (otrasAplicaciones > 0
            ? ` Antes hay que revertir ${otrasAplicaciones === 1 ? "el otro abono que salió" : `los otros ${otrasAplicaciones} abonos que salieron`} de este mismo ingreso.`
            : "")
        }
        confirmLabel="Anular ingreso"
        onConfirm={handleVoidReceipt}
        onClose={() => setVoidingPayment(null)}
      />
    </Modal>
  );
}
