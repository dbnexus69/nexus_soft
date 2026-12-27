import { useState, useEffect } from "react";
import { localDraftKey, readLocalDraft, writeLocalDraft, removeLocalDraft } from "../../utils/saleDraftStorage";
import { useTicketCatalogIds } from "../../utils/ticketForm";
import { useSaveSaleDraft, type ServerDraftRef } from "./wizard/useSaveSaleDraft";
import { validateStep as validateWizardStep } from "./wizard/validateStep";
import { todayInBogota } from "../../utils/formatters";
import { buildSalePayload } from "./wizard/buildSalePayload";
import { firstIncompleteStep } from "./wizard/saleReadiness";
import { normalizeDraft } from "./wizard/normalizeDraft";
import { useToast } from "../../context/ToastContext";
import {
  User,
  Package,
  CreditCard,
  ChevronRight,
  ChevronLeft,
  ArrowRight,
  CheckCircle2,
  Trash2,
  ChevronDown,
  Loader2,
  AlertCircle,
  X, Link2, Save,
} from "lucide-react";

import { useData } from "../../context/DataContext";
import { useAuth } from "../../context/AuthContext";
import { useSalesContext } from "../../context/SalesContext";
import { useSaleCalculations } from "../../hooks/useSaleCalculations";
import {
  SaleProductId,
  SALE_PRODUCTS,
} from "../../types";
import {
  HotelForm,
  InsuranceForm,
  CheckInForm,
  PlanForm,
  MigrationForm,
  SimCardForm,
  CarRentalForm,
  FincaForm,
  TourForm,
  ConventionForm,
  RestaurantForm,
  VisaForm,
  PassportForm,
  PetServiceForm,
  TicketForm,
} from "./forms";
import {
  WizardFormData,
  INITIAL_FORM,
  INITIAL_TICKET,
  INITIAL_HOTEL,
  INITIAL_INSURANCE,
  INITIAL_PLAN,
  INITIAL_CHECKIN,
  INITIAL_MIGRATION,
  INITIAL_SIMCARD,
  INITIAL_CAR_RENTAL,
  INITIAL_FINCA,
  INITIAL_TOUR,
  INITIAL_CONVENTION,
  INITIAL_RESTAURANT,
  INITIAL_VISA,
  INITIAL_PASSPORT,
  INITIAL_PET_SERVICE, resolveField, type SetField } from "./wizardData";
import { Button } from "../ui/Button";
import { Step1Client } from "./steps/Step1Client";
import { Step2Products } from "./steps/Step2Products";
import { Step3Payment } from "./steps/Step3Payment";
import { ProductFormsModal, PRODUCT_MAP } from "./wizard";
import { formatSaleId, formatCurrency } from "../../utils/formatters";
import * as api from "../../api";
import type { VentaCreada } from "../../api/sales";
import { MAX_PRODUCT_VOUCHERS } from "../../types";
import { usePermissions } from "../../context/PermissionsContext";

interface Props {
  onClose: () => void;
  onSuccess: (msg: string) => void;
  /** Si la venta viene de "Convertir en venta" (spec 007), el id de la cotización a enlazar al terminar. */
  fromQuoteId?: number;
  /**
   * Un borrador del servidor que se retoma (spec 068), con el formulario ya elegido entre su copia local y la del
   * servidor (`utils/saleDraftStorage.ts::pickDraftToOpen`). Sin él, es una venta nueva.
   */
  serverDraft?: ServerDraftRef & { form: WizardFormData };
  /** Cuando se completa un borrador: la pestaña «Borradores» tiene que recargar. */
  onDraftsChanged?: () => void;
  /** Tras «Guardar borrador»: quien abrió el asistente lo cierra y enseña dónde quedó. Sin él, solo se cierra. */
  onDraftSaved?: () => void;
  /** El paso en que se abre: un borrador listo para registrar se abre en «Pago», para revisarlo y finalizar. */
  initialStep?: 1 | 2 | 3;
}

const STEPS = [
  { id: 1, label: "Cliente", icon: User },
  { id: 2, label: "Productos", icon: Package },
  { id: 3, label: "Pago", icon: CreditCard },
] as const;

/**
 * Un voucher adjunto llega del formulario como data URL (`VoucherField` lo lee
 * con FileReader). Para subirlo como archivo hay que devolverlo a binario.
 */
