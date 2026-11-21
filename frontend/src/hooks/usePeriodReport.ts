import { useCallback, useEffect, useRef, useState } from 'react';
import { getPeriodReport, type PeriodReport } from '../api/stats';

/**
 * El informe de Estadísticas para el rango del Dashboard (spec 053). Cada petición lleva su número y solo la
 * última puede escribir el estado: si el usuario cambia de rango antes de que llegue la anterior, esa
 * respuesta tardía se descarta en vez de pintar el periodo equivocado. Al pedir otro periodo el informe se
 * vacía: si la petición falla, la pantalla muestra el error, no las cifras del periodo anterior. `reload`
 * repite la petición.
 */
export function usePeriodReport(dateFrom?: string, dateTo?: string) {
  const [report, setReport] = useState<PeriodReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const lastRequest = useRef(0);

  useEffect(() => {
    const request = ++lastRequest.current;
    // El informe anterior es de otro periodo (o falló): no se deja en pantalla como si fuera el nuevo, ni
    // mientras carga ni si esta petición falla.
    setReport(null);
    setIsLoading(true);
    setError(null);
    const params: { dateFrom?: string; dateTo?: string } = {};
    if (dateFrom) params.dateFrom = dateFrom;
    if (dateTo) params.dateTo = dateTo;
    getPeriodReport(params)
      .then((data) => { if (request === lastRequest.current) setReport(data); })
      .catch((err) => {
        if (request !== lastRequest.current) return;
        console.error('[PERIOD_REPORT_FAILED]', err);
        setError('No se pudo cargar el informe.');
      })
      .finally(() => { if (request === lastRequest.current) setIsLoading(false); });
  }, [dateFrom, dateTo, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { report, isLoading, error, reload };
}
