import { useState, useCallback, useRef } from 'react';
import * as api from '../api/quotes';
import type { Quote } from '../types';
import type { Paginacion } from '../api/tipos';

type QuoteListParams = { page?: number; perPage?: number; search?: string; status?: string; expiresFrom?: string; expiresTo?: string };

export function useQuotes() {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [quotesMeta, setQuotesMeta] = useState<Paginacion>({ page: 1, perPage: 10, total: 0, totalPages: 0, hasNext: false, hasPrev: false });
  const [loadingQuotes, setLoadingQuotes] = useState(false);
  // La última petición manda: sus filtros se reutilizan al recargar tras una acción, y una respuesta de una
  // petición anterior (escribir rápido en el buscador o cambiar las fechas) se descarta al llegar tarde.
  const lastParams = useRef<QuoteListParams>({});
  const lastRequest = useRef(0);

  const fetchQuotes = useCallback(async (params: QuoteListParams = {}) => {
    const request = ++lastRequest.current;
    lastParams.current = params;
    setLoadingQuotes(true);
    try {
      const data = await api.listQuotes(params);
      if (request !== lastRequest.current) return;
      setQuotes(data.data || []);
      if (data.meta) setQuotesMeta(data.meta);
    } catch (err) {
      if (request === lastRequest.current) console.error('Error fetching quotes:', err);
    } finally {
      if (request === lastRequest.current) setLoadingQuotes(false);
    }
  }, []);

  /**
   * Recarga con los parámetros de la última petición, leídos al terminar la acción y no al empezarla: si
   * mientras tanto cambiaron los filtros o la página, manda lo vigente. `firstPage` vuelve a la 1 (crear, duplicar).
   */
  const reload = ({ firstPage = false } = {}) => fetchQuotes({ ...lastParams.current, ...(firstPage ? { page: 1 } : {}) });

  /**
   * La cotización completa para verla o editarla. La fila del listado trae las fotos como rutas crudas del
   * bucket (`listQuotes` no las firma, spec 021 T3) y en un `<img>` no cargan; `GET /quotes/:id` las devuelve
   * firmadas. La última apertura manda: una respuesta (o un error) que llega después de abrir otra da `null`.
   */
  const lastOpen = useRef(0);
  const openQuote = useCallback(async (id: number) => {
    const request = ++lastOpen.current;
    try {
      const quote = await api.getQuote(id);
      return request === lastOpen.current ? quote : null;
    } catch (err) {
      if (request !== lastOpen.current) return null;
      throw err;
    }
  }, []);

  // Los errores se dejan pasar tal cual (ver el mismo criterio en useCommissions.ts): envolverlos
  // en `new Error(msg)` descartaría `error.details`, que es lo que pinta el formulario.
  const handleCreateQuote = async (quote: Record<string, unknown>) => {
    const created = await api.createQuote(quote);
    await reload({ firstPage: true });
    return created;
  };

  const handleUpdateQuote = async (id: number, quote: Record<string, unknown>) => {
    const updated = await api.updateQuote(id, quote);
    await reload();
    return updated;
  };

  const handleDeleteQuote = async (id: number) => {
    await api.deleteQuote(id);
    await reload();
  };

  const handleDuplicateQuote = async (id: number) => {
    const created = await api.duplicateQuote(id);
    await reload({ firstPage: true });
    return created;
  };

  const handleSendQuote = async (id: number, viaEmail: boolean) => {
    const updated = await api.sendQuote(id, viaEmail);
    await reload();
    return updated;
  };

  const handleRespondQuote = async (id: number, accepted: boolean) => {
    const updated = await api.respondQuote(id, accepted);
    await reload();
    return updated;
  };

  return {
    quotes,
    quotesMeta,
    loadingQuotes,
    fetchQuotes,
    openQuote,
    handleCreateQuote,
    handleUpdateQuote,
    handleDeleteQuote,
    handleDuplicateQuote,
    handleSendQuote,
    handleRespondQuote,
  };
}
