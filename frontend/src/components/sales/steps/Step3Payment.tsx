import { useState, useEffect, useCallback } from "react";
import { Plus, Trash2, Info, AlertTriangle, CheckCircle } from "lucide-react";
import { FormField, Input, Select, Textarea, Combobox, CurrencyInput } from "../../ui/Form";
import { AsyncCombobox } from "../../ui/AsyncCombobox";
import * as api from "../../../api";
import { Button } from "../../ui/Button";
import { SectionHeading } from "../../ui/SectionHeading";
import { DatePicker } from "../forms/TicketForm";
import { todayStr, todayInBogota, formatDate } from "../../../utils/formatters";
import type { WizardFormData, SetField } from "../wizardData";
import type { AppData } from "../../../types";
import { usePermissions } from "../../../context/PermissionsContext";

interface Props { form: WizardFormData; set: SetField; data: AppData; errors: Record<string, string> }

export function Step3Payment({ form, set, data, errors }: Props) {
  // Sin ver responsables no se ofrece el campo: la búsqueda daría 403 y el servidor tampoco deja
  // asignar uno a la venta (spec 026).
  const { scopeOf } = usePermissions();
  const verResponsables = scopeOf("responsables", "view") !== "none";
  // Spec 047: con «Registrar con fecha anterior», la venta puede llevar un día pasado (carga de ventas antiguas)
  // y cada abono su propio día, entre el de la venta y hoy. Sin el permiso, todo queda con la fecha de hoy.
  const canBackdate = scopeOf("sales", "backdate") === "all";
  const today = todayInBogota();
  const isBackdated = canBackdate && !!form.saleDate && form.saleDate < today;
  const [payDate, setPayDate] = useState("");
  // Los responsables se buscan en el servidor: el catálogo ya no viaja entero.
  const buscarResponsables = useCallback(async (q: string) => {
    const res = await api.listResponsables({ search: q || undefined, perPage: 20, status: 'active' });
    return (res?.data || []).map((r: any) => ({ value: r.name, label: r.name, data: r }));
  }, []);

  // Local state for the new payment item being added
  const [payMethodId, setPayMethodId] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [payReference, setPayReference] = useState("");
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [isTouched, setIsTouched] = useState(false);

  const totalSale = Number(form.total) || 0;
  const paymentsList = form.payments || [];
  const totalPaid = paymentsList.reduce((sum: number, p: any) => sum + Number(p.amount), 0);
  const remaining = totalSale - totalPaid;

  // Autofill amount with remaining balance when payment method is selected (triggered once per selection)
  useEffect(() => {
    if (payMethodId && remaining > 0) {
      setPayAmount(remaining.toString());
      setIsTouched(true); // User selected a method, start live validation
    }
  }, [payMethodId]);

  // Live real-time validation
  useEffect(() => {
    if (!isTouched) return;

    const newErrors: Record<string, string> = {};
    if (!payMethodId) {
      newErrors.method = "Seleccione una forma de cobro.";
    }

    const amt = Number(payAmount) || 0;
    if (!payAmount) {
      newErrors.amount = "El monto es obligatorio.";
    } else if (amt <= 0) {
      newErrors.amount = "El monto debe ser mayor a cero.";
    } else if (amt > remaining + 0.01) {
      newErrors.amount = `El monto no puede superar el saldo restante ($${remaining.toLocaleString("es-CO")}).`;
    }

    setLocalErrors(newErrors);
  }, [payAmount, payMethodId, remaining, isTouched]);


  const handleAddPayment = () => {
    setIsTouched(true);

    const newErrors: Record<string, string> = {};
    if (!payMethodId) {
      newErrors.method = "Seleccione una forma de cobro.";
    }

    const amt = Number(payAmount) || 0;
    if (!payAmount) {
      newErrors.amount = "El monto es obligatorio.";
    } else if (amt <= 0) {
      newErrors.amount = "El monto debe ser mayor a cero.";
    } else if (amt > remaining + 0.01) {
      newErrors.amount = `El monto no puede superar el saldo restante ($${remaining.toLocaleString("es-CO")}).`;
    }

    if (Object.keys(newErrors).length > 0) {
      setLocalErrors(newErrors);
      return;
    }

    const selectedMethod = data.config.paymentMethods.find(
      (p: any) => String(p.id) === String(payMethodId)
    );

    const newPayment = {
      amount: amt,
      methodId: payMethodId,
      methodName: selectedMethod ? selectedMethod.name : "Otro",
      reference: payReference,
      ...(isBackdated && payDate ? { date: payDate } : {}),
    };

    set("payments", [...paymentsList, newPayment]);

    // Reset local inputs
    setPayMethodId("");
    setPayAmount("");
    setPayReference("");
    setPayDate("");
    setIsTouched(false);
    setLocalErrors({});
  };

  const handleRemovePayment = (index: number) => {
    const updated = [...paymentsList];
    updated.splice(index, 1);
    set("payments", updated);
  };

  // Automated state handler based on payment progress
  useEffect(() => {
    if (totalSale === 0) return;

    if (totalPaid === 0) {
      if (form.status !== "credito") {
        set("status", "credito");
        set("isCredit", true);
      }
    } else if (totalPaid >= totalSale) {
      if (form.status !== "pagado") {
        set("status", "pagado");
        set("isCredit", false);
      }
    } else {
      // Partial payment: if currently on completed (pagado) state, force it back to abonado (Abonada)
      if (form.status !== "abonado" && form.status !== "credito") {
        set("status", "abonado");
        set("isCredit", true);
      }
    }
  }, [totalPaid, totalSale, form.status, set]);

  const getStatusOptions = () => {
    if (totalSale > 0 && totalPaid >= totalSale) {
      return [{ value: "pagado", label: "Completada" }];
    }
    if (totalPaid > 0 && totalPaid < totalSale) {
      return [
        { value: "credito", label: "Crédito" },
        { value: "abonado", label: "Abonada" },
      ];
    }
    return [{ value: "credito", label: "Crédito" }];
  };

  return (
    <div className="space-y-6">
      <SectionHeading className="!mb-0" description="Comentarios de la venta y distribución de formas de pago.">
        Observaciones y pagos
      </SectionHeading>

      {/* PANEL DE PAGOS MÚLTIPLES */}
      <div className="bg-white border border-gray-border rounded-xl p-5 space-y-4">
        <SectionHeading
          as="h4"
          className="!mb-0"
          actions={
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {paymentsList.length === 1 ? "1 pago registrado" : `${paymentsList.length} pagos registrados`}
            </span>
          }
        >
          Distribución de pagos del cliente
        </SectionHeading>

        {/* Tabla de Pagos Agregados */}
        {paymentsList.length > 0 ? (
          <div className="bg-white rounded-lg border border-gray-border overflow-x-auto">
            <table className="w-full min-w-[28rem] text-left text-xs border-collapse">
              <thead>
                <tr className="text-slate-500 dark:text-slate-400 font-semibold border-b border-gray-border">
                  <th className="px-4 py-3 text-left">Forma de cobro</th>
                  <th className="px-4 py-3 text-left">Referencia</th>
                  {isBackdated && <th className="px-4 py-3 text-left">Fecha</th>}
                  <th className="px-4 py-3 text-left">Monto</th>
                  <th className="px-4 py-3 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paymentsList.map((p: any, idx: number) => (
                  <tr key={idx}>
                    <td className="px-4 py-3 font-semibold text-slate-700">
                      {p.methodName}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {p.reference || "-"}
                    </td>
                    {isBackdated && (
                      <td className="px-4 py-3 text-xs text-slate-600">{formatDate(p.date || form.saleDate)}</td>
                    )}
                    <td className="px-4 py-3 text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums">
                      ${p.amount.toLocaleString("es-CO")}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleRemovePayment(idx)}
                        className="text-slate-500 hover:text-red-600 p-1.5 rounded-lg hover:bg-red-50 transition-colors"
                        title="Eliminar pago"
                        aria-label="Eliminar pago"
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-6 rounded-lg border border-dashed border-gray-border flex flex-col items-center justify-center text-center">
            <AlertTriangle className="text-amber-600 mb-2" size={20} aria-hidden="true" />
            <p className="text-xs font-medium text-slate-600">No hay pagos registrados aún</p>
            <p className="text-xs text-slate-500 mt-0.5">La venta se registrará bajo el estado inicial de "Crédito"</p>
          </div>
        )}

        {/* Sección para agregar pagos (se muestra solo si hay saldo restante) */}
        {remaining > 0.01 ? (
          <div className="rounded-lg border border-gray-border p-4 space-y-4">
            <h5 className="text-sm font-semibold text-[var(--color-text-main)]">Registrar nuevo abono</h5>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <FormField label="Forma de cobro" error={localErrors.method}>
                <Combobox
                  value={payMethodId}
                  onChange={(val) => {
                    setPayMethodId(val);
                    setIsTouched(true);
                  }}
                  options={data.config.paymentMethods.map((p: any) => ({
                    value: String(p.id),
                    label: p.name,
                  }))}
                  placeholder="Selecciona forma de cobro..."
                  error={localErrors.method}
                />
              </FormField>

              <FormField label="Monto" error={localErrors.amount}>
                <CurrencyInput
                  value={payAmount}
                  onChange={(val) => {
                    setPayAmount(val);
                    setIsTouched(true);
                  }}
                  placeholder="Ej. 500.000"
                  error={localErrors.amount}
                />
              </FormField>

              <FormField label={<span>Ref. / comprobante <span className="font-normal text-xs text-slate-500">(Opcional)</span></span>}>
                <Input
                  value={payReference}
                  onChange={(e) => setPayReference(e.target.value)}
                  placeholder="Nro. Transferencia"
                />
              </FormField>

              {isBackdated && (
                <FormField label={<span>Fecha del abono <span className="font-normal text-xs text-slate-500">(vacía = la de la venta)</span></span>}>
                  <DatePicker
                    value={payDate}
                    onChange={setPayDate}
                    min={form.saleDate}
                    max={today}
                    fieldName="Fecha del abono"
                    popoverDirection="up"
                  />
                </FormField>
              )}
            </div>

            <div className="flex justify-end pt-1">
              <Button type="button" size="sm" onClick={handleAddPayment}>
                <Plus size={14} className="mr-1" /> Agregar
              </Button>
            </div>
          </div>
        ) : (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200 p-4 rounded-lg flex items-center gap-3">
            <CheckCircle className="text-emerald-600 shrink-0" size={20} aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold">Pago completo</p>
              <p className="text-xs">El valor total de la venta ha sido completamente cubierto por los pagos registrados.</p>
            </div>
          </div>
        )}

        {/* Resumen de Estado de Cobro */}
        <dl className="grid grid-cols-3 gap-3 border-t border-gray-border pt-4">
          <div>
            <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Total venta</dt>
            <dd className="text-sm font-bold tabular-nums text-[var(--color-text-main)]">${totalSale.toLocaleString("es-CO")}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Total abonado</dt>
            <dd className="text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">${totalPaid.toLocaleString("es-CO")}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Saldo restante</dt>
            <dd className={`text-sm font-bold tabular-nums ${remaining > 0.01 ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400"}`}>
              ${remaining.toLocaleString("es-CO")}
            </dd>
          </div>
        </dl>
      </div>

      {/* CONFIGURACIÓN DEL ESTADO Y CRÉDITO */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormField label="Estado de la venta *" error={errors.status}>
          <Combobox
            value={form.status}
            onChange={(val) => {
              set("status", val);
              set("isCredit", val === "credito" || val === "abonado");
            }}
            placeholder="Selecciona un estado..."
            options={getStatusOptions()}
            error={errors.status}
          />
        </FormField>

        {(form.status === "credito" || form.status === "abonado") && (
          <FormField label="Fecha límite del crédito *" error={errors.creditDueDate}>
            <DatePicker
              value={form.creditDueDate}
              onChange={(val) => set("creditDueDate", val)}
              min={todayStr()}
              fieldName="Fecha límite del crédito"
              popoverDirection="up"
              textClassName=""
            />
          </FormField>
        )}

        {/* Responsable (Sólo si es crédito o abonado) */}
        {verResponsables && (form.status === "credito" || form.status === "abonado") && (
          <FormField label="Deudor">
            <AsyncCombobox
              value={form.responsableName || ""}
              onChange={(val, opt) => {
                set("responsableId", opt?.data ? String(opt.data.id) : "");
                set("responsableName", val);
              }}
              fetchOptions={buscarResponsables}
              placeholder="Escribe para buscar un deudor..."
              emptyText="Ningún deudor coincide"
            />
          </FormField>
        )}
      </div>

      {/* Sección Comisionista */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 bg-white border border-gray-border p-4 rounded-xl">
        {form.commissionAgentId ? (
          <SectionHeading as="h4" className="md:col-span-2">Comisionista: {form.commissionAgentName}</SectionHeading>
        ) : (
          <SectionHeading as="h4" className="md:col-span-2 !mb-0" description="Sin comisionista externo asignado a esta operación.">
            Venta directa
          </SectionHeading>
        )}

        {form.commissionAgentId && (
          <>
            <FormField label="% comisión bruta (sobre la ganancia)">
              <Input
                type="number"
                className="[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                value={form.commissionAgentPercentage}
                onChange={(e) => {
                  let val = e.target.value;
                  let percentage = parseFloat(val) || 0;
                  if (percentage < 0) percentage = 0;
                  if (percentage > 100) { percentage = 100; val = "100"; }
                  
                  const ta = parseFloat(form.ta) || 0;
                  const gross = ta * (percentage / 100);
                  
                  const retention = parseFloat(form.commissionAgentRetentionPercentage) || 0;
                  const net = gross * (1 - retention / 100);
                  
                  set("commissionAgentPercentage", val);
                  set("commissionAgentAmount", gross.toString());
                  set("commissionAgentNetPayment", net.toString());
                }}
                min="0"
                max="100"
                step="0.01"
                placeholder="Ej. 10"
              />
            </FormField>
            <FormField label="% retención para oficina">
              <Input
                type="number"
                className="[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                value={form.commissionAgentRetentionPercentage}
                onChange={(e) => {
                  let val = e.target.value;
                  let retention = parseFloat(val) || 0;
                  if (retention > 100) {
                    retention = 100;
                    val = "100";
                  }
                  const gross = parseFloat(form.commissionAgentAmount) || 0;
                  const net = gross * (1 - retention / 100);
                  set("commissionAgentRetentionPercentage", val);
                  set("commissionAgentNetPayment", net.toString());
                }}
                min="0"
                max="100"
                placeholder="Ej. 10.5"
              />
            </FormField>
            <FormField label="Neto a pagar al comisionista">
              <CurrencyInput
                value={form.commissionAgentNetPayment}
                readOnly
                className="bg-gray-100 font-bold text-emerald-700"
                placeholder="0"
              />
            </FormField>
          </>
        )}
      </div>

      {/* Summary card */}
      {Number(form.total) > 0 && (
        <div className="bg-white border border-gray-border rounded-xl p-4">
          <SectionHeading as="h4">Resumen financiero</SectionHeading>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total</p>
              <p className="font-bold tabular-nums text-[var(--color-text-main)]">
                ${Number(form.total).toLocaleString("es-CO")}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Proveedores</p>
              <p className="font-bold tabular-nums text-rose-600 dark:text-rose-400">
                ${(Number(form.supplierCost) || 0).toLocaleString("es-CO")}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">IVA</p>
              <p className="font-bold tabular-nums text-amber-700 dark:text-amber-400">
                ${(Number(form.iva) || 0).toLocaleString("es-CO")}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Comisionista</p>
              <p className="font-bold tabular-nums text-amber-700 dark:text-amber-400">
                ${(Number(form.commissionAgentNetPayment) || 0).toLocaleString("es-CO")}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Ganancia oficina</p>
              <p className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                $
                {(
                  // TA neta menos comisión, nunca TA+IVA: el IVA no es
                  // ingreso de la agencia, se traslada al Estado.
                  (Number(form.ta) || 0) -
                  (Number(form.commissionAgentNetPayment) || 0)
                ).toLocaleString("es-CO")}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Observaciones */}
      <div className="pt-2">
        <FormField label="Observaciones / comentarios">
          <Textarea
            value={form.observations}
            onChange={(e) => set("observations", e.target.value)}
            placeholder="Detalles adicionales sobre los productos seleccionados..."
            rows={3}
          />
        </FormField>
      </div>
    </div>
  );
}
