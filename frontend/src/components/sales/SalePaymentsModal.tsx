import React, { useState, useEffect, useRef } from "react";
import {
  Receipt, ShoppingBag, Wallet, Trash2,
  Plane, Hotel, Shield, Package, CheckSquare, Globe,
  Smartphone, Car, Home, Compass, Star, Utensils,
  FileCheck, BookOpen, PawPrint
} from "lucide-react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { Badge } from "../ui/Badge";
import { Input, Select, FormField } from "../ui/Form";
import * as api from "../../api";
import { formatSaleId, formatCurrency, formatDate } from "../../utils/formatters";
import { saleStatusFromPayments } from "../../utils/saleStatus";
import { Sale, Client, PaymentRecord } from "../../types";
import { PaymentAllocationEditor } from "./payments/PaymentAllocationEditor";
import { usePaymentLines } from "./payments/usePaymentLines";
import {
  type AllocationDraft, cents, draftProblem, draftToItems, draftTotal, formatPesos,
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
  onDownloadVoucher: (sale: Sale) => void;
}

// ── Mapa de iconos y colores por tipo de servicio ──────────────────────────
const SERVICE_CONFIG: Record<string, { icon: React.ReactNode; bg: string; text: string; border: string }> = {
  ticket:   { icon: <Plane size={13} />,       bg: 'bg-sky-50 dark:bg-sky-950/40',      text: 'text-sky-700 dark:text-sky-300',      border: 'border-sky-200 dark:border-sky-800/50' },
  hotel:    { icon: <Hotel size={13} />,        bg: 'bg-amber-50 dark:bg-amber-950/40',    text: 'text-amber-700 dark:text-amber-300',    border: 'border-amber-200 dark:border-amber-800/50' },
  seguros:      { icon: <Shield size={13} />,       bg: 'bg-green-50 dark:bg-green-950/40',    text: 'text-green-700 dark:text-green-300',    border: 'border-green-200 dark:border-green-800/50' },
  plan:       { icon: <Package size={13} />,      bg: 'bg-purple-50 dark:bg-purple-950/40',   text: 'text-purple-700 dark:text-purple-300',   border: 'border-purple-200 dark:border-purple-800/50' },
  checkin:      { icon: <CheckSquare size={13} />,  bg: 'bg-teal-50 dark:bg-teal-950/40',     text: 'text-teal-700 dark:text-teal-300',     border: 'border-teal-200 dark:border-teal-800/50' },
  migracion:    { icon: <Globe size={13} />,        bg: 'bg-blue-50 dark:bg-blue-950/40',     text: 'text-blue-700 dark:text-blue-300',     border: 'border-blue-200 dark:border-blue-800/50' },
  simcard:      { icon: <Smartphone size={13} />,   bg: 'bg-indigo-50 dark:bg-indigo-950/40',   text: 'text-indigo-700 dark:text-indigo-300',   border: 'border-indigo-200 dark:border-indigo-800/50' },
  autos:        { icon: <Car size={13} />,          bg: 'bg-orange-50 dark:bg-orange-950/40',   text: 'text-orange-700 dark:text-orange-300',   border: 'border-orange-200 dark:border-orange-800/50' },
  fincas:       { icon: <Home size={13} />,         bg: 'bg-lime-50 dark:bg-lime-950/40',     text: 'text-lime-700 dark:text-lime-300',     border: 'border-lime-200 dark:border-lime-800/50' },
  tour:        { icon: <Compass size={13} />,      bg: 'bg-cyan-50 dark:bg-cyan-950/40',     text: 'text-cyan-700 dark:text-cyan-300',     border: 'border-cyan-200 dark:border-cyan-800/50' },
  eventos:      { icon: <Star size={13} />,         bg: 'bg-yellow-50 dark:bg-yellow-950/40',   text: 'text-yellow-700 dark:text-yellow-300',   border: 'border-yellow-200 dark:border-yellow-800/50' },
  restaurant: { icon: <Utensils size={13} />,     bg: 'bg-rose-50 dark:bg-rose-950/40',     text: 'text-rose-700 dark:text-rose-300',     border: 'border-rose-200 dark:border-rose-800/50' },
  visas:        { icon: <FileCheck size={13} />,    bg: 'bg-violet-50 dark:bg-violet-950/40',   text: 'text-violet-700 dark:text-violet-300',   border: 'border-violet-200 dark:border-violet-800/50' },
  pasaportes:   { icon: <BookOpen size={13} />,     bg: 'bg-fuchsia-50 dark:bg-fuchsia-950/40',  text: 'text-fuchsia-700 dark:text-fuchsia-300',  border: 'border-fuchsia-200 dark:border-fuchsia-800/50' },
  mascotas:     { icon: <PawPrint size={13} />,     bg: 'bg-pink-50 dark:bg-pink-950/40',     text: 'text-pink-700 dark:text-pink-300',     border: 'border-pink-200 dark:border-pink-800/50' },
};

