import type { CommissionAgent } from '../../types';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { useData } from '../../context/DataContext';
import { useCommissionsContext } from '../../context/CommissionsContext';
import { AgentFields, useAgentForm } from './AgentForm';

interface Props {
  isOpen: boolean;
  /** Los cargados, para avisar de un documento repetido antes de enviar (el servidor lo valida igual). */
  knownAgents: CommissionAgent[];
  onClose: () => void;
  onSaved: (message: string) => void;
}

/**
 * Registrar un comisionista nuevo. Editar uno es un modo de su panel (`AgentDetailPanel`, 2026-11-29); los dos usan
 * los mismos campos y reglas (`AgentForm.tsx`). Cada vez que se abre, el formulario empieza en blanco.
 */
export function AgentFormModal({ isOpen, knownAgents, onClose, onSaved }: Props) {
  const { data } = useData();
  const { handleCreateAgent } = useCommissionsContext();
  const documentTypes = data.config.documentTypes || [];
  const form = useAgentForm({
    agent: null, documentTypes, knownAgents, resetKey: isOpen,
    onSave: async (payload) => { await handleCreateAgent(payload); },
  });

  const save = async () => {
    if (!(await form.submit())) return;
    onSaved('Comisionista registrado correctamente');
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Nuevo comisionista"
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={form.isSaving}>Cancelar</Button>
          <Button onClick={save} disabled={form.isSaving}>{form.isSaving ? 'Guardando...' : 'Registrar comisionista'}</Button>
        </>
      }
    >
      <form onSubmit={e => { e.preventDefault(); save(); }}>
        {/* Mientras guarda, los campos se bloquean: lo escrito ahí no iría en el guardado. */}
        <fieldset disabled={form.isSaving} className="min-w-0">
          <AgentFields form={form} documentTypes={documentTypes} />
        </fieldset>
        {/* Enter en un campo guarda, igual que el botón del pie. */}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}