function dataUrlABlob(dataUrl: string): Blob {
  const [cabecera, datos = ""] = dataUrl.split(",");
  const tipo = /data:([^;]+)/.exec(cabecera)?.[1] || "application/octet-stream";
  const binario = atob(datos);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return new Blob([bytes], { type: tipo });
}

export default function NewSaleWizard({ onClose, onSuccess, fromQuoteId, serverDraft: initialServerDraft, onDraftsChanged, onDraftSaved, initialStep = 1 }: Props) {
  const { data, fetchClients, fetchCommissionAgents, fetchConfig, invalidateDashboard } = useData();
  const { canView, scopeOf } = usePermissions();
  const verComisionistas = canView('commissions');
  const verResponsables = scopeOf('responsables', 'view') !== 'none';
  // Crear la venta y refrescar la tabla es responsabilidad de SalesContext,
  // que es donde vive el listado con su página y sus filtros.
  const { handleCreateSale } = useSalesContext();
  const { user } = useAuth();

  // Una copia local por venta en curso: la nueva y cada borrador del servidor (`utils/saleDraftStorage.ts`).
  const [serverDraft] = useState<ServerDraftRef | null>(
    initialServerDraft ? { id: initialServerDraft.id, version: initialServerDraft.version } : null,
  );
  const newSaleKey = localDraftKey(user?.empresaId, user?.id);
  const draftKey = localDraftKey(user?.empresaId, user?.id, serverDraft?.id);
  const { save: saveDraft, saving: isSavingDraft } = useSaveSaleDraft(serverDraft, newSaleKey);

  const [step, setStep] = useState<number>(initialStep);
  // Al suplantar no se guardan borradores: el servidor los ata a quien los crea, y el superadministrador es de otra
  // agencia (spec 068). El botón se ve, deshabilitado y con el motivo.
  const suplantando = !!user?.suplantacionId;
  const [form, setForm] = useState<WizardFormData>(() => {
    if (initialServerDraft) return normalizeDraft(initialServerDraft.form);
    const local = readLocalDraft(newSaleKey);
    if (local) return normalizeDraft(local.form);
    return {
      ...INITIAL_FORM,
      asesorId: user?.id ? String(user.id) : "",
      asesorName: user?.name || "",
    };
  });
  const [showOtherProducts, setShowOtherProducts] = useState(false);
  const [activeForm, setActiveForm] = useState<SaleProductId | null>(null);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showError, setShowError] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const { error: toastError, success: toastSuccess } = useToast();

  const triggerError = (msg: string) => {
    setErrorMessage(msg);
    setShowError(true);
    setTimeout(() => setShowError(false), 4000);
  };

  // Saber si el formulario de tiquetería está completamente vacío (sin tocar)
  const isTicketFormEmpty = (() => {
    if (activeForm === "ticket" && activeIdx !== null) {
      const ticket = form.tickets[activeIdx];
      if (!ticket) return true;
      
      const hasAirline = !!ticket.airline?.trim();
      const hasSupplier = !!ticket.supplier?.trim();
      const hasResNumber = !!ticket.reservationNumber?.trim();
      const paxList = ticket.passengers || ((ticket as any).passengerInfo ? [(ticket as any).passengerInfo] : []);
      const titular = paxList.find((p: any) => p.esTitular) || paxList[0];
      const hasTicketNumber = titular ? !!titular.nroTiquete?.trim() : false;
      const hasCost = (ticket.supplierCost ?? 0) > 0;
      const hasTa = (ticket.ta ?? 0) > 0;
      
      // Comprobar si hay tramos con texto
      let hasLegsContent = false;
      if (ticket.legs && ticket.legs.length > 0) {
        hasLegsContent = ticket.legs.some(leg => 
          !!leg.origin?.trim() || !!leg.destination?.trim() || !!leg.flightNumber?.trim() || !!leg.seat?.trim() || !!leg.date?.trim() || !!leg.arrivalDate?.trim()
        );
      }
      
      // Comprobar escalas
      let hasStopsContent = false;
      if (ticket.outboundStops && ticket.outboundStops.length > 0) {
        hasStopsContent = ticket.outboundStops.some(stop =>
          !!stop.origin?.trim() || !!stop.destination?.trim() || !!stop.flightNumber?.trim() || !!stop.seat?.trim() || !!stop.date?.trim() || !!stop.arrivalDate?.trim()
        );
      }
      
      // Comprobar regreso
      let hasReturnContent = false;
      if (ticket.returnLeg) {
        const ret = ticket.returnLeg;
        hasReturnContent = !!ret.origin?.trim() || !!ret.destination?.trim() || !!ret.flightNumber?.trim() || !!ret.seat?.trim() || !!ret.date?.trim() || !!ret.arrivalDate?.trim();
      }
      
      let hasReturnStopsContent = false;
      if (ticket.returnStops && ticket.returnStops.length > 0) {
        hasReturnStopsContent = ticket.returnStops.some(stop =>
          !!stop.origin?.trim() || !!stop.destination?.trim() || !!stop.flightNumber?.trim() || !!stop.seat?.trim() || !!stop.date?.trim() || !!stop.arrivalDate?.trim()
        );
      }

      return !(hasAirline || hasSupplier || hasResNumber || hasTicketNumber || hasCost || hasTa || hasLegsContent || hasStopsContent || hasReturnContent || hasReturnStopsContent);
    }
    return false;
  })();

  const isHotelFormEmpty = (() => {
    if (activeForm === "hotel" && activeIdx !== null) {
      const hotel = form.hotels[activeIdx];
      if (!hotel) return true;
      const hasHotelName = !!hotel.hotelName?.trim();
      const hasDestination = !!hotel.destination?.trim();
      const hasSupplier = !!hotel.supplier?.trim();
      const hasReservationNumber = !!hotel.reservationNumber?.trim();
      const hasStartDate = !!hotel.startDate?.trim();
      const hasEndDate = !!hotel.endDate?.trim();
      const hasHotelType = !!hotel.hotelType?.trim();
      const hasObservations = !!hotel.observations?.trim();
      const hasCost = hotel.supplierCost > 0;
      const hasTa = hotel.ta > 0;
      
      // Ignore initial prefilled passenger in guests list for empty check
      const client = form.clientData;
      const initialGuestName = client?.name || "";
      const initialGuestDoc = client?.docNumber || "";
      
      const hasGuests = hotel.guests && hotel.guests.some(g => {
        if (g.name === initialGuestName && g.docNumber === initialGuestDoc) {
          return false;
        }
        return !!g.name?.trim() || !!g.docNumber?.trim();
      });

      return !(hasHotelName || hasDestination || hasSupplier || hasReservationNumber || hasStartDate || hasEndDate || hasHotelType || hasObservations || hasCost || hasTa || hasGuests);
    }
    return false;
  })();

  const isInsuranceFormEmpty = (() => {
    if (activeForm === "insurance" && activeIdx !== null) {
      const ins = form.insurances[activeIdx];
      if (!ins) return true;
      const hasInsuranceType = !!ins.insuranceType?.trim();
      const hasPhone = !!ins.phone?.trim();
      const hasSupplier = !!ins.supplier?.trim();
      const hasCost = ins.supplierCost > 0;
      const hasTa = ins.ta > 0;
      
      const client = form.clientData;
      const initialMemberName = client?.name || "";
      const initialMemberDoc = client?.docNumber || "";
      
      const hasMembers = ins.members && ins.members.some(m => {
        if (m.name === initialMemberName && m.docNumber === initialMemberDoc) {
          return false;
        }
        return !!m.name?.trim() || !!m.docNumber?.trim();
      });

      return !(hasInsuranceType || hasPhone || hasSupplier || hasCost || hasTa || hasMembers);
    }
    return false;
  })();

  const actions = {
    showOtherProducts,
    setShowOtherProducts,
    activeForm,
    activeIdx,
    openForm: (type: SaleProductId | null, idx: number | null) => {
      setActiveForm(type);
      setActiveIdx(idx);
    },
  };

  // La copia local de lo que se está escribiendo, con la versión del servidor sobre la que se hizo.
  useEffect(() => {
    writeLocalDraft(draftKey, { form, serverVersion: serverDraft?.version });
  }, [form, draftKey, serverDraft?.version]);

  // Fetch data needed for comboboxes to ensure freshness
  useEffect(() => {
    fetchClients();
    // Sin ver comisionistas la petición da 403, y nada del asistente los necesita (spec 027).
    if (verComisionistas) fetchCommissionAgents();
    fetchConfig();
  }, [fetchClients, fetchCommissionAgents, fetchConfig, verComisionistas]);

  // Compute Totals Automatically using custom hook
  useSaleCalculations(form, setForm);


  const getCurrentItemLinkedPlanIndex = () => {
    if (!activeForm || activeIdx === null || activeForm === 'plan') return '';
    let targetKey: keyof WizardFormData | null = null;
    switch (activeForm) {
      case "ticket": targetKey = "tickets"; break;
      case "hotel": targetKey = "hotels"; break;
      case "insurance": targetKey = "insurances"; break;
      case "checkin": targetKey = "checkIns"; break;
      case "migration": targetKey = "migrations"; break;
      case "simcard": targetKey = "simCards"; break;
      case "car": targetKey = "carRentals"; break;
      case "finca": targetKey = "fincas"; break;
      case "tour": targetKey = "tours"; break;
      case "convention": targetKey = "conventions"; break;
      case "restaurant": targetKey = "restaurants"; break;
      case "visa": targetKey = "visas"; break;
      case "passport": targetKey = "passports"; break;
      case "pet": targetKey = "petServices"; break;
    }
    if (targetKey) {
      const items = (form as any)[targetKey];
      if (items[activeIdx] && items[activeIdx].linkedToPlanIndex !== undefined && items[activeIdx].linkedToPlanIndex !== null) {
        return items[activeIdx].linkedToPlanIndex.toString();
      }
    }
    return '';
  };

  const setCurrentItemLinkedPlanIndex = (val: string) => {
    if (!activeForm || activeIdx === null || activeForm === 'plan') return;
    let targetKey: keyof WizardFormData | null = null;
    switch (activeForm) {
      case "ticket": targetKey = "tickets"; break;
      case "hotel": targetKey = "hotels"; break;
      case "insurance": targetKey = "insurances"; break;
      case "checkin": targetKey = "checkIns"; break;
      case "migration": targetKey = "migrations"; break;
      case "simcard": targetKey = "simCards"; break;
      case "car": targetKey = "carRentals"; break;
      case "finca": targetKey = "fincas"; break;
      case "tour": targetKey = "tours"; break;
      case "convention": targetKey = "conventions"; break;
      case "restaurant": targetKey = "restaurants"; break;
      case "visa": targetKey = "visas"; break;
      case "passport": targetKey = "passports"; break;
      case "pet": targetKey = "petServices"; break;
    }
    if (targetKey) {
      const items = [...((form as any)[targetKey] || [])];
      if (items[activeIdx]) {
        items[activeIdx] = { ...items[activeIdx], linkedToPlanIndex: val === '' ? null : Number(val) };
        setForm(prev => ({ ...prev, [targetKey as string]: items }));
      }
    }
  };

  /* ---- helpers --------------------------------------------------- */

  const set: SetField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: resolveField(value, prev[key]) }));
    
    // Clear or update validation errors in real time
    if (key === "creditDueDate") {
      const dateStr = value as string;
      if (dateStr) {
        const selectedDate = new Date(dateStr);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        selectedDate.setHours(0, 0, 0, 0);
        if (selectedDate < today) {
          setErrors((prev) => ({ ...prev, creditDueDate: "La fecha de vencimiento no puede ser anterior a hoy" }));
        } else {
          setErrors((prev) => {
            const next = { ...prev };
            delete next.creditDueDate;
            return next;
          });
        }
      } else {
        setErrors((prev) => ({ ...prev, creditDueDate: "La fecha de vencimiento es obligatoria" }));
      }
    } else if (errors[key as string]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key as string];
        return next;
      });
    }
  };

  // Borradores y cotizaciones guardados con texto: sus tiquetes reciben los ids de catálogo al cargarse (spec 076).
  useTicketCatalogIds(form.tickets, data.config, set, data.clients);

  const toggleProduct = (id: SaleProductId) => {
    setForm((prev) => {
      const isSelecting = !prev.selectedProducts.includes(id);
      const nextProducts = isSelecting
        ? [...prev.selectedProducts, id]
        : prev.selectedProducts.filter((p) => p !== id);
      return { ...prev, selectedProducts: nextProducts };
    });
  };

  /* ---- navigation ------------------------------------------------ */
  const validateStep = (s: number) => {
    const errs = validateWizardStep(s, form, data, triggerError, scopeOf("sales", "backdate") === "all");
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const goNext = () => {
    if (validateStep(step)) setStep(step + 1);
  };
  const goBack = () => {
    if (step > 1) setStep(step - 1);
  };



  /**
   * Sube los vouchers de cada producto que los tenga (hasta 5, spec 061), a la
   * línea que devolvió el alta. `creada.products` viene en el mismo orden que
   * cada lista del formulario, así que el producto se encuentra por categoría y
   * posición. Antes se subía solo el primero aunque se hubieran elegido varios.
   */
  const subirVouchers = async (creada: VentaCreada) => {
    let subidos = 0;
    const fallidos: string[] = [];
    // Spec 062: las líneas con «Enviar vouchers al cliente» encendido y algún voucher subido.
    const lineasParaEnviar: string[] = [];
    for (const [categoria, config] of Object.entries(PRODUCT_MAP)) {
      const items = (form[config.key] as any[]) || [];
      for (const [indice, item] of items.entries()) {
        const archivos = [item?.voucher, ...(item?.vouchers || [])].filter((a) => a?.base64).slice(0, MAX_PRODUCT_VOUCHERS);
        const nombre = `${config.labelSingular} ${indice + 1}`;
        const linea = creada.products.find((p) => p.category === categoria && p.index === indice);
        for (const archivo of archivos) {
          try {
            if (!linea?.detalleId) throw new Error("la venta no devolvió el producto");
            await api.uploadProductVoucher(creada.id, linea.detalleId, dataUrlABlob(archivo.base64), archivo.name || "voucher");
            subidos++;
            if (item?.sendVoucher && !lineasParaEnviar.includes(linea.detalleId)) lineasParaEnviar.push(linea.detalleId);
          } catch (err: any) {
            fallidos.push(`${nombre} (${archivo.name}): ${err?.response?.data?.error?.message || err?.message || "error desconocido"}`);
          }
        }
      }
    }
    return { subidos, fallidos, lineasParaEnviar };
  };

  /**
   * Spec 062: «Enviar vouchers al cliente» manda, al terminar la venta, el correo del voucher con los vouchers de la
   * reserva de esas líneas (los de las demás no). La venta ya existe: si el correo falla, se avisa y se puede
   * enviar después desde «Opciones de Voucher». Devuelve a quién se envió, o `null` si no se envió.
   */
  const enviarVouchersAlCliente = async (creada: VentaCreada, lineas: string[], venta: string) => {
    if (!lineas.length) return null;
    try {
      const { enviadoA } = await api.sendVoucher(creada.id, { includeReservationVouchers: true, reservationVoucherLineIds: lineas });
      return enviadoA;
    } catch (err: any) {
      toastError(
        `${venta} registrada, pero no se pudo enviar el voucher al cliente: ` +
        `${err?.response?.data?.error?.message || "error desconocido"}. Envíalo desde «Opciones de Voucher».`
      );
      return null;
    }
  };

  const handleSubmit = async () => {
    if (!validateStep(1)) {
      setStep(1);
      return;
    }
    if (!validateStep(2)) {
      setStep(2);
      return;
    }
    if (!validateStep(3)) {
      return;
    }
    if (isSubmitting) return;
    setIsSubmitting(true);
    setShowError(false); // el error del intento anterior se quita al reintentar
    const client = form.clientData;
    if (!client) {
      setErrors({ ...errors, clientId: "El cliente no es válido" });
      setStep(1);
      return;
    }

    const saleData = buildSalePayload(form, {
      user: { id: user!.id, name: user!.name },
      showResponsables: verResponsables,
      quoteId: fromQuoteId,
      draftId: serverDraft?.id,
    });

    try {
      // handleCreateSale ya refresca el listado; el dashboard se invalida aparte
      // porque sus cifras cambian con cada venta nueva.
      const creada = await handleCreateSale(saleData);
      invalidateDashboard();
      removeLocalDraft(draftKey);
      if (serverDraft) onDraftsChanged?.();

      const { subidos, fallidos, lineasParaEnviar } = await subirVouchers(creada);
      const venta = `Venta N.º ${formatSaleId(creada.numero ?? creada.id)}`;
      const enviadoA = await enviarVouchersAlCliente(creada, lineasParaEnviar, venta);
      if (fallidos.length) {
        // La venta ya existe: el aviso dice qué archivo falta, para que no se
        // dé por adjuntado un voucher que no llegó.
        toastError(
          `${venta} registrada, pero no se pudo subir el voucher de: ${fallidos.join(", ")}. ` +
          `Conserva esos archivos: habrá que adjuntarlos otra vez.`
        );
      }
      // Spec 071: si se cobró más de lo que se repartió al crearla, el sobrante queda sin aplicar
      // en la propia venta — la respuesta de crear no lo dice, así que se pide aparte. Solo si hubo
      // algún abono inicial: si no, nunca puede haber sin aplicar.
      let avisoSaldo = "";
      if (saleData.payments?.length) {
        try {
          const { sinAplicar } = await api.getSaleBalances(creada.id);
          if (sinAplicar > 0) avisoSaldo = `; quedaron ${formatCurrency(sinAplicar)} sin aplicar en esta venta`;
        } catch {
          // El aviso es informativo: si falla, la venta ya quedó bien creada.
        }
      }
      onSuccess(
        (subidos > 0
          ? `${venta} registrada con ${subidos} ${subidos === 1 ? "voucher" : "vouchers"}`
          : `${venta} registrada`) + (enviadoA ? `; voucher enviado a ${enviadoA}` : "") + avisoSaldo
      );
      onClose();
    } catch (err: any) {
      console.error("Error al registrar venta:", err);
      const errMsg = err?.response?.data?.error?.message || "Ocurrió un error interno en el servidor al registrar la venta.";
      // Se queda a la vista hasta el siguiente intento (el aviso de 4 s se perdía si se miraba a otro lado).
      setErrorMessage(`No se pudo registrar la venta: ${errMsg}`);
      setShowError(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * Guarda en el servidor lo que haya, sin exigir nada: en un borrador todo es opcional (spec 068). De paso lo marca
   * «Listo para registrar» si ya pasa la validación con la que el asistente deja finalizar. Después se cierra.
   */
  const handleSaveDraft = async () => {
    if (suplantando) return;
    try {
      const isReady = firstIncompleteStep(form, data, scopeOf("sales", "backdate") === "all") === null;
      const { removedFiles } = await saveDraft(form, isReady);
      removeLocalDraft(draftKey);
      toastSuccess(removedFiles
        ? "Borrador guardado sin los vouchers: se adjuntan al completar la venta"
        : "Borrador guardado");
      if (onDraftSaved) onDraftSaved(); else onClose();
    } catch (err: any) {
      toastError(err?.response?.data?.error?.message || "No se pudo guardar el borrador");
    }
  };

  // Cerrar no descarta: el borrador queda guardado para la próxima vez que se abra la venta.
  const handleCancel = () => {
    onClose();
  };

  return (
    <div className="flex h-full w-full overflow-hidden" style={{ minHeight: 0 }}>

      {/* Barra de pasos. Color plano de la marca, sin degradados ni círculos de adorno (spec 064). Se fija
          en hexadecimal y no con `bg-primary`, que en oscuro es un gris claro. */}
      <div className="hidden sm:flex flex-col flex-shrink-0 w-64 bg-[#2B2D42]">
        <div className="px-6 pt-8 pb-6 border-b border-white/10 flex-shrink-0">
          <p className="font-heading text-lg font-semibold text-white">{serverDraft ? "Completar borrador" : "Nueva venta"}</p>
        </div>

        <ol className="flex-1 px-5 py-8 space-y-2">
          {STEPS.map((s, i) => {
            const Icon = s.icon;
            const isCompleted = step > s.id;
            const isActive    = step === s.id;
            return (
              <li key={s.id} className="relative" aria-current={isActive ? "step" : undefined}>
                {i < STEPS.length - 1 && (
                  <div className={`absolute left-7 top-11 bottom-0 w-px ${isCompleted ? "bg-white/40" : "bg-white/10"}`} />
                )}
                <div className={`flex items-center gap-3 px-3 py-3 rounded-lg ${isActive ? "bg-white/10" : ""}`}>
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 border ${
                    isCompleted
                      ? "border-emerald-400 text-emerald-400"
                      : isActive
                        ? "border-white text-white"
                        : "border-white/25 text-white/60"
                  }`}>
                    {isCompleted ? <CheckCircle2 size={15} /> : <Icon size={15} />}
                  </div>
                  <div>
                    <p className={`text-sm font-semibold ${
                      isActive ? "text-white" : isCompleted ? "text-emerald-400" : "text-white/70"
                    }`}>{s.label}</p>
                    <p className={`text-xs mt-0.5 ${isActive ? "text-white/80" : "text-white/60"}`}>
                      {s.id === 1 ? "Datos del cliente" : s.id === 2 ? "Selección de productos" : "Método de pago"}
                    </p>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>

        <div className="px-5 pb-6 border-t border-white/10 pt-4 flex-shrink-0">
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-200 ease-out"
              style={{ width: `${((step - 1) / (STEPS.length - 1)) * 100}%` }}
            />
          </div>
          <p className="text-white/70 text-xs mt-2">Paso {step} de {STEPS.length}</p>
        </div>
      </div>

      {/* ══════════════ RIGHT CONTENT AREA ══════════════ */}
      <div className="flex-1 flex flex-col min-w-0 bg-[var(--color-bg-base)]" style={{ position: "relative" }}>

        {activeForm ? (
          <ProductFormsModal
            allowPastDates={scopeOf("sales", "backdate") === "all" && !!form.saleDate && form.saleDate < todayInBogota()}
            activeForm={activeForm}
            activeIdx={activeIdx}
            form={form}
            data={data}
            set={set}
            onCloseForm={() => { setActiveForm(null); setActiveIdx(null); }}
            onSwitchForm={(productId, idx) => { setActiveForm(productId); setActiveIdx(idx); }}
            triggerError={triggerError}
          />
        ) : (
          <>
            {/* Top bar */}
            <div className="flex items-center justify-between px-5 sm:px-8 py-4 bg-white border-b border-gray-border flex-shrink-0">
              <div className="sm:hidden flex items-center gap-1.5">
                {STEPS.map((s) => (
                  <div key={s.id} className={`h-1.5 rounded-full transition-all duration-200 ${
                    step >= s.id ? "w-6 bg-primary" : "w-3 bg-gray-200"
                  }`} />
                ))}
              </div>
              <div className="hidden sm:block">
                <p className="text-xs text-slate-500">
                  Paso {step} · {STEPS[step - 1].label}
                </p>
                <h2 className="text-base font-bold text-primary mt-0.5">
                  {step === 1 ? "Información del cliente" : step === 2 ? "Configura tus productos" : "Resumen y pago"}
                </h2>
              </div>
              <button
                onClick={handleCancel}
                aria-label="Cerrar el asistente de venta"
                className="p-1.5 rounded-lg text-gray-500 hover:text-gray-700 hover:bg-gray-100 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Toast Error */}
            {showError && (
              <div className="absolute top-20 right-6 z-[200] max-w-sm bg-white border border-rose-200 text-rose-700 px-4 py-3 rounded-xl shadow-lg flex items-start gap-3 animate-slide-in-right">
                <div className="bg-rose-600 text-white rounded-full p-1 flex-shrink-0 mt-0.5">
                  <AlertCircle size={15} />
                </div>
                <div>
                  <p className="font-bold text-sm">Error de validación</p>
                  <p className="text-xs text-rose-600 mt-0.5 leading-relaxed">{errorMessage}</p>
                </div>
              </div>
            )}

            {/* Scrollable content */}
            <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6">
              <div>
                {step === 1 && <Step1Client form={form} set={set} data={data} errors={errors} />}
                {step === 2 && <Step2Products form={form} set={set} data={data} errors={errors} toggleProduct={toggleProduct} actions={actions} />}
                {step === 3 && <Step3Payment form={form} set={set} data={data} errors={errors} />}
              </div>
            </div>

            {/* Footer */}
            <div className="flex-shrink-0 bg-white border-t border-gray-border px-5 sm:px-8 py-4">
              <div className="flex flex-wrap justify-between items-center gap-3">
                <Button type="button" variant="outline" onClick={goBack} disabled={step === 1} className="gap-2 py-2.5">
                  <ChevronLeft size={16} aria-hidden="true" />
                  Anterior
                </Button>
                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="px-4 py-2.5 rounded-lg text-slate-600 dark:text-slate-300 text-sm font-medium hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    Cancelar
                  </button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleSaveDraft}
                    disabled={suplantando || isSavingDraft || isSubmitting}
                    title={suplantando ? "Al suplantar no se guardan borradores" : undefined}
                    aria-describedby={suplantando ? "draft-impersonating-hint" : undefined}
                    className="gap-2 py-2.5"
                  >
                    {isSavingDraft ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
                    Guardar borrador
                  </Button>
                  {suplantando && (
                    <span id="draft-impersonating-hint" className="sr-only">Al suplantar no se guardan borradores</span>
                  )}
                  {step < 3 ? (
                    <Button
                      type="button"
                      onClick={goNext}
                      disabled={step === 2 && form.selectedProducts.length === 0}
                      className="gap-2 px-6 py-2.5"
                    >
                      Siguiente
                      <ArrowRight size={16} aria-hidden="true" />
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="success"
                      onClick={handleSubmit}
                      disabled={isSubmitting}
                      className="gap-2 px-6 py-2.5"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          Creando venta…
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={16} aria-hidden="true" />
                          Finalizar venta
                        </>
                      )}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}


function isItemEmpty(item: any, category: SaleProductId): boolean {
  if (!item) return true;
  
  if (Number(item.supplierCost) > 0 || Number(item.ta) > 0) return false;
  if (item.supplierName && item.supplierName.trim() !== "") return false;

  switch (category) {
    case "ticket":
      return (
        !item.airline &&
        !item.reservationNumber &&
        !item.flightNumber &&
        (!item.passengers || item.passengers.length === 0 || !item.passengers[0]?.nroTiquete) &&
        !item.seatNumber &&
        (!item.legs || item.legs.every((l: any) => !l.origin && !l.destination && !l.flightNumber))
      );
    case "hotel":
      return (
        !item.hotelName &&
        !item.destination &&
        !item.reservationNumber &&
        !item.observations &&
        !item.hotelType
      );
    case "insurance":
      return !item.phone && !item.insuranceType;
    case "plan":
      return (
        !item.planName &&
        !item.hotelName &&
        !item.reservationNumber &&
        !item.flightNumber &&
        !item.ticketNumber &&
        !item.airline
      );
    case "checkin":
      return (
        !item.flightOrReservation &&
        !item.travelDate &&
        !item.seat &&
        !item.baggage &&
        !item.specialNeeds
      );
    case "migration":
      return (
        !item.nationality &&
        !item.docNumber &&
        !item.passportExpiry &&
        !item.destinationCountry
      );
    case "simcard":
      return (
        !item.destinationCountry &&
        !item.arrivalDate &&
        !item.tripDuration &&
        !item.dataPlan
      );
    case "car":
      return (
        !item.licenseNumber &&
        !item.pickupDate &&
        !item.returnDate &&
        !item.guaranteeCreditCard
      );
    case "finca":
      return !item.checkInDate && !item.checkOutDate && !item.petType;
    case "tour":
      return (
        !item.selectedTour &&
        !item.preferredDate &&
        !item.childrenAges &&
        !item.pickupPoint &&
        !item.medicalConditions &&
        !item.observations
      );
    case "convention":
      return (
        !item.organization &&
        !item.startDate &&
        !item.endDate &&
        !item.cateringNotes
      );
    case "restaurant":
      // Spec 048: `date` + `time`; `dateTime` es el formato anterior.
      return !(item.date ?? item.dateTime);
    case "visa":
      return (
        !item.nationality &&
        !item.docNumber &&
        !item.passportExpiration &&
        !item.countryApplying
      );
    case "passport":
      return !item.residenceCity;
    case "pet":
      return (
        !item.petName &&
        !item.breed &&
        item.weight === 0 &&
        !item.travelDate &&
        !item.destinationCountry &&
        !item.medicalConditions &&
        !item.transportCompany &&
        !item.observations
      );
    default:
      return true;
  }
}
