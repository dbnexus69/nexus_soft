import { z } from "zod";

export const passengerSchema = z.object({
  name: z.string().min(1, "El nombre es obligatorio"),
  docType: z.string().optional(),
  docNumber: z.string().optional(),
  birthDate: z.string().optional(),
  esTitular: z.boolean().optional(),
  asientos: z.array(z.object({ tramo: z.number(), asiento: z.string() })).optional(),
  nroReserva: z.string().optional(),
  nroTiquete: z.string().optional()
}).refine(data => data.name.trim().length > 0, {
  message: "Nombre inválido",
  path: ["name"]
});

export const flightLegSchema = z.object({
  origin: z.string().min(1, "Origen es requerido"),
  destination: z.string().min(1, "Destino es requerido"),
  flightNumber: z.string().min(3, "Mínimo 3 caracteres").max(6, "Máximo 6 caracteres"),
  date: z.string().min(1, "Fecha de salida requerida"),
  arrivalDate: z.string().min(1, "Fecha de llegada requerida"),
});

export const ticketSchema = z.object({
  airline: z.string().min(1, "Aerolínea requerida"),
  supplier: z.string().min(1, "Proveedor requerido"),
  flightMode: z.enum(["one_way", "round_trip"]),
  hasStops: z.boolean().optional(),
  returnHasStops: z.boolean().optional(),
  
  passengers: z.array(passengerSchema).min(1, "Debe haber al menos un pasajero"),
  
  legs: z.array(flightLegSchema).min(1, "Debe haber al menos un trayecto"),
  outboundStops: z.array(flightLegSchema).optional(),
  
  returnLeg: flightLegSchema.optional(),
  returnStops: z.array(flightLegSchema).optional(),
  supplierCost: z.number().min(0, "Obligatorio"),
  ta: z.number().min(0, "Obligatorio"),
  // Opcional: el servidor lo acepta vacío.
  supplierPaymentMethod: z.string().optional(),
}).superRefine((data, ctx) => {
  // Las mismas reglas que el servidor (`products.schema.js` y `productValidation.js::validarTiquetes`): la reserva
  // y el tiquete del titular son obligatorios; los de los demás pasajeros, si se escriben, con el mismo formato.
  const titular = data.passengers.find(p => p.esTitular) || data.passengers[0];
  data.passengers.forEach((p, i) => {
    const esTitular = p === titular;
    const reserva = p.nroReserva?.trim() || "";
    if ((esTitular || reserva) && !/^[A-Z0-9]{3,8}$/.test(reserva)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `N° de reserva ${esTitular ? "del titular" : `del pasajero ${i + 1}`} inválido (3 a 8 letras mayúsculas o números)`,
        path: ["passengers", i, "nroReserva"]
      });
    }
    const tiquete = p.nroTiquete?.trim() || "";
    if ((esTitular || tiquete) && (tiquete.length < 8 || tiquete.length > 16)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `N° de tiquete ${esTitular ? "del titular" : `del pasajero ${i + 1}`} inválido (8 a 16 caracteres)`,
        path: ["passengers", i, "nroTiquete"]
      });
    }
  });

  if (data.hasStops && (!data.outboundStops || data.outboundStops.length === 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Escalas de ida requeridas",
      path: ["outboundStops"]
    });
  }

  if (data.flightMode === "round_trip") {
    if (!data.returnLeg) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Vuelo de vuelta requerido",
        path: ["returnLeg"]
      });
    }
    if (data.returnHasStops && (!data.returnStops || data.returnStops.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Escalas de vuelta requeridas",
        path: ["returnStops"]
      });
    }
  }
});

