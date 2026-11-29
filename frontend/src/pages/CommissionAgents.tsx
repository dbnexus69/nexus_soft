import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Coins, Wallet, History, TrendingUp, AlertCircle, Loader2 } from "lucide-react";
import type { CommissionAgent } from "../types";
import { ListToolbar } from "../components/ui/ListToolbar";
import { CreateButton } from "../components/ui/CreateButton";
import { Card } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";
import { Button } from "../components/ui/Button";
import { Modal } from "../components/ui/Modal";
import { useCommissionsContext } from "../context/CommissionsContext";
import { usePermissions } from "../context/PermissionsContext";
import { getLinkIcon } from "../components/layout/navigation";
import AgentDetailPanel from "../components/commissions/AgentDetailPanel";
import { useDetailPanel } from "../components/layout/useDetailPanel";
import { AgentsTab } from "../components/commissions/AgentsTab";
import { PayablesTab } from "../components/commissions/PayablesTab";
import { SettlementsHistoryTab } from "../components/commissions/SettlementsHistoryTab";
import { AgentFormModal } from "../components/commissions/AgentFormModal";
import { SettleModal } from "../components/commissions/SettleModal";
import { apiMessage } from "../components/commissions/commissionRules";

const TABS = [
  { id: "agents", label: "Comisionistas", icon: Coins },
  { id: "settlements", label: "Por pagar", icon: Wallet },
  { id: "history", label: "Pagos realizados", icon: History },
] as const;
type TabId = (typeof TABS)[number]["id"];

/**
 * La pantalla de comisionistas: coordina las tres pestañas y los diálogos. Cada
 * parte vive en `components/commissions/`; aquí solo quedan la pestaña activa,
 * la búsqueda, qué diálogo está abierto y los avisos.
 */
