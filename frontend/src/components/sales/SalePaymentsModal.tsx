import { useState, useEffect, useRef } from "react";
import { Trash2 } from "lucide-react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { Badge } from "../ui/Badge";
import { Input, Select, FormField } from "../ui/Form";
import * as api from "../../api";
import { formatSaleId, formatCurrency, formatDate, todayInBogota } from "../../utils/formatters";
import { DatePicker } from "./forms/TicketForm";
import { saleStatusFromPayments } from "../../utils/saleStatus";
import { Sale, PaymentRecord } from "../../types";
import { PaymentAllocationEditor } from "./payments/PaymentAllocationEditor";
import { usePaymentLines } from "./payments/usePaymentLines";
import { UnallocatedPaymentField } from "./payments/UnallocatedPaymentField";
import {
  type AllocationDraft, cents, draftProblem, draftToItems, draftTotal, formatPesos, onlyUnclassifiedLeft,
} from "../../utils/paymentAllocation";

const ETIQUETA_ESTADO: Record<string, string> = {
  pagado: "Finalizada",
  abonado: "Abonada",
  credito: "Crédito",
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
  /** Editar ventas en 'all': el mismo permiso con el que el servidor deja borrar un abono. */
  puedeBorrarAbonos: boolean;
  onUpdateSale?: (id: number, data: any) => void;
  /** Spec 069: `{ amount, method, reference, allocations: [{ lineId, supplierAmount, agencyAmount }] }`. */
  onRegisterPayment: (saleId: number, data: Record<string, unknown>) => Promise<any>;
  onDeletePayment: (saleId: number, paymentId: string) => Promise<void>;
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
  puedeBorrarAbonos,
  onUpdateSale,
  onRegisterPayment,
  onDeletePayment,
}: SalePaymentsModalProps) {
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [newPayment, setNewPayment] = useState({
    method: "Efectivo",
    reference: "",
  });
  // Spec 069: el abono se escribe repartido por servicio; su monto es la suma del reparto.
  const [reparto, setReparto] = useState<AllocationDraft>({});
  // Venta antigua sin desglose (decisión 5a): el monto se escribe directo y va sin repartir.
  const [unallocatedAmount, setUnallocatedAmount] = useState("");
  const [errorAbono, setErrorAbono] = useState<string | null>(null);
  const [registrando, setRegistrando] = useState(false);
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
    setUnallocatedAmount("");
    setNewPayment({ method: "Efectivo", reference: "" });
    setErrorAbono(null);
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

  const totalSaleAmount = saleProp?.total || 0;
  const totalPaidAmount = payments.reduce((acc, p) => acc + p.amount, 0);
  const remainingBalance = totalSaleAmount - totalPaidAmount;

  // El estado no se elige: lo dicen los pagos.
  //
  // Aquí había un desplegable "Estado de la Venta *" que no podía cambiar
  // nada: un efecto lo forzaba al valor que sale del dinero, `getStatusOptions`
  // solo ofrecía ese mismo valor, y el PUT al que se enviaba lo ignoraba. Tres
  // capas para no mover un dato.
  //
  // La regla es la del backend (`saleStatusFromPayments`), para que la interfaz
  // no anuncie un estado distinto del que va a quedar guardado.
  const estado = saleStatusFromPayments(totalPaidAmount, totalSaleAmount);

  if (!isOpen || !saleProp) return null;

  const sale = saleProp;
  const servicesLine = servicesText(sale);
  const dueDateChanged = localCreditDueDate !== savedDueDate;
  // Con el estado de los abonos recién leídos, no con el de la fila del listado, que puede llevar minutos en memoria.
  const canAddPayment = remainingBalance > 0 && estado !== "pagado";
  const unallocated = linesLoaded && onlyUnclassifiedLeft(lines);
  const paymentAmount = unallocated ? cents(unallocatedAmount) : draftTotal(reparto);

  // Sin abono optimista: el reparto lo comprueba el servidor contra lo ya abonado a cada servicio, y un rechazo
  // tiene que decir por qué en lugar de hacer desaparecer la fila.
  const handleAddPayment = async () => {
    const problema = unallocated
      ? (paymentAmount > 0 ? null : "Escribe el monto del abono")
      : draftProblem(lines, reparto);
    if (problema) { setErrorAbono(problema); return; }
    const amount = paymentAmount;
    if (amount > cents(remainingBalance)) {
      setErrorAbono(`El abono supera el saldo restante de ${formatCurrency(remainingBalance)}.`);
      return;
    }
    setRegistrando(true);
    setErrorAbono(null);
    try {
      const result = await onRegisterPayment(sale.id, {
        amount,
        method: newPayment.method,
        reference: newPayment.reference || undefined,
        allocations: unallocated ? [] : draftToItems(reparto).map(a => ({
          lineId: a.key, supplierAmount: a.supplierAmount, agencyAmount: a.agencyAmount,
        })),
      });
      const nombres = new Map(lines.map(l => [l.key, l.name]));
      const pago: PaymentRecord = {
        ...result.payment,
        allocations: (result.payment?.allocations || []).map((a: any) => ({ ...a, lineName: nombres.get(a.lineId) })),
      };
      setPayments(prev => [...prev, pago]);
      setNewPayment({ method: "Efectivo", reference: "" });
      setReparto({});
      setUnallocatedAmount("");
      recargarLineas();
    } catch (err: any) {
      setErrorAbono(err?.response?.data?.error?.message || "No se pudo registrar el abono.");
    } finally {
      setRegistrando(false);
    }
  };

  const handleDeletePayment = (paymentId: string) => {
    // Optimistic: remove immediately
    const removed = payments.find(p => p.id === paymentId);
    setPayments(prev => prev.filter(p => p.id !== paymentId));

    // Fire-and-forget: sync with server
    onDeletePayment(sale.id, paymentId).then(recargarLineas).catch(() => {
      // Rollback on error
      if (removed) setPayments(prev => [...prev, removed].sort((a, b) =>
        new Date(a.date).getTime() - new Date(b.date).getTime()
      ));
    });
  };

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

        {/* ── Registrar un abono, repartido por servicio (spec 069) ──── */}
        {canAddPayment && (
          <section className="px-4 sm:px-6 py-5" aria-labelledby="abono-nuevo">
            <h3 id="abono-nuevo" className="font-heading text-sm font-semibold text-primary dark:text-white">
              Registrar abono
            </h3>
            {!unallocated && (
              <p className="mt-0.5 mb-3 text-xs text-accent dark:text-slate-400">
                Por cada servicio, cuánto va al proveedor y cuánto a la agencia. El abono es la suma.
              </p>
            )}
            {errorLineas ? (
              <p role="alert" className="text-sm font-medium text-danger">{errorLineas}</p>
            ) : unallocated ? (
              <div className="mt-1.5">
                <UnallocatedPaymentField value={unallocatedAmount} onChange={(v) => { setUnallocatedAmount(v); setErrorAbono(null); }} pending={remainingBalance} disabled={registrando} />
              </div>
            ) : (
              <PaymentAllocationEditor lines={lines} value={reparto} onChange={(v) => { setReparto(v); setErrorAbono(null); }} disabled={registrando} />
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
                disabled={registrando || paymentAmount <= 0}
              >
                {registrando ? "Registrando..." : `Registrar ${formatPesos(paymentAmount)}`}
              </Button>
            </div>
            {errorAbono && (
              <p role="alert" className="mt-2 text-sm font-medium text-danger">{errorAbono}</p>
            )}
          </section>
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
            {payments.length > 0 && (
              <span className="text-xs text-accent dark:text-slate-400 tabular-nums">{payments.length}</span>
            )}
          </div>
          {payments.length > 0 ? (
            <ul className="divide-y divide-gray-border dark:divide-slate-800">
              {payments.map((p, i) => (
                <li key={p.id || i} className="flex items-start justify-between gap-4 py-3">
                  <div className="min-w-0 text-sm">
                    <p className="text-primary dark:text-white">
                      <span className="font-medium">{p.method}</span>
                      <span className="mx-1.5 text-accent">·</span>
                      <span className="text-accent dark:text-slate-400">{formatDate(p.date)}</span>
                    </p>
                    {p.reference && (
                      <p className="text-xs text-accent dark:text-slate-400">Ref. {p.reference}</p>
                    )}
                    {/* Spec 069: a qué servicios fue y en qué partes; los anteriores no tienen reparto. */}
                    {(p.allocations || []).length === 0 ? (
                      <p className="mt-1 text-xs text-warning">Sin repartir</p>
                    ) : (
                      <ul className="mt-1 space-y-0.5 text-xs text-accent dark:text-slate-400 tabular-nums">
                        {(p.allocations || []).map(a => (
                          <li key={a.lineId}>
                            <span className="text-primary dark:text-slate-300">{a.lineName || "Servicio"}</span>
                            {": "}proveedor {formatPesos(a.supplierAmount)} · agencia {formatPesos(a.agencyAmount)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-sm font-semibold text-primary dark:text-white tabular-nums">
                      {formatCurrency(p.amount)}
                    </span>
                    {puedeBorrarAbonos && estado !== "pagado" && (
                      <button
                        type="button"
                        onClick={() => handleDeletePayment(p.id)}
                        aria-label={`Eliminar abono de ${formatCurrency(p.amount)}`}
                        title="Eliminar abono"
                        className="p-1.5 rounded-md text-accent hover:text-danger hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight/50"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-accent dark:text-slate-400">Aún no hay abonos registrados.</p>
          )}
        </section>
      </div>
    </Modal>
  );
}
