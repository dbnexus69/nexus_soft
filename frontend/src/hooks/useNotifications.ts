import { useCallback, useEffect, useRef, useState } from 'react';
import { getNotifications, type NotificationSummary } from '../api';

/** Cada cuánto se relee con la pestaña visible (spec 058). Sin WebSockets: los avisos cambian en minutos, no en segundos. */
const INTERVAL_MS = 5 * 60 * 1000;

/**
 * Los avisos de la campana (spec 058). Se leen al montar, al volver a la pestaña y cada 5 minutos con la pestaña
 * visible; `reload` los relee a pedido (al abrir el panel). Un fallo no borra lo último que se cargó: `error`
 * queda en true y la campana lo dice, pero no muestra «sin avisos» por un error. Una respuesta tardía de una
 * petición anterior se descarta.
 */
export function useNotifications(enabled: boolean) {
  const [data, setData] = useState<NotificationSummary | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const lastRequest = useRef(0);

  // `automatic`: el sondeo y la vuelta a la pestaña, que no renuevan la sesión. Al montar (se acaba de entrar o
  // navegar) y al abrir el panel sí es el usuario.
  const reload = useCallback(async ({ automatic = false }: { automatic?: boolean } = {}) => {
    const request = ++lastRequest.current;
    setLoading(true);
    try {
      const next = await getNotifications({ automatic });
      if (request !== lastRequest.current) return;
      setData(next);
      setError(false);
    } catch {
      if (request === lastRequest.current) setError(true);
    } finally {
      if (request === lastRequest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    reload();
    const ifVisible = () => { if (document.visibilityState === 'visible') reload({ automatic: true }); };
    const timer = window.setInterval(ifVisible, INTERVAL_MS);
    document.addEventListener('visibilitychange', ifVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', ifVisible);
    };
  }, [enabled, reload]);

  return { data, error, loading, reload };
}