export default function CommissionAgents() {
  const {
    agents, agentsMeta, loadingAgents, agentsError, reloadAgents, settlements, settlementsMeta, loadingSettlements,
    fetchCommissionAgents, fetchSettlements, handleDeleteAgent, handleUpdateAgent,
  } = useCommissionsContext();
  const { canCreate, canEdit, canDelete } = usePermissions();

  const [activeTab, setActiveTab] = useState<TabId>("agents");
  const [search, setSearch] = useState("");
  // La modal solo registra comisionistas nuevos: editar es un modo del panel.
  const [creating, setCreating] = useState(false);
  const [settling, setSettling] = useState<CommissionAgent | null>(null);
  // Liquidar es `commissions.create` en el servidor: sin él, ni la tarjeta, ni «Por pagar» ni el panel ofrecen «Liquidar».
  const settle = canCreate("commissions") ? setSettling : undefined;
  const [deleting, setDeleting] = useState<CommissionAgent | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; message: string } | null>(null);
  // Sube cuando el acumulado cambió en el servidor al liquidar: «Por pagar» se relee.
  const [payablesKey, setPayablesKey] = useState(0);
  // Sube al liquidar o si el acumulado cambió al hacerlo: el panel del comisionista relee sus ventas y sus pagos.
  const [detailsKey, setDetailsKey] = useState(0);
  // Qué comisionista muestra el panel y si está editando: «Ver detalle» lo abre, «Editar» lo abre ya editando, y abrir
  // a otro con cambios sin guardar pregunta antes (`useDetailPanel`, el mismo de Usuarios y Deudores).
  const agentPanel = useDetailPanel(canEdit("commissions"));
  // La copia del clic, por si el comisionista sale de la página cargada (otra búsqueda u otra página) con el panel abierto.
  const openedAgents = useRef(new Map<number, CommissionAgent>());
  const openAgent = (agent: CommissionAgent, edit = false) => {
    openedAgents.current.set(agent.id, agent);
    agentPanel.open(agent, edit);
  };
  // El panel toma al comisionista de la lista, no la copia del clic, para reflejar lo editado o liquidado.
  const detailsAgent = agentPanel.selectedId != null
    ? agents.find(agent => agent.id === agentPanel.selectedId) ?? openedAgents.current.get(agentPanel.selectedId) ?? null
    : null;

  // La búsqueda va al servidor (por nombre o documento), con una pausa al escribir.
  useEffect(() => {
    const t = setTimeout(() => fetchCommissionAgents({ page: 1, perPage: agentsMeta.perPage, search: search.trim() || undefined }), search ? 300 : 0);
    return () => clearTimeout(t);
  }, [search, fetchCommissionAgents]);
  useEffect(() => { fetchSettlements(); }, [fetchSettlements]);

  const notify = (ok: boolean, message: string) => {
    setToast({ ok, message });
    setTimeout(() => setToast(null), ok ? 3000 : 4000);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setIsDeleting(true);
    try {
      await handleDeleteAgent(deleting.id);
      // Su panel no sigue abierto enseñando a alguien que ya no existe.
      if (agentPanel.selectedId === deleting.id) agentPanel.close();
      notify(true, "Comisionista eliminado correctamente");
      setDeleting(null);
    } catch (err: any) {
      notify(false, apiMessage(err, "No se pudo eliminar el comisionista. Revisa la conexión e inténtalo de nuevo."));
    } finally {
      setIsDeleting(false);
    }
  };

  const changePage = (page: number) => fetchCommissionAgents({ page, perPage: agentsMeta.perPage, search: search.trim() || undefined });

  return (
    <div className="relative space-y-6 pb-10">
      {toast && createPortal(
        <div role={toast.ok ? "status" : "alert"} className={`fixed right-6 top-20 z-[9999] flex items-center gap-3 rounded-2xl border px-6 py-4 shadow-2xl animate-slide-in-right ${toast.ok ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-rose-200 bg-rose-50 text-rose-700"}`}>
          <div className={`rounded-full p-1 text-white ${toast.ok ? "bg-emerald-500" : "bg-rose-500"}`}>
            {toast.ok ? <TrendingUp size={18} aria-hidden="true" /> : <AlertCircle size={18} aria-hidden="true" />}
          </div>
          <div>
            <p className="text-sm font-bold">{toast.ok ? "Operación exitosa" : "Error"}</p>
            <p className="text-xs opacity-90">{toast.message}</p>
          </div>
        </div>,
        document.body
      )}

      <PageHeader
        id="commission-agents-header"
        title="Gestión de comisionistas"
        description="Administra tus comisionistas y consulta sus comisiones y pagos."
        icon={getLinkIcon("/commissions")}
        activeTab={activeTab}
        tabs={TABS.map(tab => ({ ...tab, onSelect: () => setActiveTab(tab.id) }))}
      />

      <section id="commission-agents-header-panel" role="tabpanel" aria-labelledby={`commission-agents-header-tab-${activeTab}`} tabIndex={0} className="rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-highlight">
        <Card className="animate-fade-in">
          <ListToolbar
            title={TABS.find(tab => tab.id === activeTab)?.label || "Comisionistas"}
            search={activeTab === "agents" ? { value: search, onChange: setSearch, placeholder: "Buscar por nombre o documento" } : undefined}
            actions={canCreate("commissions") && <CreateButton label="Nuevo comisionista" onClick={() => setCreating(true)} />}
          />
          <div className="p-4 sm:p-6">
            {activeTab === "agents" && (
              <AgentsTab
                agents={agents}
                meta={agentsMeta}
                loading={loadingAgents}
                error={agentsError}
                onRetry={reloadAgents}
                searching={search.trim() !== ""}
                canCreate={canCreate("commissions")}
                canEdit={canEdit("commissions")}
                canDelete={canDelete("commissions")}
                onPageChange={changePage}
                onDetails={agent => openAgent(agent)}
                onEdit={agent => openAgent(agent, true)}
                onDelete={setDeleting}
                onSettle={settle}
              />
            )}
            {activeTab === "settlements" && (
              <PayablesTab onSettle={settle} refreshKey={payablesKey} />
            )}
            {activeTab === "history" && (
              <SettlementsHistoryTab
                settlements={settlements}
                meta={settlementsMeta}
                loading={loadingSettlements}
                onPageChange={page => fetchSettlements({ page, perPage: settlementsMeta.perPage })}
              />
            )}
          </div>
        </Card>
      </section>

      <AgentFormModal
        isOpen={creating}
        knownAgents={agents}
        onClose={() => setCreating(false)}
        onSaved={message => notify(true, message)}
      />

      <SettleModal
        agent={settling}
        onClose={() => setSettling(null)}
        onSettled={message => { notify(true, message); setSettling(null); setDetailsKey(k => k + 1); setActiveTab("history"); }}
        // El acumulado cambió mientras se liquidaba (entró o se anuló una venta): «Por pagar» y las ventas del panel se releen.
        onStale={() => { setPayablesKey(k => k + 1); setDetailsKey(k => k + 1); }}
      />

      <Modal
        isOpen={!!deleting}
        onClose={() => setDeleting(null)}
        title="Eliminar comisionista"
        size="md"
        footer={
          <>
            <Button variant="outline" className="border-none" onClick={() => setDeleting(null)} disabled={isDeleting}>Cancelar</Button>
            <Button className="flex items-center gap-2 bg-red-600 font-bold text-white hover:bg-red-700" onClick={confirmDelete} disabled={isDeleting}>
              {isDeleting && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {isDeleting ? "Eliminando..." : "Eliminar comisionista"}
            </Button>
          </>
        }
      >
        <p className="text-sm text-gray-600 dark:text-slate-300">
          ¿Seguro que quieres eliminar a <strong>{deleting?.name}</strong>? Su perfil sale del sistema de comisiones.
        </p>
      </Modal>

      {/* `key`: cada comisionista monta su propio panel, así sus ventas, pagos y edición nunca pasan al siguiente. */}
      <AgentDetailPanel
        key={detailsAgent?.id ?? "none"}
        isOpen={!!detailsAgent}
        onClose={agentPanel.close}
        agent={detailsAgent}
        knownAgents={agents}
        onSave={detailsAgent && canEdit("commissions")
          ? async (changes) => {
              const reply = await handleUpdateAgent(detailsAgent.id, changes);
              // Si tras releer ya no está en la página (se buscó por su nombre y se le cambió), el panel sigue con su
              // copia: la respuesta mínima combinada con la fila, no lo de antes de guardar.
              openedAgents.current.set(detailsAgent.id, { ...detailsAgent, ...reply });
              notify(true, "Comisionista actualizado correctamente");
            }
          : undefined}
        onBackgroundSaveError={message => notify(false, message)}
        onSettle={settle}
        refreshKey={detailsKey}
        {...agentPanel.panelProps}
      />
    </div>
  );
}
