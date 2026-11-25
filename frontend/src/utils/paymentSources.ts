/**
 * Medios de pago de la agencia: de dónde sale el dinero para pagar a proveedores y comisionistas
 * (docs/designs/medios-de-pago-de-la-agencia.md). Viven en `data.config.cards`, la sección que
 * conserva el nombre de cuando solo eran tarjetas.
 */
import type { ConfigData } from '../types';

export type PaymentSource = ConfigData['cards'][number];
export type PaymentSourceType = PaymentSource['type'];

/**
 * Los tipos con su etiqueta, en el MISMO orden en que se declaran en el enum `PaymentSourceType`
 * (schema.prisma): Postgres ordena un enum por ese orden, así que ordenar por «Tipo» en
 * Configuración agrupa igual que los selectores del asistente y de liquidar. Un tipo nuevo va en
 * el mismo sitio en los dos lados.
 */
export const PAYMENT_SOURCE_TYPES: { value: PaymentSourceType; label: string }[] = [
  { value: 'credit_card', label: 'Tarjeta de crédito' },
  { value: 'debit_card', label: 'Tarjeta débito' },
  { value: 'bank_account', label: 'Cuenta bancaria' },
  { value: 'cash', label: 'Efectivo' },
  { value: 'other', label: 'Otro' },
];

const ORDEN = new Map(PAYMENT_SOURCE_TYPES.map((t, i) => [t.value, i]));

export function paymentSourceTypeLabel(type: PaymentSourceType | null | undefined): string {
  return PAYMENT_SOURCE_TYPES.find(t => t.value === type)?.label ?? '';
}

/** «Visa empresarial (**1234)», o solo el nombre si no tiene dígitos. */
export function paymentSourceName(m: Pick<PaymentSource, 'name' | 'lastFourDigits'>): string {
  return m.lastFourDigits ? `${m.name} (**${m.lastFourDigits})` : m.name;
}

/**
 * Opciones para elegir un medio: los activos y, aunque esté inactivo, el que ya está elegido (al
 * corregir una venta el selector tiene que encontrar su valor). Ordenadas por tipo y por nombre, con
 * el tipo en la etiqueta: quedan agrupadas y se puede buscar «efectivo» o «cuenta».
 */
export function paymentSourceOptions(sources: PaymentSource[] = [], selectedId?: string): { value: string; label: string }[] {
  return sources
    .filter(m => m.status !== 'Inactivo' || String(m.id) === selectedId)
    .sort((a, b) => (ORDEN.get(a.type) ?? 99) - (ORDEN.get(b.type) ?? 99) || a.name.localeCompare(b.name, 'es'))
    .map(m => ({
      value: String(m.id),
      label: `${paymentSourceName(m)} · ${paymentSourceTypeLabel(m.type)}${m.status === 'Inactivo' ? ' (inactivo)' : ''}`,
    }));
}
