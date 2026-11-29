import { useState, useCallback, useRef } from 'react';
import * as api from '../api/commissions';
import type { CommissionAgent, CommissionAgentsSummary, CommissionSettlement } from '../types';
import type { Paginacion } from '../api/tipos';

export function useCommissions() {
  const [agents, setAgents] = useState<CommissionAgent[]>([]);
  const [agentsMeta, setAgentsMeta] = useState<Paginacion & { summary?: CommissionAgentsSummary }>({ page: 1, perPage: 10, total: 0, totalPages: 0, hasNext: false, hasPrev: false });
  // Los parámetros de la última carga (página y búsqueda): tras crear, editar o borrar se
  // recarga con ellos, no con los de cuando empezó la acción ni sin la búsqueda.
  type AgentParams = { page?: number, perPage?: number, search?: string, status?: string };
  const lastAgentParams = useRef<AgentParams>({ page: 1, perPage: 10 });
  const [settlements, setSettlements] = useState<CommissionSettlement[]>([]);
  const [settlementsMeta, setSettlementsMeta] = useState<Paginacion>({ page: 1, perPage: 10, total: 0, totalPages: 0, hasNext: false, hasPrev: false });
  // En true hasta la primera carga: sin eso la pantalla enseñaba «no hay comisionistas» un instante.
  const [loadingAgents, setLoadingAgents] = useState(true);
  const [loadingSettlements, setLoadingSettlements] = useState(false);

  const [agentsError, setAgentsError] = useState<string | null>(null);
  // Cada carga lleva un número; solo la última pinta. Sin eso, una respuesta lenta
  // (buscar y cambiar de página) pisaba a la más reciente y apagaba la carga antes de tiempo.
  const agentsRequest = useRef(0);

  const fetchCommissionAgents = useCallback(async (params: AgentParams = {}) => {
    lastAgentParams.current = params;
    const request = ++agentsRequest.current;
    setLoadingAgents(true);
    setAgentsError(null);
    try {
      const data = await api.listCommissionAgents(params);
      if (request !== agentsRequest.current) return;
      const totalPages = data.meta?.totalPages || 0;
      // Tras borrar el último de la última página, esa página ya no existe: se va a la
      // última en vez de enseñar «no hay comisionistas» con otros en la lista.
      if (totalPages > 0 && (params.page || 1) > totalPages) {
        // Se devuelve: quien espera esta carga (borrar) espera también a la de la última página.
        return fetchCommissionAgents({ ...params, page: totalPages });
      }
      setAgents(data.data || []);
      if (data.meta) setAgentsMeta(data.meta);
    } catch (err: any) {
      if (request !== agentsRequest.current) return;
      console.error('[COMMISSION_AGENTS_LOAD_FAILED]', err?.message);
      // Un fallo no es una lista vacía: la pantalla lo dice y deja reintentar.
      setAgents([]);
      setAgentsError(err?.response?.data?.error?.message || 'No se pudieron cargar los comisionistas.');
    } finally {
      if (request === agentsRequest.current) setLoadingAgents(false);
    }
  }, []);

  const fetchSettlements = useCallback(async (params: { page?: number, perPage?: number, agentId?: number, dateFrom?: string, dateTo?: string } = {}) => {
    setLoadingSettlements(true);
    try {
      const data = await api.listSettlements(params);
      setSettlements(data.data || []);
      if (data.meta) setSettlementsMeta(data.meta);
    } catch (err) {
      console.error("Error fetching settlements:", err);
    } finally {
      setLoadingSettlements(false);
    }
  }, []);

  // Los errores se dejan pasar tal cual. Antes cada manejador los envolvía en
  // `new Error(err.message)`, que descarta la respuesta de la API: la pantalla
  // solo podía enseñar "Request failed with status code 409".
  const handleCreateAgent = async (agent: Record<string, unknown>) => {
    const created = await api.createCommissionAgent(agent);
    await fetchCommissionAgents({ ...lastAgentParams.current, page: 1 });
    return created;
  };

  /** Devuelve la respuesta mínima del servidor (el id y lo enviado, ya guardado) para combinarla con la fila. */
  const handleUpdateAgent = async (id: number, agentUpdate: Record<string, unknown>) => {
    const reply = await api.updateCommissionAgent(id, agentUpdate);
    await fetchCommissionAgents(lastAgentParams.current);
    return reply;
  };

  const handleDeleteAgent = async (id: number) => {
    await api.deleteCommissionAgent(id);
    await fetchCommissionAgents(lastAgentParams.current);
  };

  const handleCreateSettlement = async (settlementData: Record<string, unknown>) => {
    const created = await api.createSettlement(settlementData);
    // Liquidar baja el acumulado del comisionista: se releen los dos.
    await Promise.all([fetchSettlements({ page: 1, perPage: settlementsMeta.perPage }), fetchCommissionAgents(lastAgentParams.current)]);
    return created;
  };

  /** Recarga la lista con los últimos parámetros (tras un 409 al liquidar, p. ej.). */
  const reloadAgents = useCallback(() => fetchCommissionAgents(lastAgentParams.current), [fetchCommissionAgents]);

  return {
    agents,
    reloadAgents,
    agentsMeta,
    settlements,
    settlementsMeta,
    loadingAgents,
    agentsError,
    loadingSettlements,
    fetchCommissionAgents,
    fetchSettlements,
    handleCreateAgent,
    handleUpdateAgent,
    handleDeleteAgent,
    handleCreateSettlement
  };
}
