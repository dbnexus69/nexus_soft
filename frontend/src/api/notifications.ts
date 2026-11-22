import api from './client';
import type { Flight } from '../types';
import type { Recurso } from './tipos';
import { automaticHeaders } from './automatic';

/** Un crédito de la campana (spec 058). `dueDate` es un día `AAAA-MM-DD`; `saleNumber`, el número de la agencia. */
export interface CreditNotice {
  saleId: number;
  saleNumber: number;
  /** El cliente de la venta: el enlace abre la cartera con él solo. `null` en una venta sin cliente. */
  clientId: number | null;
  client: string | null;
  balance: number;
  dueDate: string;
  overdue: boolean;
}

/**
 * `GET /notifications` (spec 058). Una sección que el usuario no puede ver (sin permiso de ver itinerarios o
 * ventas) no viene. Cada una trae hasta 10 filas; los conteos son de todo.
 */
export interface NotificationSummary {
  total: number;
  checkins?: { count: number; windowHours: number; items: Flight[] };
  credits?: {
    overdue: { count: number; amount: number };
    dueSoon: { count: number; amount: number };
    windowDays: number;
    items: CreditNotice[];
  };
}

/**
 * `automatic`: la lee el navegador solo (cada 5 minutos o al volver a la pestaña), no el usuario. Va con
 * `X-Nexus-Background`, y el servidor valida la sesión sin renovarla: dejar la app abierta no debe impedir que
 * la sesión caduque por inactividad (spec 058).
 */
export async function getNotifications({ automatic = false }: { automatic?: boolean } = {}) {
  const res = await api.get<Recurso<NotificationSummary>>('/notifications', { headers: automaticHeaders(automatic) });
  return res.data.data;
}
