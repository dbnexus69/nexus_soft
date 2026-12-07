import { todayInBogota } from "../../../utils/formatters";
import { documentoDePersonaInvalido } from "../documentosDeLaVenta";
import { ticketSchema } from "../../../validations/sales/ticketSchema";
import type { WizardFormData } from "../wizardData";
import { saleStatusFromPayments } from "../../../utils/saleStatus";
import { wizardAllocationProblem } from "./allocationLines";
import type { SaleProductId } from "../../../types";

/**
 * El instante de un momento que llega como día + hora de Bogotá (spec 048). Un valor del formato anterior (un
 * instante con zona, de un borrador viejo) se lee tal cual.
 */
const at = (day?: string | null, time?: string | null): Date =>
  new Date(!day ? NaN : day.includes('T') ? day : `${day}T${time || '00:00'}:00-05:00`);

/**
 * Las reglas de cada paso del asistente de venta, con los mismos criterios que el servidor (un 422 al final
 * del asistente es tarde). Devuelve los errores por campo; un objeto vacío es que el paso es válido.
 * `notify` muestra el mensaje largo de un producto concreto (los errores de formulario no caben en un campo).
 */
export function validateStep(step: number, form: WizardFormData, data: any, notify: (message: string) => void, canBackdate = false): Record<string, string> {
  const errs: Record<string, string> = {};
  const allowPastDates = canBackdate && !!form.saleDate && form.saleDate < todayInBogota();
  if (step === 1) {
    if (!form.clientId) errs.clientId = "El cliente es obligatorio";
    if (form.commissionAgentName && !form.commissionAgentId) {
      errs.commissionAgent = "El comisionista ingresado no está registrado";
    } else if (form.commissionAgentId) {
      if (data.commissionAgents && data.commissionAgents.length > 0) {
        const agentExists = data.commissionAgents.some(
          (a: any) => String(a.id) === String(form.commissionAgentId)
        );
        if (!agentExists) {
          errs.commissionAgent = "El comisionista seleccionado ya no existe en el sistema";
        }
      }
    }
  }
  if (step === 2) {
    if (form.selectedProducts.length === 0) {
      errs.products = "Debes seleccionar al menos un producto";
    } else if (form.selectedProducts.includes("ticket")) {
      if (!form.tickets || form.tickets.length === 0) {
        errs.products = "Debes configurar al menos un tiquete";
      } else {
        for (let i = 0; i < form.tickets.length; i++) {
          const ticket = form.tickets[i];
          const parsed = ticketSchema.safeParse(ticket);
          
          if (!parsed.success) {
            const errorMessage = parsed.error.issues[0].message;
            notify(`El servicio de tiquetería #${i + 1} tiene campos inválidos: ${errorMessage}`);
            errs.tiqueteriaValidation = "invalid";
            break;
          }
        }
      }
    }

    if (form.selectedProducts.includes("hotel")) {
      if (!form.hotels || form.hotels.length === 0) {
        errs.products = "Debes configurar al menos un hotel";
      } else {
        for (let i = 0; i < form.hotels.length; i++) {
          const hotel = form.hotels[i];
          const isStrictlyValid = (() => {
            if (!hotel) return false;
            if (!hotel.hotelName || hotel.hotelName.trim().length < 2 || hotel.hotelName.trim().length > 50) return false;
            if (!hotel.destination || hotel.destination.trim().length === 0) return false;
            if (!hotel.supplier || hotel.supplier.trim().length === 0) return false;
            if (!hotel.reservationNumber || hotel.reservationNumber.trim().length === 0 || hotel.reservationNumber.trim().length > 20) return false;
            if (!hotel.startDate || !hotel.endDate) return false;
            
            // Validar que fechas no sean del pasado
            const now = new Date();
            now.setHours(0, 0, 0, 0);
            if (!allowPastDates && (at(hotel.startDate, hotel.startTime) < now || at(hotel.endDate, hotel.endTime) < now)) return false;

            if (hotel.supplierCost <= 0) return false;
            if (hotel.ta < 0) return false;
            if (!hotel.supplierPaymentMethod) return false;
            return true;
          })();

          if (!isStrictlyValid) {
            notify(`El servicio de hotelería #${i + 1} tiene campos requeridos vacíos o inválidos (el nombre de hotel debe tener entre 2 y 50 letras, la reserva máximo 20 caracteres y sin caracteres especiales, las fechas deben cumplir las condiciones de la venta y los montos son obligatorios). Por favor, edítalo.`);
            errs.hoteleriaValidation = "invalid";
            break;
          }
        }
      }
    }

    if (form.selectedProducts.includes("insurance")) {
      if (!form.insurances || form.insurances.length === 0) {
        errs.products = "Debes configurar al menos un seguro de viaje";
      } else {
        for (let i = 0; i < form.insurances.length; i++) {
          const ins = form.insurances[i];
          const isStrictlyValid = (() => {
            if (!ins) return false;
            
            // Validar tipo de seguro
            if (!ins.insuranceType || ins.insuranceType.trim().length < 3 || ins.insuranceType.trim().length > 40) return false;

            // Validar teléfono del cliente: limpiar a números y medir de 7 a 15
            const cleanedPhone = ins.phone ? ins.phone.replace(/\D/g, "") : "";
            if (cleanedPhone.length < 7 || cleanedPhone.length > 15) return false;

            // Validar financieros: obligatorios y mayores de 0
            if (ins.supplierCost <= 0 || ins.ta < 0) return false;
            if (!ins.supplierPaymentMethod) return false;

            return true;
          })();

          if (!isStrictlyValid) {
            notify(`El servicio de seguro de viaje #${i + 1} tiene campos requeridos vacíos o inválidos. El tipo de seguro debe tener entre 3 y 40 caracteres, el teléfono entre 7 y 15 dígitos y los costos financieros obligatorios.`);
            errs.segurosValidation = "invalid";
            break;
          }
        }
      }
    }

    // Cada producto de la lista pasa por sus reglas; el primero con errores se avisa y detiene la revisión.
    const revisar = <T,>(id: string, lista: T[] | undefined, vacio: string, invalido: string, titulo: string, clave: string, reglas: (x: T, errores: string[]) => void) => {
      if (!form.selectedProducts.includes(id as SaleProductId)) return;
      if (!lista || lista.length === 0) { errs.products = vacio; return; }
      for (let i = 0; i < lista.length; i++) {
        const errors: string[] = [];
        if (!lista[i]) errors.push(invalido); else reglas(lista[i], errors);
        if (errors.length > 0) {
          notify(`${titulo} #${i + 1} tiene errores: ${errors.join(", ")}`);
          errs[clave] = "invalid";
          break;
        }
      }
    };

    revisar("plan", form.plans, "Debes configurar al menos un paquete", "Plan inválido", "El servicio de paquetes", "planesValidation", (plan, errors) => {
      // Campo común a ambos tipos
      if (!plan.planName || plan.planName.trim().length > 50) errors.push("Nombre del plan (máx 50 chars)");

      if (plan.packageType === 'supplier') {
        // ── PAQUETE POR PROVEEDOR: solo campos mínimos ──────────────
        if (!plan.supplier || plan.supplier.trim().length === 0) errors.push("Proveedor (requerido)");
        // Los vouchers del proveedor son opcionales (spec 063): se pueden adjuntar después desde el detalle.

        if (plan.supplierCost === undefined || plan.supplierCost <= 0) errors.push("Costo proveedor (> $0)");
        if (plan.ta === undefined || plan.ta < 0) errors.push("Ganancia (>= $0)");
        if (!plan.supplierPaymentMethod) errors.push("Pagado al proveedor con (requerido)");

      } else {
        // ── PAQUETE POR EMPRESA: validación completa ────────────────
        if (!plan.hotelName || plan.hotelName.trim().length < 2 || plan.hotelName.trim().length > 50) errors.push("Nombre del hotel (2-50 chars)");
        // Código de reserva del hotel, número de vuelo (placa), número de tiquete (puesto) y confirmación son
        // opcionales: se pueden registrar antes de tenerlos. Si se escriben, conservan su formato.
        if (plan.reservationNumber && plan.reservationNumber.trim().length > 20) errors.push("Código de reserva (máx 20 caracteres)");
        if (plan.adultsCount === undefined || plan.adultsCount < 0 || plan.adultsCount > 999) errors.push("Adultos (0-999)");
        if (plan.childrenCount === undefined || plan.childrenCount < 0 || plan.childrenCount > 999) errors.push("Menores (0-999)");
        // Vacío es «no puesto», pero solo espacios no: se guardaría tal cual (el servidor solo anula lo vacío).
        const isWhitespaceOnly = (value?: string) => !!value && !value.trim();
        if (isWhitespaceOnly(plan.flightNumber)) {
          errors.push(plan.transportType === 'Terrestre' ? "Placa / vehículo (no puede ser solo espacios)" : "Número de vuelo (no puede ser solo espacios)");
        } else if (plan.flightNumber && plan.transportType !== 'Terrestre') {
          if (plan.flightNumber.length > 8) {
            errors.push("Número de vuelo (máx 8 caracteres)");
          } else if (!/^[A-Z0-9]+$/.test(plan.flightNumber)) {
            errors.push("Número de vuelo (debe ser alfanumérico en mayúsculas sin espacios ni caracteres especiales)");
          }
        }
        if (isWhitespaceOnly(plan.ticketNumber)) {
          errors.push(plan.transportType === 'Terrestre' ? "Puesto / asiento (no puede ser solo espacios)" : "Número de tiquete (no puede ser solo espacios)");
        } else if (plan.ticketNumber && plan.transportType !== 'Terrestre') {
          if (plan.ticketNumber.length < 13 || plan.ticketNumber.length > 14) {
            errors.push("Número de tiquete (mínimo 13 y máximo 14 dígitos)");
          } else if (!/^\d+$/.test(plan.ticketNumber)) {
            errors.push("Número de tiquete (debe ser estrictamente numérico)");
          }
        }
        if (plan.confirmationNumber?.trim()) {
          if (plan.confirmationNumber.length !== 6) {
            errors.push("Confirmación (debe tener exactamente 6 caracteres)");
          } else if (!/^[A-Z0-9]+$/.test(plan.confirmationNumber)) {
            errors.push("Confirmación (debe ser alfanumérico en mayúsculas sin espacios ni caracteres especiales)");
          }
        }
        if (!plan.supplier || plan.supplier.trim().length === 0) errors.push("Proveedor (requerido)");

        if (!plan.flightDepartureDate) errors.push("Fecha ida (requerido)");
        if (!plan.flightReturnDate) errors.push("Fecha vuelta (requerido)");
        if (!plan.startDate) errors.push("Ingreso hotel (requerido)");
        if (!plan.endDate) errors.push("Salida hotel (requerido)");
        if (!plan.flightDepartureArrivalDate) errors.push("Llegada ida (requerido)");
        if (!plan.flightReturnArrivalDate) errors.push("Llegada vuelta (requerido)");

        const now = new Date();
        now.setHours(0, 0, 0, 0);
        if (!allowPastDates && plan.flightDepartureDate && at(plan.flightDepartureDate, plan.flightDepartureTime) < now) errors.push("Fecha ida no puede ser anterior a la fecha actual");
        if (!allowPastDates && plan.flightReturnDate && at(plan.flightReturnDate, plan.flightReturnTime) < now) errors.push("Fecha vuelta no puede ser anterior a la fecha actual");
        if (!allowPastDates && plan.startDate && at(plan.startDate, plan.startTime) < now) errors.push("Ingreso hotel no puede ser anterior a la fecha actual");
        if (!allowPastDates && plan.endDate && at(plan.endDate, plan.endTime) < now) errors.push("Salida hotel no puede ser anterior a la fecha actual");
        if (!allowPastDates && plan.flightDepartureArrivalDate && at(plan.flightDepartureArrivalDate, plan.flightDepartureArrivalTime) < now) errors.push("Llegada ida no puede ser anterior a la fecha actual");
        if (!allowPastDates && plan.flightReturnArrivalDate && at(plan.flightReturnArrivalDate, plan.flightReturnArrivalTime) < now) errors.push("Llegada vuelta no puede ser anterior a la fecha actual");

        if (plan.flightDepartureDate && plan.flightDepartureArrivalDate && at(plan.flightDepartureArrivalDate, plan.flightDepartureArrivalTime) < at(plan.flightDepartureDate, plan.flightDepartureTime)) {
          errors.push("Llegada ida debe ser posterior a la fecha ida");
        }
        if (plan.flightReturnDate && plan.flightReturnArrivalDate && at(plan.flightReturnArrivalDate, plan.flightReturnArrivalTime) < at(plan.flightReturnDate, plan.flightReturnTime)) {
          errors.push("Llegada vuelta debe ser posterior a la fecha vuelta");
        }
        if (plan.flightDepartureDate && plan.flightReturnDate && at(plan.flightReturnDate, plan.flightReturnTime) < at(plan.flightDepartureDate, plan.flightDepartureTime)) {
          errors.push("Fecha vuelta debe ser posterior a la fecha ida");
        }
        if (plan.startDate && plan.endDate && at(plan.endDate, plan.endTime) < at(plan.startDate, plan.startTime)) {
          errors.push("Salida hotel debe ser posterior al ingreso hotel");
        }

        if (plan.supplierCost === undefined || plan.supplierCost <= 0) errors.push("Costo proveedor (> $0)");
        if (plan.ta === undefined || plan.ta < 0) errors.push("Ganancia (>= $0)");
        if (!plan.supplierPaymentMethod) errors.push("Pagado al proveedor con (requerido)");
      }

      // Integrantes: requeridos en ambos tipos
      if (plan.guests && plan.guests.length > 0) {
        plan.guests.forEach((g, gIdx) => {
          if (!g.name || g.name.trim().length < 3 || g.name.trim().length > 70) {
            errors.push(`Integrante #${gIdx + 1}: Nombre completo (3-70 caracteres)`);
          } else if (/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/.test(g.name)) {
            errors.push(`Integrante #${gIdx + 1}: Nombre completo solo permite letras y espacios`);
          }
          if (!g.docType || g.docType.trim().length === 0) {
            errors.push(`Integrante #${gIdx + 1}: Tipo de documento es requerido`);
          }
          if (!g.docNumber || g.docNumber.trim().length < 5 || g.docNumber.trim().length > 20) {
            errors.push(`Integrante #${gIdx + 1}: Número de documento (5-20 caracteres)`);
          } else if (/[^a-zA-Z0-9]/.test(g.docNumber)) {
            errors.push(`Integrante #${gIdx + 1}: Número de documento debe ser alfanumérico`);
          }
        });
      } else {
        errors.push("Debes registrar al menos un integrante en el plan");
      }
    });

    revisar("checkin", form.checkIns, "Debes configurar al menos un check-in", "Check-in inválido", "El servicio de check-in", "checkinValidation", (check, errors) => {
      if (!check.passengerName || check.passengerName.trim().length === 0) errors.push("Nombre del pasajero (requerido)");
      if (!check.docType || check.docType.trim().length === 0) errors.push("Tipo de doc (requerido)");
      if (!check.docNumber || check.docNumber.trim().length === 0) errors.push("Nº de doc (requerido)");
      if (!check.flightOrReservation || check.flightOrReservation.trim().length < 3 || check.flightOrReservation.trim().length > 8) errors.push("Vuelo o reserva (3-8 chars)");
      if (!check.travelDate) errors.push("Fecha de viaje (requerido)");
      if (check.seat && check.seat.trim().length > 10) errors.push("Silla preferida (máx 10 chars)");

      const now = new Date();
      now.setHours(0, 0, 0, 0);
      if (!allowPastDates && check.travelDate && at(check.travelDate, check.travelTime) < now) errors.push("Fecha de viaje debe ser futura");
    });

    revisar("migration", form.migrations, "Debes configurar al menos una documentación migratoria", "Documento inválido", "El servicio de documentación migratoria", "migrationValidation", (mig, errors) => {
      if (!mig.passengerName || mig.passengerName.trim().length === 0) errors.push("Nombre del pasajero (requerido)");
      if (!mig.birthDate) errors.push("Fecha de nacimiento (requerida)");
      if (!mig.nationality || mig.nationality.trim().length === 0 || mig.nationality.length > 30) errors.push("Nacionalidad (1-30 chars)");
      if (!mig.docType) errors.push("Tipo de documento (requerido)");
      if (!mig.docNumber || mig.docNumber.trim().length < 5 || mig.docNumber.length > 20) errors.push("Número de documento (5-20 chars)");
      if (mig.docType === "Pasaporte" && !mig.passportExpiry) errors.push("Vencimiento de documento (requerido)");
      if (!mig.destinationCountry || mig.destinationCountry.trim().length === 0) errors.push("País de destino (requerido)");
      if (!mig.requestedDocType || mig.requestedDocType.trim().length === 0) errors.push("Trámite (requerido)");
      
      if (mig.email) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(mig.email)) errors.push("Correo electrónico inválido");
        if (!mig.email.endsWith(".com")) errors.push("Correo debe terminar en .com");
      }

      const now = new Date();
      now.setHours(0, 0, 0, 0);
      
      if (mig.birthDate && new Date(mig.birthDate) > now) errors.push("Fecha de nacimiento no puede ser futura");
      if (mig.passportExpiry && new Date(mig.passportExpiry) < now) errors.push("Vencimiento de documento no puede ser pasado");
    });

    revisar("simcard", form.simCards, "Debes configurar al menos una SIM card", "SIM card inválida", "El servicio de SIM card", "simCardValidation", (sim, errors) => {
      if (!sim.passengerName || sim.passengerName.trim().length === 0) errors.push("Nombre del titular (requerido)");
      if (!sim.destinationCountry || sim.destinationCountry.trim().length === 0) errors.push("País de destino (requerido)");
      if (!sim.arrivalDate) errors.push("Fecha de llegada (requerida)");
      if (!sim.tripDuration || isNaN(Number(sim.tripDuration)) || Number(sim.tripDuration) <= 0) errors.push("Duración del viaje (mayor a 0)");
      
      if (sim.email) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(sim.email)) errors.push("Correo electrónico inválido");
        if (!sim.email.endsWith(".com")) errors.push("Correo debe terminar en .com");
      }

      const now = new Date();
      now.setHours(0, 0, 0, 0);
      
      if (!allowPastDates && sim.arrivalDate && at(sim.arrivalDate, sim.arrivalTime) < now) errors.push("Fecha de llegada no puede ser pasada");
    });

    revisar("car", form.carRentals, "Debes configurar al menos una renta de vehículo", "Renta de vehículo inválida", "El servicio de renta de vehículo", "carRentalValidation", (car, errors) => {
      if (!car.mainDriver || car.mainDriver.trim().length === 0) errors.push("Conductor principal (requerido)");
      if (!car.pickupDate) errors.push("Recogida (requerida)");
      if (!car.returnDate) errors.push("Devolución (requerida)");
      
      const cleanLicense = car.licenseNumber ? car.licenseNumber.replace(/[\-\s]/g, "") : "";
      if (cleanLicense.length < 5 || cleanLicense.length > 18) {
        errors.push("Número de licencia (5-18 caracteres)");
      }
      
      if (car.additionalDrivers === undefined || car.additionalDrivers < 0 || car.additionalDrivers > 10) {
        errors.push("Conductores adicionales (0-10)");
      }

      if (!car.guaranteeCreditCard || car.guaranteeCreditCard.trim().length !== 4) {
        errors.push("Tarjeta de garantía (exactamente 4 dígitos)");
      }

      const now = new Date();
      now.setHours(0, 0, 0, 0);
      
      if (!allowPastDates && car.pickupDate && at(car.pickupDate, car.pickupTime) < now) errors.push("Recogida no puede ser pasada");
      if (!allowPastDates && car.returnDate && at(car.returnDate, car.returnTime) < now) errors.push("Devolución no puede ser pasada");
      if (car.pickupDate && car.returnDate && at(car.returnDate, car.returnTime) < at(car.pickupDate, car.pickupTime)) errors.push("Devolución debe ser posterior a la recogida");
    });

    revisar("finca", form.fincas, "Debes configurar al menos una renta de finca", "Renta de finca inválida", "El servicio de renta de finca", "fincaValidation", (finca, errors) => {
      if (!finca.fincaName || finca.fincaName.trim().length < 3 || finca.fincaName.trim().length > 30) errors.push("Nombre de la finca (3-30 caracteres)");
      if (!finca.fincaCity || finca.fincaCity.trim().length < 3 || finca.fincaCity.trim().length > 50) errors.push("Ciudad o pueblo (3-50 caracteres)");
      if (!finca.fincaAddress || finca.fincaAddress.trim().length < 5 || finca.fincaAddress.trim().length > 30) errors.push("Dirección de la finca (5-30 caracteres)");
      if (!finca.responsibleName || finca.responsibleName.trim().length === 0) errors.push("Responsable (requerido)");
      if (!finca.checkInDate) errors.push("Entrada (requerida)");
      if (!finca.checkOutDate) errors.push("Salida (requerida)");
      
      if (finca.adultsCount === undefined || isNaN(Number(finca.adultsCount)) || Number(finca.adultsCount) < 0 || Number(finca.adultsCount) > 999) errors.push("Número de adultos (0-999)");
      if (finca.childrenCount === undefined || isNaN(Number(finca.childrenCount)) || Number(finca.childrenCount) < 0 || Number(finca.childrenCount) > 999) errors.push("Número de niños (0-999)");

      const now = new Date();
      now.setHours(0, 0, 0, 0);
      
      if (!allowPastDates && finca.checkInDate && at(finca.checkInDate, finca.checkInTime) < now) errors.push("La entrada no puede ser pasada");
      if (!allowPastDates && finca.checkOutDate && at(finca.checkOutDate, finca.checkOutTime) < now) errors.push("La salida no puede ser pasada");
      if (finca.checkInDate && finca.checkOutDate && at(finca.checkOutDate, finca.checkOutTime) < at(finca.checkInDate, finca.checkInTime)) errors.push("La salida debe ser posterior a la entrada");
      if (!finca.supplierPaymentMethod) errors.push("Pagado al proveedor con (requerido)");
    });

    revisar("tour", form.tours, "Debes configurar al menos un tour", "Tour inválido", "El servicio de tour", "tourValidation", (tour, errors) => {
      if (!tour.passengerName || tour.passengerName.trim().length === 0) errors.push("Nombre del pasajero (requerido)");
      if (!tour.selectedTour || tour.selectedTour.trim().length === 0) errors.push("Nombre del tour (requerido)");
      if (!tour.preferredDate) errors.push("Fecha y hora del tour (requerida)");
      if (!tour.pickupPoint || tour.pickupPoint.trim().length === 0 || tour.pickupPoint.length > 30) errors.push("Punto de recogida (1-30 caracteres)");
      
      if (tour.adultsCount === undefined || isNaN(Number(tour.adultsCount)) || Number(tour.adultsCount) < 0 || Number(tour.adultsCount) > 999) errors.push("Número de adultos (0-999)");
      if (tour.childrenCount === undefined || isNaN(Number(tour.childrenCount)) || Number(tour.childrenCount) < 0 || Number(tour.childrenCount) > 999) errors.push("Número de niños (0-999)");

      if (!tour.supplierPaymentMethod) errors.push("Pagado al proveedor con (requerido)");
    });

    revisar("convention", form.conventions, "Debes configurar al menos un centro de convención", "Convención inválida", "El servicio de centro de convenciones", "conventionValidation", (conv, errors) => {
      if (!conv.placeName || conv.placeName.trim().length < 3 || conv.placeName.trim().length > 40) errors.push("Nombre del lugar (3-40 caracteres)");
      if (!conv.city || conv.city.trim().length < 3 || conv.city.trim().length > 40) errors.push("Ciudad (3-40 caracteres)");
      if (!conv.address || conv.address.trim().length < 5 || conv.address.trim().length > 40) errors.push("Dirección (5-40 caracteres)");
      if (!conv.requiredSpace || conv.requiredSpace.trim().length < 3 || conv.requiredSpace.trim().length > 40) errors.push("Espacio requerido (3-40 caracteres)");
      if (!conv.eventType || conv.eventType.trim().length < 3 || conv.eventType.trim().length > 40) errors.push("Tipo de evento (3-40 caracteres)");
      if (!conv.organization || conv.organization.trim().length === 0) errors.push("Organización (requerido)");
      if (!conv.contactName || conv.contactName.trim().length === 0) errors.push("Nombre de contacto (requerido)");
      if (!conv.startDate) errors.push("Fecha inicio (requerida)");
      if (!conv.endDate) errors.push("Fecha fin (requerida)");
      
      if (conv.estimatedAttendance === undefined || isNaN(Number(conv.estimatedAttendance)) || Number(conv.estimatedAttendance) < 0 || Number(conv.estimatedAttendance) > 999) errors.push("Asistencia estimada (0-999)");

      if (conv.email) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(conv.email)) errors.push("Correo electrónico inválido");
        if (!conv.email.endsWith(".com")) errors.push("Correo debe terminar en .com");
      }

      const now = new Date();
      now.setHours(0, 0, 0, 0);
      
      if (!allowPastDates && conv.startDate && at(conv.startDate, conv.startTime) < now) errors.push("Fecha inicio no puede ser pasada");
      if (!allowPastDates && conv.endDate && at(conv.endDate, conv.endTime) < now) errors.push("Fecha fin no puede ser pasada");
      if (conv.startDate && conv.endDate && at(conv.endDate, conv.endTime) < at(conv.startDate, conv.startTime)) errors.push("Fecha fin debe ser posterior a la de inicio");
      if (!conv.supplierPaymentMethod) errors.push("Pagado al proveedor con (requerido)");
    });

    revisar("restaurant", form.restaurants, "Debes configurar al menos un restaurante", "Restaurante inválido", "El servicio de restaurante", "restaurantValidation", (rest, errors) => {
      if (!rest.reservationName || rest.reservationName.trim().length === 0) errors.push("Nombre de reserva (requerido)");
      // Spec 048: `date` + `time`; `dateTime` es el formato anterior (un borrador viejo).
      if (!(rest.date ?? rest.dateTime)) errors.push("Fecha y hora (requerida)");
      if (!rest.phone || rest.phone.trim().length === 0) errors.push("Celular (requerido)");
      
      if (rest.peopleCount === undefined || isNaN(Number(rest.peopleCount)) || Number(rest.peopleCount) < 1 || Number(rest.peopleCount) > 999) errors.push("Nº de personas (1-999)");

      if (rest.tablePreference && (rest.tablePreference.trim().length < 3 || rest.tablePreference.length > 30)) {
        errors.push("Preferencia de mesa (3-30 caracteres)");
      }
      if (rest.menuType && (rest.menuType.trim().length < 3 || rest.menuType.length > 30)) {
        errors.push("Tipo de menú (3-30 caracteres)");
      }

      const now = new Date();
      now.setHours(0, 0, 0, 0);
      
      if (!allowPastDates && (rest.date ?? rest.dateTime) && at(rest.date ?? rest.dateTime, rest.time) < now) errors.push("Fecha y hora no puede ser pasada");

      if (rest.ta === undefined || rest.ta <= 0) {
        errors.push("Ganancia obligatoria (> $0)");
      }
    });

    revisar("visa", form.visas, "Debes configurar al menos una visa", "Visa inválida", "El servicio de visa", "visaValidation", (visa, errors) => {
      if (!visa.fullName || visa.fullName.trim().length === 0) errors.push("Nombre completo (requerido)");
      
      if (!visa.birthDate) {
        errors.push("Fecha de nacimiento (requerida)");
      } else {
        const now = new Date();
        now.setHours(0, 0, 0, 0);
        if (new Date(visa.birthDate) > now) {
          errors.push("Fecha de nacimiento no puede ser futura");
        }
      }

      if (!visa.nationality || visa.nationality.trim().length < 3 || visa.nationality.trim().length > 30) {
        errors.push("Nacionalidad (3-30 caracteres)");
      } else if (/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/.test(visa.nationality)) {
        errors.push("Nacionalidad solo permite letras");
      }

      if (!visa.docType) errors.push("Tipo de documento (requerido)");

      if (!visa.docNumber || visa.docNumber.trim().length < 5 || visa.docNumber.length > 20) {
        errors.push("Número de documento (5-20 chars)");
      } else if (/[^a-zA-Z0-9]/.test(visa.docNumber)) {
        errors.push("Número de documento debe ser alfanumérico");
      }

      if (visa.docType === "Pasaporte" && !visa.passportExpiration) {
        errors.push("Vencimiento de documento (requerido)");
      } else if (visa.passportExpiration) {
        const now = new Date();
        now.setHours(0, 0, 0, 0);
        if (new Date(visa.passportExpiration) < now) {
          errors.push("Vencimiento de documento no puede ser pasado");
        }
      }

      if (!visa.countryApplying || visa.countryApplying.trim().length < 3 || visa.countryApplying.trim().length > 30) {
        errors.push("País al que aplica (3-30 caracteres)");
      } else if (/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/.test(visa.countryApplying)) {
        errors.push("País al que aplica solo permite letras");
      }

      if (visa.email) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(visa.email)) errors.push("Correo electrónico inválido");
        if (!visa.email.endsWith(".com")) errors.push("Correo debe terminar en .com");
      }

      if (visa.estimatedTravelDate) {
        const now = new Date();
        now.setHours(0, 0, 0, 0);
        if (new Date(visa.estimatedTravelDate) < now) {
          errors.push("Fecha estimada de viaje no puede ser pasada");
        }
      }
    });

    revisar("passport", form.passports, "Debes configurar al menos un pasaporte", "Pasaporte inválido", "El trámite de pasaporte", "passportValidation", (passport, errors) => {
      if (!passport.fullName || passport.fullName.trim().length === 0) errors.push("Nombre completo (requerido)");
      if (!passport.idNumber || passport.idNumber.trim().length === 0) errors.push("Número de identificación (requerido)");
      
      if (!passport.birthDate) {
        errors.push("Fecha de nacimiento (requerida)");
      } else {
        const now = new Date();
        now.setHours(0, 0, 0, 0);
        if (new Date(passport.birthDate) > now) {
          errors.push("Fecha de nacimiento no puede ser futura");
        }
      }

      if (!passport.residenceCity || passport.residenceCity.trim().length === 0) {
        errors.push("Ciudad de residencia (requerida)");
      } else {
        if (passport.residenceCity.length > 85) {
          errors.push("Ciudad de residencia (máximo 85 caracteres)");
        }
        if (/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/.test(passport.residenceCity)) {
          errors.push("Ciudad de residencia no debe tener números ni caracteres especiales");
        }
      }

      if (passport.estimatedTravelDate) {
        const now = new Date();
        now.setHours(0, 0, 0, 0);
        if (new Date(passport.estimatedTravelDate) < now) {
          errors.push("Fecha estimada de viaje no puede ser pasada");
        }
      }

      if (!passport.phone || passport.phone.trim().length === 0) {
        errors.push("Teléfono de contacto (requerido)");
      } else {
        if (passport.phone.length > 15) {
          errors.push("Teléfono de contacto (máximo 15 caracteres)");
        }
        if (/[a-zA-Z]/.test(passport.phone)) {
          errors.push("Teléfono de contacto no puede contener letras");
        }
      }
    });

    revisar("pet", form.petServices, "Debes configurar al menos un transporte de mascotas", "Transporte de mascotas inválido", "El transporte de mascota", "petValidation", (pet, errors) => {
      if (!pet.ownerName || pet.ownerName.trim().length === 0) {
        errors.push("Nombre del dueño (requerido)");
      } else if (/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/.test(pet.ownerName)) {
        errors.push("Nombre del dueño solo permite letras");
      }

      if (!pet.petName || pet.petName.trim().length === 0) {
        errors.push("Nombre de la mascota (requerido)");
      } else if (/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/.test(pet.petName)) {
        errors.push("Nombre de la mascota solo permite letras");
      }

      if (!pet.breed || pet.breed.trim().length === 0) {
        errors.push("Raza (requerida)");
      } else if (/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/.test(pet.breed)) {
        errors.push("Raza solo permite letras");
      }

      if (pet.weight === undefined || isNaN(pet.weight) || pet.weight < 0 || pet.weight > 999.9) {
        errors.push("Peso debe ser entre 0 y 999.9 kg");
      }
      if (pet.transportCompany && (pet.transportCompany.length < 3 || pet.transportCompany.length > 40)) {
        errors.push("Nombre de empresa (3-40 caracteres)");
      }

      if (!pet.travelDate) {
        errors.push("Fecha de viaje (requerida)");
      } else {
        const now = new Date();
        now.setHours(0, 0, 0, 0);
        if (new Date(pet.travelDate) < now) {
          errors.push("Fecha de viaje no puede ser pasada");
        }
      }

      if (!pet.destinationCountry || pet.destinationCountry.trim().length < 3 || pet.destinationCountry.trim().length > 30) {
        errors.push("País destino (3-30 caracteres)");
      } else if (/[^a-zA-ZáéíóúÁÉÍÓÚñÑ\s]/.test(pet.destinationCountry)) {
        errors.push("País destino solo permite letras");
      }

      if (!pet.phone || pet.phone.trim().length === 0) {
        errors.push("Teléfono (requerido)");
      } else {
        if (pet.phone.length > 15) {
          errors.push("Teléfono (máximo 15 caracteres)");
        }
        if (/[a-zA-Z]/.test(pet.phone)) {
          errors.push("Teléfono no puede contener letras");
        }
      }
      if (!pet.supplierPaymentMethod) errors.push("Pagado al proveedor con (requerido)");
    });

    // El documento de cada persona, con las reglas del servidor: un 422 al final del asistente es tarde.
    if (!errs.products) {
      const malo = documentoDePersonaInvalido(form, (data.config.documentTypes as any[]) || []);
      if (malo) { errs.products = malo; notify(malo); }
    }
  }
  if (step === 3) {
    if (!form.total || Number(form.total) <= 0) errs.total = "El valor total debe ser mayor a $0";
    
    // El estado no se elige: sale de los pagos con la misma regla que el servidor.
    const totalPagado = (form.payments || []).reduce((suma, p) => suma + (Number(p.amount) || 0), 0);
    const estado = saleStatusFromPayments(totalPagado, Number(form.total) || 0);

    const hasPayments = form.payments && form.payments.length > 0;
    if (estado !== "credito" && !form.paymentMethod && !hasPayments) {
      errs.paymentMethod = "La forma de pago es obligatoria";
    }

    // Spec 069: cada abono, repartido entre los servicios, y sin pasar lo que vale cada uno.
    const reparto = wizardAllocationProblem(form);
    if (reparto) errs.payments = reparto;

    // Mismo criterio que el backend: es un crédito si lo pagado no cubre el
    // total. Comprobarlo aquí evita que el asistente deje avanzar para recibir
    // después un 422.
    const esCredito = estado !== "pagado";
    if (esCredito) {
      if (!form.creditDueDate) {
        errs.creditDueDate = "La fecha de vencimiento es obligatoria";
      } else {
        const selectedDate = new Date(form.creditDueDate);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        selectedDate.setHours(0, 0, 0, 0);
        if (selectedDate < today) {
          errs.creditDueDate = "La fecha de vencimiento no puede ser anterior a hoy";
        }
      }
    }
  }
  return errs;
}
