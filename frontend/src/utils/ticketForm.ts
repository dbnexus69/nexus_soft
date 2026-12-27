import { useEffect } from "react";
import type { SetField } from "../components/sales/wizardData";
import type { Client, ConfigData, FlightLeg, TicketData } from "../types";

/** Lo que el formulario de tiquetería hace con un tiquete entero (spec 076). Las reglas de formato, en `ticketRules.ts`. */

type Catalogos = Pick<ConfigData, "airlines" | "suppliers" | "airports" | "baggage">;

const igual = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();

/** El único elemento que coincide, con preferencia por los activos; si hay varios no se adivina. */
function unico<T extends { status?: string }>(lista: T[], coincide: (x: T) => boolean): T | undefined {
  const todos = lista.filter(coincide);
  const activos = todos.filter((x) => x.status !== "Inactivo");
  const candidatos = activos.length ? activos : todos;
  return candidatos.length === 1 ? candidatos[0] : undefined;
}

const planDe = (config: Catalogos, texto: string) => unico<Catalogos["baggage"][number] & { status?: string }>(
  config.baggage, (b) => String(b.id) === texto.trim() || igual(`${b.airlineName} - ${b.fareType}`, texto));

/** Los ids que faltan en un tiquete (o tramo) guardado solo con texto. Sin cambios, devuelve el mismo objeto. */
function completar<T extends { airline?: string; airlineId?: number | null; baggagePlan?: string; baggagePlanId?: number | null }>(
  item: T, config: Catalogos,
): T {
  const patch: Record<string, unknown> = {};
  if (!item.airlineId && item.airline) {
    const a = unico(config.airlines, (x) => igual(x.name, item.airline));
    if (a) patch.airlineId = a.id;
  }
  if (!item.baggagePlanId && item.baggagePlan) {
    const b = planDe(config, item.baggagePlan);
    if (b) Object.assign(patch, { baggagePlanId: b.id, baggagePlan: `${b.airlineName} - ${b.fareType}` });
  }
  return Object.keys(patch).length ? { ...item, ...patch } : item;
}

function completarTramo(tramo: FlightLeg, config: Catalogos): FlightLeg {
  let t = completar(tramo, config);
  const aeropuerto = (codigo: string) => unico(config.airports, (a) => igual(a.abbreviation, codigo))?.id;
  if (!t.originId && t.origin) {
    const id = aeropuerto(t.origin);
    if (id) t = { ...t, originId: id };
  }
  if (!t.destinationId && t.destination) {
    const id = aeropuerto(t.destination);
    if (id) t = { ...t, destinationId: id };
  }
  return t;
}

/** `lista.map` que conserva la lista si ningún elemento cambió. */
function mapear<T>(lista: T[], fn: (x: T) => T): T[] {
  const nueva = lista.map(fn);
  return nueva.some((x, i) => x !== lista[i]) ? nueva : lista;
}

/**
 * Los borradores y cotizaciones anteriores a la spec 076 traen solo texto (aerolínea y proveedor por nombre,
 * aeropuertos por código IATA, plan como «Aerolínea - tarifa»): se busca su id en los catálogos para que los selects
 * no salgan vacíos.
 */
/**
 * Un pasajero de antes trae nombre y documento, no `clientId`: se elige el único cliente activo con ese documento
 * (y su tipo, si lo trae), si ningún otro pasajero del tiquete lo tiene ya.
 */
function completarPasajeros(pasajeros: TicketData["passengers"], clientes: Client[]): TicketData["passengers"] {
  if (!clientes.length) return pasajeros;
  const usados = new Set(pasajeros.map((p) => p.clientId).filter(Boolean));
  return mapear(pasajeros, (p) => {
    if (p.clientId || !String(p.docNumber ?? "").trim()) return p;
    const c = unico(clientes.filter((x) => x.status !== "inactive" && x.id != null), (x) =>
      igual(x.docNumber, p.docNumber) && (!p.docType || igual(x.docType, p.docType)));
    if (!c || usados.has(c.id)) return p;
    usados.add(c.id);
    return { ...p, clientId: c.id };
  });
}

function completarTiquete(ticket: TicketData, config: Catalogos, clientes: Client[]): TicketData {
  let t = completar(ticket, config);
  if (t.passengers?.length) {
    const pasajeros = completarPasajeros(t.passengers, clientes);
    if (pasajeros !== t.passengers) t = { ...t, passengers: pasajeros };
  }
  if (!t.supplierId && t.supplier) {
    const s = unico(config.suppliers, (x) => igual(x.name, t.supplier));
    if (s) t = { ...t, supplierId: s.id };
  }
  const tramo = (l: FlightLeg) => completarTramo(l, config);
  for (const key of ["legs", "outboundStops", "returnStops"] as const) {
    const lista = t[key];
    if (!lista) continue;
    const nueva = mapear(lista, tramo);
    if (nueva !== lista) t = { ...t, [key]: nueva };
  }
  if (t.returnLeg) {
    const vuelta = tramo(t.returnLeg);
    if (vuelta !== t.returnLeg) t = { ...t, returnLeg: vuelta };
  }
  return t;
}

export function completarIdsDeTiquetes(tickets: TicketData[], config: Catalogos, clientes: Client[] = []): TicketData[] {
  return mapear(tickets, (t) => completarTiquete(t, config, clientes));
}

/** Completa los ids de los tiquetes del formulario cuando se cargan (o cuando llegan los catálogos o los clientes). */
export function useTicketCatalogIds(tickets: TicketData[] | undefined, config: Catalogos, set: SetField, clientes: Client[] = SIN_CLIENTES) {
  useEffect(() => {
    if (tickets && completarIdsDeTiquetes(tickets, config, clientes) !== tickets) {
      set("tickets", (actuales: TicketData[]) => completarIdsDeTiquetes(actuales, config, clientes));
    }
  }, [tickets, config, clientes]); // eslint-disable-line react-hooks/exhaustive-deps
}
const SIN_CLIENTES: Client[] = [];

/**
 * Cambiar la aerolínea del tiquete: los tramos, escalas y vuelta sin aerolínea propia la heredan, así que su plan de
 * equipaje (de la anterior) se limpia junto con el del tiquete.
 */
export function cambiarAerolineaDelTiquete(ticket: TicketData, patch: Partial<TicketData>): Partial<TicketData> {
  const limpiar = (l: FlightLeg): FlightLeg => (l.airlineId ? l : { ...l, baggagePlanId: null, baggagePlan: "" });
  return {
    ...patch,
    legs: ticket.legs.map(limpiar),
    ...(ticket.outboundStops ? { outboundStops: ticket.outboundStops.map(limpiar) } : {}),
    ...(ticket.returnLeg ? { returnLeg: limpiar(ticket.returnLeg) } : {}),
    ...(ticket.returnStops ? { returnStops: ticket.returnStops.map(limpiar) } : {}),
  };
}

/** Si algún importe tiene texto que no es un importe (`NaN`, lo que entrega `ImporteInput`): no se puede guardar. */
export function hayImporteInvalido(tickets: Pick<TicketData, "supplierCost" | "ta">[]): boolean {
  return tickets.some((t) => Number.isNaN(t.supplierCost) || Number.isNaN(t.ta));
}
