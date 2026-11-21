import { useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  RANGE_STORAGE_KEY, LEGACY_RANGE_STORAGE_KEY, chooseRange, loadSelection, presetFromLabel,
  refreshSelection, serializeSelection, toDay, type DayRange, type PresetKey, type RangeSelection,
} from '../utils/dashboardRange';

/** Lo que el Dashboard entrega a sus pestañas: el rango elegido y sus parámetros para la API. */
export interface DashboardRangeContext {
  dateRange: DayRange | null;
  /** Días `AAAA-MM-DD` de Bogotá, ambos incluidos; sin rango no lleva ninguno. */
  params: { dateFrom?: string; dateTo?: string };
}

/**
 * El rango de fechas del Dashboard, compartido por Resumen y Estadísticas (spec 053). Vive en
 * `DashboardLayout`, que lo pinta en el encabezado; antes era solo de Resumen. Conserva lo que ya hacía
 * (`utils/dashboardRange.ts`): un atajo se recalcula con la fecha de hoy, un rango a mano queda fijo, la
 * intención se guarda solo cuando el usuario elige y lo guardado con el formato anterior se descarta una vez.
 */
export function useDashboardRangeState() {
  const [selection, setSelection] = useState<RangeSelection>(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(RANGE_STORAGE_KEY);
      localStorage.removeItem(LEGACY_RANGE_STORAGE_KEY);
    } catch { /* sin almacenamiento se abre en el mes en curso */ }
    return loadSelection(stored);
  });

  // El atajo pulsado en el selector. El clic se escucha en fase de captura, antes de que el atajo llame a
  // `onChange` (lo hace en el mismo clic); cualquier otro clic lo deja en `null`.
  const clickedPreset = useRef<PresetKey | null>(null);
  const onShortcutClickCapture = (target: EventTarget) => {
    clickedPreset.current = presetFromLabel((target as HTMLElement).closest('li')?.textContent);
  };

  /** Solo aquí se decide y se guarda la intención: cuando el usuario elige en el selector. */
  const chooseFromPicker = (value: { startDate?: unknown; endDate?: unknown } | null) => {
    const next = chooseRange(value, clickedPreset.current);
    clickedPreset.current = null;
    setSelection(next);
    try {
      const stored = serializeSelection(next);
      if (stored) localStorage.setItem(RANGE_STORAGE_KEY, stored);
      else localStorage.removeItem(RANGE_STORAGE_KEY);
    } catch { /* sin almacenamiento solo se pierde recordar el rango */ }
  };

  // Con un atajo, si cambia el día o el mes con la pestaña abierta, su rango pasa al de hoy.
  useEffect(() => {
    const timer = setInterval(() => {
      const current = refreshSelection(selection);
      if (current) setSelection(current);
    }, 300_000);
    return () => clearInterval(timer);
  }, [selection]);

  const dateRange = selection.range;
  const context = useMemo<DashboardRangeContext>(() => {
    const params: DashboardRangeContext['params'] = {};
    // El servidor espera días de Bogotá: se envía el día elegido tal cual, sin pasar por la zona del navegador.
    const from = toDay(dateRange?.startDate);
    if (from) params.dateFrom = from;
    const to = toDay(dateRange?.endDate);
    if (to) params.dateTo = to;
    return { dateRange, params };
  }, [dateRange]);

  return { context, chooseFromPicker, onShortcutClickCapture };
}

/** El rango del Dashboard dentro de una de sus pestañas. */
export function useDashboardRange(): DashboardRangeContext {
  return useOutletContext<DashboardRangeContext>();
}
