import { useEffect, useState } from 'react';
import * as api from '../../../api';
import { fetchAllPages } from '../../../api/fetchAll';
import type { Flight, CruiseCalendarEvent } from '../../../types';
import { monthRange } from './calendarModel';

/**
 * Los vuelos y cruceros de un mes, con su estado de carga.
 *
 * - El rango va como días (AAAA-MM-DD) de Bogotá: con `toISOString()` de fechas
 *   locales el mes se corría según la zona de quien lo mira.
 * - `fetchAllPages` y no `perPage: 100`: el servidor topa en 100 y un mes con
 *   más tramos perdía el resto sin avisar. El rango es un mes, así que recorrer
 *   sus páginas está acotado.
 * - `loading` sigue en true mientras los datos en memoria sean de otro mes: sin
 *   eso, al cambiar de mes los días salían vacíos «como si no hubiera vuelos».
 * - Si fallan los cruceros (p. ej. la migración aún no está), los vuelos se ven
 *   igual y solo se avisa de los cruceros (spec 042).
 */
export function useMonthFlights(year: number, month: number, refreshKey: number) {
  const [flights, setFlights] = useState<Flight[]>([]);
  const [cruises, setCruises] = useState<CruiseCalendarEvent[]>([]);
  const [loadedMonth, setLoadedMonth] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cruisesError, setCruisesError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const monthKey = `${year}-${month}`;

  useEffect(() => {
    const { from, to } = monthRange(year, month);
    let alive = true;
    setError(null);
    setCruisesError(false);
    Promise.all([
      fetchAllPages<Flight>(api.listFlights, { dateFrom: from, dateTo: to }),
      api.listCruisesCalendar({ dateFrom: from, dateTo: to }).catch((err) => {
        console.error('[CRUISE_CALENDAR_FAILED]', err?.message);
        return null;
      }),
    ])
      .then(([flightPage, cruiseList]) => {
        if (!alive) return;
        setFlights(flightPage.data);
        setCruises(cruiseList ?? []);
        setCruisesError(cruiseList === null);
        setLoadedMonth(monthKey);
      })
      .catch((err: any) => {
        if (!alive) return;
        setFlights([]);
        setCruises([]);
        // Sin datos de ningún mes: al reintentar, `loading` vuelve a true y la
        // rejilla espera en vez de enseñar el mes vacío.
        setLoadedMonth(null);
        setError(err?.response?.data?.error?.message || 'No se pudieron cargar los vuelos del mes.');
      });
    return () => { alive = false; };
  }, [year, month, refreshKey, retryCount]);

  return {
    flights,
    cruises,
    loading: !error && loadedMonth !== monthKey,
    error,
    cruisesError,
    retry: () => setRetryCount(n => n + 1),
  };
}