function ServicesList({ sale }: { sale: Sale }) {
  const services = sale.servicesSummary;

  if (services && services.length > 0) {
    return (
      <div className="flex flex-wrap gap-2 mt-1">
        {services.map((s, i) => {
          const cfg = SERVICE_CONFIG[s.tipo] ?? {
            icon: <ShoppingBag size={13} />, bg: 'bg-gray-50', text: 'text-gray-700', border: 'border-gray-200'
          };
          return (
            <div
              key={i}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold ${cfg.bg} ${cfg.text} ${cfg.border}`}
            >
              <span className="shrink-0">{cfg.icon}</span>
              <span>{s.label}</span>
              {s.detail && <span className="font-normal opacity-70">· {s.detail}</span>}
            </div>
          );
        })}
      </div>
    );
  }

  // Fallback a observaciones texto
  if (sale.observations) {
    return (
      <div className="bg-white p-3 rounded-lg border border-gray-100 max-h-24 overflow-y-auto custom-scrollbar mt-1">
        <ul className="space-y-1">
          {sale.observations.split('\n').filter(l => l.trim()).map((line, i) => (
            <li key={i} className="flex items-start gap-2 text-sm text-gray-700">
              <div className="w-1.5 h-1.5 rounded-full bg-accent mt-1.5 shrink-0" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <p className="text-gray-500 italic text-sm mt-1">Sin servicios registrados</p>
  );
}

export default function SalePaymentsModal({
  isOpen,
  onClose,
  sale: saleProp,
  puedeBorrarAbonos,
  onUpdateSale,
  onRegisterPayment,
  onDeletePayment,
  onDownloadVoucher,
}: SalePaymentsModalProps) {
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [newPayment, setNewPayment] = useState({
    method: "Efectivo",
    reference: "",
  });
  // Spec 069: el abono se escribe repartido por servicio; su monto es la suma del reparto.
  const [reparto, setReparto] = useState<AllocationDraft>({});
  const [errorAbono, setErrorAbono] = useState<string | null>(null);
  const [registrando, setRegistrando] = useState(false);
  const [localCreditDueDate, setLocalCreditDueDate] = useState<string>("");
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);

  const saleId = saleProp?.id ?? null;
  const { lines, error: errorLineas, reload: recargarLineas } = usePaymentLines(saleId, isOpen);

  // Sync payments, status and credit limits from pre-loaded sale data
  useEffect(() => {
    if (saleProp) {
      setPayments((saleProp.payments as PaymentRecord[]) || []);
      setLocalCreditDueDate(
        saleProp.creditDueDate
          ? new Date(saleProp.creditDueDate).toISOString().split("T")[0]
          : ""
      );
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

  // Sin abono optimista: el reparto lo comprueba el servidor contra lo ya abonado a cada servicio, y un rechazo
  // tiene que decir por qué en lugar de hacer desaparecer la fila.
  const handleAddPayment = async () => {
    const problema = draftProblem(lines, reparto);
    if (problema) { setErrorAbono(problema); return; }
    const amount = draftTotal(reparto);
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
        allocations: draftToItems(reparto).map(a => ({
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
   * vencimiento del crédito.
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
      onClose();
    } catch (err) {
      // Antes era un `console.error`: la ventana se quedaba abierta sin decir
      // nada y no había forma de saber que había fallado.
      setLocalErrors({
        general: err instanceof Error ? err.message : "No se pudo guardar el cambio",
      });
    } finally {
      setIsSaving(false);
    }
  };


  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Gestión de Abonos y Pagos"
      size="lg"
      footer={
        <>
           <Button 
            variant="outline" 
            onClick={onClose} 
            className="px-8 border-gray-200 text-gray-500 hover:bg-gray-50 font-medium"
            disabled={isSaving}
          >
            Cancelar
          </Button>
          <Button 
            onClick={handleUpdate} 
            className="px-8 font-medium bg-[#0b396b] hover:bg-[#072445] disabled:bg-slate-400 disabled:hover:bg-slate-400 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isSaving}
          >
            {isSaving ? "Actualizando..." : "Actualizar"}
          </Button>
        </>
      }
    >
      <div className="space-y-6">
          {/* Sección Resumen Solo Lectura */}
          <div className="bg-gray-50 p-5 rounded-xl border border-gray-200 shadow-sm">
            <div className="flex justify-between items-center mb-4 pb-3 border-b border-gray-200">
              <h4 className="font-bold text-primary flex items-center gap-2">
                <Receipt size={18} /> Resumen de Venta #{formatSaleId(sale.numero ?? sale.id)}
              </h4>
              {/* El estado del listado puede llevar minutos en memoria; el
                  derivado de los abonos que se están viendo, no. */}
              <Badge variant={estado as typeof sale.status}>{ETIQUETA_ESTADO[estado]}</Badge>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
              <div>
                <span className="text-gray-500 block text-xs font-medium mb-0.5">
                  Fecha de Emisión
                </span>
                <span className="font-semibold text-gray-800">
                  {formatDate(sale.date)}
                </span>
              </div>
              <div>
                <span className="text-gray-500 block text-xs font-medium mb-0.5">
                  Cliente
                </span>
                <span className="font-semibold text-gray-800">
                  {sale.clientName}
                </span>
              </div>
              <div>
                <span className="text-gray-500 block text-xs font-medium mb-0.5">
                  Asesor
                </span>
                <span className="font-semibold text-gray-800">
                  {sale.asesorName}
                </span>
              </div>
              {sale.commissionAgentName && (
                <div>
                  <span className="text-gray-500 block text-xs font-medium mb-0.5">
                    Comisionista
                  </span>
                  <span className="font-semibold text-gray-800">
                    {sale.commissionAgentName}
                  </span>
                </div>
              )}
              <div className="col-span-2 sm:col-span-3 pt-3 mt-1 border-t border-gray-100">
                <span className="text-gray-500 text-xs font-bold uppercase tracking-wider mb-2 flex items-center gap-1">
                  <ShoppingBag size={14} className="text-accent" /> Servicios incluidos
                </span>
                <ServicesList sale={sale} />
              </div>
            </div>
          </div>

          {/* Fila de Finanzas */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 bg-white dark:bg-slate-800/80 p-4 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm">
            <div>
              <p className="text-xs font-bold text-gray-500 dark:text-slate-400 uppercase tracking-widest">
                Valor Final
              </p>
              <p className="text-lg font-black text-gray-800 dark:text-white">
                {formatCurrency(sale.total)}
              </p>
            </div>
            <div>
              <p className="text-xs font-bold text-gray-500 dark:text-slate-400 uppercase tracking-widest">
                Pago Proveedores
              </p>
              <p className="text-lg font-black text-rose-600 dark:text-rose-400">
                {formatCurrency(sale.supplierCost || 0)}
              </p>
            </div>
            <div>
              <p className="text-xs font-bold text-gray-500 dark:text-slate-400 uppercase tracking-widest">
                Ganancias Oficina
              </p>
              <p className="text-lg font-black text-emerald-600 dark:text-emerald-400">
                {formatCurrency(
                  // TA neta menos comisión, nunca TA+IVA: el IVA no es
                  // ingreso de la agencia, se traslada al Estado.
                  (sale.ta || 0) - (sale.commissionAgentNetPayment || 0),
                )}
              </p>
            </div>
            <div>
              <p className="text-xs font-bold text-gray-500 dark:text-slate-400 uppercase tracking-widest">
                Pagado por Cliente
              </p>
              <p className="text-lg font-black text-blue-600 dark:text-blue-400">
                {formatCurrency(totalPaidAmount)}
              </p>
            </div>
          </div>


          <div className="mt-2 border-t border-gray-200 dark:border-slate-700 pt-6 space-y-6">
            <h3 className="text-lg font-black text-primary dark:text-white flex items-center gap-2">
              <Wallet className="text-accent dark:text-teal-400" size={20} />
              Gestión de Pagos y Abonos
            </h3>

            <div className="grid grid-cols-3 gap-4">
              <div className="bg-gray-50 dark:bg-slate-800/80 p-4 rounded-xl border border-gray-200 dark:border-slate-700 shadow-sm">
                <p className="text-xs font-bold text-gray-500 dark:text-slate-400 uppercase tracking-widest">
                  Valor a Pagar
                </p>
                <p className="text-xl font-black text-gray-800 dark:text-white mt-1">
                  {formatCurrency(totalSaleAmount)}
                </p>
              </div>
              <div className="bg-blue-50 dark:bg-blue-950/30 p-4 rounded-xl border border-blue-100 dark:border-blue-900/40 shadow-sm">
                <p className="text-xs font-bold text-blue-600 dark:text-blue-400 uppercase tracking-widest">
                  Total Pagado
                </p>
                <p className="text-xl font-black text-blue-700 dark:text-blue-300 mt-1">
                  {formatCurrency(totalPaidAmount)}
                </p>
              </div>
              <div
                className={`p-4 rounded-xl border shadow-sm ${remainingBalance > 0 ? "bg-red-50 dark:bg-red-950/30 border-red-100 dark:border-red-900/40" : "bg-green-50 dark:bg-green-950/30 border-green-100 dark:border-green-900/40"}`}
              >
                <p className={`text-xs font-bold uppercase tracking-widest ${remainingBalance > 0 ? "text-red-600 dark:text-red-400" : "text-green-600 dark:text-green-400"}`}>
                  {remainingBalance > 0 ? "Pendiente por Pagar" : "Estado de Cobro"}
                </p>
                <p className={`text-xl font-black mt-1 ${remainingBalance > 0 ? "text-red-700 dark:text-red-300" : "text-green-700 dark:text-green-300"}`}>
                  {remainingBalance > 0 ? formatCurrency(remainingBalance) : "Totalmente Pagado"}
                </p>
              </div>
            </div>

            {/* B. Formulario de Agregar Nuevo Abono */}
            {remainingBalance > 0 && sale.status !== "pagado" && (
              <div className="bg-white p-5 rounded-xl border border-blue-100 shadow-sm relative overflow-hidden">
                <div className="absolute top-0 left-0 w-1 h-full bg-blue-500"></div>
                <h4 className="text-sm font-bold text-gray-800 mb-4">
                  Registrar Nuevo Abono
                </h4>
                <div className="space-y-4">
                  <div>
                    <p className="text-xs font-bold text-gray-600 mb-2">Cuánto va al proveedor y cuánto a la agencia</p>
                    {errorLineas ? (
                      <p role="alert" className="text-xs font-semibold text-red-600">{errorLineas}</p>
                    ) : (
                      <PaymentAllocationEditor lines={lines} value={reparto} onChange={(v) => { setReparto(v); setErrorAbono(null); }} disabled={registrando} />
                    )}
                  </div>
                  <div className="flex flex-col sm:flex-row items-end gap-3">
                    <div className="flex-1 w-full">
                      <label className="text-xs font-bold text-gray-600 mb-1 block">
                        Método de pago
                      </label>
                      <Select
                        value={newPayment.method}
                        onChange={(e) => setNewPayment({ ...newPayment, method: e.target.value })}
                        options={[
                          { value: "Efectivo", label: "Efectivo" },
                          { value: "Transferencia", label: "Transferencia" },
                          { value: "Tarjeta de Crédito", label: "Tarjeta de Crédito" },
                        ]}
                      />
                    </div>
                    <div className="flex-1 w-full">
                      <label className="text-xs font-bold text-gray-600 mb-1 block">
                        Ref. / Comprobante <span className="font-normal text-xs text-gray-500">(Opcional)</span>
                      </label>
                      <Input
                        value={newPayment.reference}
                        onChange={(e) => setNewPayment({ ...newPayment, reference: e.target.value })}
                        placeholder="Nro. Transferencia"
                      />
                    </div>
                    <Button
                      type="button"
                      onClick={handleAddPayment}
                      className="mb-0.5 w-full sm:w-auto whitespace-nowrap"
                      disabled={registrando || draftTotal(reparto) <= 0}
                    >
                      {registrando ? "Registrando..." : `Registrar abono de ${formatPesos(draftTotal(reparto))}`}
                    </Button>
                  </div>
                  {errorAbono && (
                    <p role="alert" className="text-xs text-red-500 font-bold">{errorAbono}</p>
                  )}
                </div>
              </div>
            )}

            {/* C. Historial de Pagos */}
            <div>
              <h4 className="text-sm font-bold text-gray-700 mb-3">
                Historial de Pagos
              </h4>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-2 custom-scrollbar">
                {payments.length > 0 ? (
                  payments.map((p, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between p-3 bg-gray-50 hover:bg-gray-100 transition-colors rounded-xl border border-gray-200"
                    >
                      <div className="flex items-center gap-4">
                        <div className="bg-white p-2 rounded-lg border border-gray-200 text-gray-500">
                          <Receipt size={16} />
                        </div>
                        <div className="flex flex-col">
                          <span className="font-bold text-gray-800 text-sm">
                            {formatCurrency(p.amount)}
                          </span>
                          <p className="text-xs font-bold text-gray-800">{p.method}</p>
                          {p.reference && (
                            <p className="text-xs text-gray-500">Ref: {p.reference}</p>
                          )}
                          {/* Spec 069: a qué servicios fue y en qué partes; los anteriores no tienen reparto. */}
                          {(p.allocations || []).length === 0 ? (
                            <p className="text-xs font-semibold text-amber-700">Sin repartir</p>
                          ) : (
                            <ul className="mt-1 space-y-0.5 text-xs text-gray-600 tabular-nums">
                              {(p.allocations || []).map(a => (
                                <li key={a.lineId}>
                                  {a.lineName || "Servicio"}: proveedor {formatPesos(a.supplierAmount)} · agencia {formatPesos(a.agencyAmount)}
                                </li>
                              ))}
                            </ul>
                          )}
                          <p className="text-xs text-gray-500">
                            {formatDate(p.date)}
                          </p>
                        </div>
                      </div>
                      <div className="flex gap-2 items-center mt-2 sm:mt-0">
                        {puedeBorrarAbonos && sale.status !== "pagado" && (
                          <Button
                            variant="outline"
                            size="sm"
                            type="button"
                            className="text-xs py-1.5 px-2 h-auto border-red-200 text-red-500 hover:bg-red-50 hover:border-red-300"
                            onClick={() => handleDeletePayment(p.id)}
                            title="Eliminar abono"
                          >
                            <Trash2 size={14} />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-gray-500 italic p-4 text-center bg-gray-50 rounded-xl border border-dashed border-gray-200">
                    No hay pagos registrados para esta venta.
                  </p>
                )}
              </div>
            </div>
            {/* Lo editable de la cabecera —la fecha de vencimiento— y el estado,
                que se muestra porque lo calculan los pagos. */}
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 shadow-sm mb-4 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <span className="block text-xs font-medium text-gray-500 mb-0.5">
                    Estado de la venta
                  </span>
                  <span className="font-semibold text-gray-800">{ETIQUETA_ESTADO[estado]}</span>
                </div>
                <span className="text-xs text-gray-500 text-right max-w-[14rem]">
                  Lo calculan los pagos registrados; no se elige a mano.
                </span>
              </div>

              {remainingBalance > 0 && (
                <FormField
                  label="Vencimiento del crédito *"
                  error={localErrors.creditDueDate}
                >
                  <Input
                    type="date"
                    value={localCreditDueDate}
                    onChange={(e) => {
                      setLocalCreditDueDate(e.target.value);
                      if (localErrors.creditDueDate) setLocalErrors({});
                    }}
                    error={localErrors.creditDueDate}
                  />
                </FormField>
              )}

              {localErrors.general && (
                <p role="alert" className="text-sm font-medium text-red-600">
                  {localErrors.general}
                </p>
              )}
            </div>

            {/* Barra de progreso de pago */}
            {(() => {
              const progress =
                totalSaleAmount > 0
                  ? Math.min(
                      100,
                      Math.round((totalPaidAmount / totalSaleAmount) * 100),
                    )
                  : 0;
              return (
                <div className="mt-5 pt-4 border-t border-gray-200">
                  <div className="flex justify-between text-xs font-bold text-gray-500 mb-1.5 uppercase tracking-wider">
                    <span>Progreso de Pago</span>
                    <span
                      className={
                        progress === 100 ? "text-green-600" : "text-blue-600"
                      }
                    >
                      {progress}%
                    </span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-2.5 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-500 ${progress === 100 ? "bg-green-500" : "bg-blue-500"}`}
                      style={{ width: `${progress}%` }}
                    ></div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
    </Modal>
  );
}
