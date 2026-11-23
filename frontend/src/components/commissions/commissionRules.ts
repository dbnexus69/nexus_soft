import type { CommissionAgent } from '../../types';

/**
 * El mínimo que un comisionista tiene que acumular para retirar. El servidor ya
 * lo manda resuelto (el suyo o el de por defecto); 50.000 solo para uno de antes
 * que llegara sin el campo, el mismo valor que `MINIMO_PARA_RETIRAR` del backend.
 */
export const DEFAULT_PAYMENT_MINIMUM = 50000;

export const paymentMinimum = (agent?: CommissionAgent | null): number =>
  Number(agent?.paymentThreshold) > 0 ? Number(agent?.paymentThreshold) : DEFAULT_PAYMENT_MINIMUM;

/** Ya llegó a su mínimo: se puede liquidar. */
export const canWithdraw = (agent: CommissionAgent) =>
  Number(agent?.accumulated || 0) > 0 && Number(agent?.accumulated || 0) >= paymentMinimum(agent);

/** El mensaje de la API ya está escrito para quien usa la pantalla; `fallback` cubre lo que no llega a ella (sin red, 500). */
export const apiMessage = (err: any, fallback: string): string => err?.response?.data?.error?.message || fallback;

/** Abreviatura de un tipo de documento del catálogo (la regla del número usa la abreviatura). */
export const docTypeAbbreviation = (dt?: { abbreviation?: string; name?: string }): string => dt?.abbreviation || dt?.name || '';
