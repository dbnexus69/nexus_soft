import { z } from "zod";
import { esAsiento, esFechaReal, esIdPositivo, esReserva, esTiquete, esVuelo, MENSAJES, parseImporte } from "../../utils/ticketRules";

/**
 * Lo que exige una venta directa de tiquetería (spec 076). Las mismas reglas que `backend/src/schemas/products.schema.js`
 * y `productValidation.js::validarTiquetes`: el formato lo comprueba `utils/ticketRules.ts` (espejo del servidor), y los
 * catálogos llegan por id desde un select de elementos activos. Un borrador no pasa por aquí: se guarda con lo que tenga.
 */

const vacio = (v: unknown): boolean => v === undefined || v === null || v === "";

/** Un id de catálogo obligatorio: el select manda un número, y «sin elegir» es `null`. */
const idRequerido = (mensaje: string) =>
  z.number({ error: mensaje })
    .nullable()
    .refine((v) => v !== null && esIdPositivo(v), mensaje);

/** Un id de catálogo opcional: vacío es «no puesto»; si está, tiene que ser un id. */
const idOpcional = (mensaje: string) =>
  z.number().nullable().optional().refine((v) => vacio(v) || esIdPositivo(v), mensaje);

/**
 * Un importe obligatorio: número mayor o igual a 0, con hasta 2 decimales. El campo entrega `null` si está vacío
 * (obligatorio) y `NaN` si el texto no es un importe (formato): así el mensaje no dice «obligatorio» a un campo lleno.
 */
const importeRequerido = (mensaje: string) =>
  z.number({
    error: (iss) => (iss.input === undefined || iss.input === null
      ? mensaje
      : `el importe debe ser ${MENSAJES.importe}`),
  })
    .nullable()
    .refine((v) => v !== null && parseImporte(v).ok, mensaje);

const fechaOpcional = z.string().optional().refine((v) => vacio(v) || esFechaReal(v), `la fecha debe ser ${MENSAJES.fecha}`);

export const passengerSchema = z.object({
  clientId: idOpcional("El cliente del pasajero no es válido"),
  name: z.string().optional(),
  docType: z.string().optional(),
  docNumber: z.string().optional(),
  birthDate: z.string().optional(),
  esTitular: z.boolean().optional(),
  asientos: z.array(z.object({
    tramo: z.number(),
    asiento: z.string().refine(esAsiento, `el asiento lleva ${MENSAJES.asiento}`),
  })).optional(),
  // Se recorta antes de validar, como el servidor: solo espacios cuenta como vacío.
  nroReserva: z.string().optional().transform((v) => v?.trim()).refine((v) => vacio(v) || esReserva(v), `la reserva lleva ${MENSAJES.reserva}`),
  nroTiquete: z.string().optional().transform((v) => v?.trim()).refine((v) => vacio(v) || esTiquete(v), `el número de tiquete lleva ${MENSAJES.tiquete}`),
});

export const flightLegSchema = z.object({
  origin: z.string().optional(),
  destination: z.string().optional(),
  originId: idRequerido("Falta el aeropuerto de origen"),
  destinationId: idRequerido("Falta el aeropuerto de destino"),
  airlineId: idOpcional("La aerolínea del tramo no es válida"),
  baggagePlanId: idOpcional("El plan de equipaje no es válido"),
  flightNumber: z.string().refine((v) => esVuelo(v), `el número de vuelo lleva ${MENSAJES.vuelo}`),
  date: fechaOpcional,
  arrivalDate: fechaOpcional,
  time: z.string().optional(),
  arrivalTime: z.string().optional(),
  ticketNumber: z.string().optional().refine((v) => vacio(v) || esTiquete(v), `el número de tiquete lleva ${MENSAJES.tiquete}`),
});

export const ticketSchema = z.object({
  airlineId: idRequerido("Falta la aerolínea"),
  airline: z.string().optional(),
  supplierId: idRequerido("Falta el proveedor"),
  supplier: z.string().optional(),
  flightMode: z.enum(["one_way", "round_trip"]),
  baggagePlanId: idOpcional("El plan de equipaje no es válido"),
  hasStops: z.boolean().optional(),
  returnHasStops: z.boolean().optional(),

  passengers: z.array(passengerSchema).min(1, "Debe haber al menos un pasajero"),

  legs: z.array(flightLegSchema).min(1, "Debe haber al menos un trayecto"),
  outboundStops: z.array(flightLegSchema).optional(),

  returnLeg: flightLegSchema.optional(),
  returnStops: z.array(flightLegSchema).optional(),
  supplierCost: importeRequerido("El costo del proveedor es obligatorio"),
  ta: importeRequerido("La ganancia es obligatoria"),
  // Opcional: el servidor lo acepta vacío.
  supplierPaymentMethod: z.string().optional(),
}).superRefine((data, ctx) => {
  // Cada pasajero es un cliente. El titular (o el primero) lleva reserva y tiquete obligatorios.
  const titular = data.passengers.find((p) => p.esTitular) || data.passengers[0];
  const vistos = new Set<unknown>();
  data.passengers.forEach((p, i) => {
    if (vacio(p.clientId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Elige el cliente del pasajero o quita el pasajero", path: ["passengers", i, "clientId"] });
    } else if (vistos.has(p.clientId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Este cliente ya viaja en este tiquete", path: ["passengers", i, "clientId"] });
    } else {
      vistos.add(p.clientId);
    }
    if (p === titular) {
      if (!(p.nroReserva ?? "").trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "El número de reserva del titular es obligatorio", path: ["passengers", i, "nroReserva"] });
      }
      if (!(p.nroTiquete ?? "").trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "El número de tiquete del titular es obligatorio", path: ["passengers", i, "nroTiquete"] });
      }
    }
  });

  // Escalas y vuelta: lo que el formulario declara debe venir con sus tramos (las mismas reglas que el servidor).
  if (data.hasStops && (!data.outboundStops || data.outboundStops.length === 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Escalas de ida requeridas", path: ["outboundStops"] });
  }
  if (data.flightMode === "round_trip") {
    if (!data.returnLeg) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Vuelo de vuelta requerido", path: ["returnLeg"] });
    }
    if (data.returnHasStops && (!data.returnStops || data.returnStops.length === 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Escalas de vuelta requeridas", path: ["returnStops"] });
    }
  }
});
