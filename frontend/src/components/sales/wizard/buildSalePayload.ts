import { todayStr } from "../../../utils/formatters";
import { saleStatusFromPayments } from "../../../utils/saleStatus";
import type { WizardFormData } from "../wizardData";
import { lineRefOf } from "./allocationLines";

/** Lo que la venta toma de fuera del formulario: quién registra, qué puede ver y qué enlaza. */
export interface SalePayloadContext {
  user: { id: number; name: string };
  /** Sin ver responsables el campo no se muestra: uno que quedó en un borrador no se envía (spec 033). */
  showResponsables: boolean;
  /** "Convertir en venta" (spec 007): la cotización que el servidor enlaza en la misma transacción. */
  quoteId?: number;
  /** El borrador que se completa (spec 068): el servidor lo borra en la misma transacción. */
  draftId?: number;
}

/**
 * El cuerpo de `POST /sales` a partir del formulario del asistente. Lo usan el asistente al finalizar y la pestaña
 * «Borradores» al registrar uno listo (spec 068), para que las dos vías creen exactamente la misma venta.
 *
 * Pide un formulario ya validado (`saleReadiness.ts`) con su cliente. Los archivos no viajan en el JSON: se suben
 * después, uno por producto. Antes iban dentro, en base64, y el backend los ignoraba.
 */
export function buildSalePayload(form: WizardFormData, { user, showResponsables, quoteId, draftId }: SalePayloadContext) {
  const client = form.clientData;
  if (!client) throw new Error("buildSalePayload needs a form with its client");

  const mappedTickets = form.tickets.map(t => ({
    ...t,
    seatNumber: t.legs && t.legs.length > 0 ? t.legs[0].seat : "",
  }));

  const calculatedPaymentMethod = form.payments && form.payments.length > 0
    ? (form.payments.length === 1 ? form.payments[0].methodName : "Mixto")
    : form.paymentMethod;

  // El estado lo decide el servidor con los pagos; se manda el mismo, derivado con su réplica.
  const finalStatus = saleStatusFromPayments(
    (form.payments || []).reduce((suma, p) => suma + (Number(p.amount) || 0), 0),
    Number(form.total) || 0,
  );

  const mappedInsurances = form.insurances.map(ins => ({
    ...ins,
    phone: ins.phone ? ins.phone.replace(/\D/g, "") : "",
  }));

  const saleData: Record<string, any> = {
    clientId: client.id,
    clientName: client.name,
    asesorId: Number(form.asesorId) || user.id,
    asesorName: form.asesorName || user.name,
    date: todayStr(),
    total: Number(form.total),
    paymentMethod: calculatedPaymentMethod,
    payments: form.payments?.map(p => ({
      amount: Number(p.amount),
      method: p.methodId,
      reference: p.reference,
      // Spec 047: solo en una venta con fecha anterior.
      ...(p.date ? { date: p.date } : {}),
      // Spec 069: el reparto entre servicios, nombrados por su lista y posición en este mismo cuerpo.
      allocations: (p.allocations || []).map(a => ({
        lineRef: lineRefOf(a.lineKey), supplierAmount: a.supplierAmount, agencyAmount: a.agencyAmount,
      })),
    })),
    // Spec 047: el día de la venta si es anterior a hoy; el servidor exige el permiso. No es el `date` de arriba.
    ...(form.saleDate ? { saleDate: form.saleDate } : {}),
    status: finalStatus,
    responsableId: showResponsables && form.responsableId ? Number(form.responsableId) : undefined,
    observations: form.observations.trim(),
    products: form.selectedProducts,
    ticketData: mappedTickets.length > 0 ? mappedTickets : undefined,
    hotelData: form.hotels.length > 0 ? form.hotels : undefined,
    insuranceData: mappedInsurances.length > 0 ? mappedInsurances : undefined,
    planData: form.plans.length > 0 ? form.plans : undefined,
    checkInData: form.checkIns.length > 0 ? form.checkIns : undefined,
    migrationData: form.migrations.length > 0 ? form.migrations : undefined,
    simCardData: form.simCards.length > 0 ? form.simCards : undefined,
    carRentalData: form.carRentals.length > 0 ? form.carRentals : undefined,
    fincaData: form.fincas.length > 0 ? form.fincas : undefined,
    tourData: form.tours.length > 0 ? form.tours : undefined,
    cruiseData: form.cruises.length > 0 ? form.cruises : undefined,
    conventionData: form.conventions.length > 0 ? form.conventions : undefined,
    restaurantData: form.restaurants.length > 0 ? form.restaurants : undefined,
    visaData: form.visas.length > 0 ? form.visas : undefined,
    passportData: form.passports.length > 0 ? form.passports : undefined,
    petServiceData: form.petServices.length > 0 ? form.petServices : undefined,
    isCredit: finalStatus !== "pagado",
    // Se envía siempre que esté puesta. Antes iba condicionada a `isCredit`,
    // y ese indicador se apaga al elegir "pagado" a mano, así que la fecha se
    // descartaba justo en el caso en el que el backend la exige.
    creditDueDate: form.creditDueDate || undefined,
    commissionAgentId: Number(form.commissionAgentId) || undefined,
    commissionAgentName: form.commissionAgentName || undefined,
    commissionAgentAmount: Number(form.commissionAgentAmount) || undefined,
    commissionAgentRetentionPercentage: Number(form.commissionAgentRetentionPercentage) || undefined,
    commissionAgentNetPayment: Number(form.commissionAgentNetPayment) || undefined,
    isSettled: !!form.commissionAgentId ? false : undefined,
    ta: Number(form.ta) || 0,
    supplierCost: Number(form.supplierCost) || 0,
    quoteId: quoteId ?? undefined,
    draftId: draftId ?? undefined,
  };

  for (const clave of Object.keys(saleData)) {
    if (clave.endsWith("Data") && Array.isArray(saleData[clave])) {
      saleData[clave] = saleData[clave].map(({ voucher, vouchers, ...resto }: any) => resto);
    }
  }
  return saleData;
}
