import { useState } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Input, FormField } from '../ui/Form';
import * as api from '../../api';
import type { Empresa } from '../../api';

/**
 * Entrar como la agencia (suplantación auditada). El servidor exige un motivo de
 * entre 10 y 300 caracteres (`suplantacionSchema`), cambia la cookie de sesión y
 * guarda la del superadministrador para volver al salir (spec 035); aquí solo se recarga.
 */
export function ImpersonateModal({ company, onClose }: { company: Empresa | null; onClose: () => void }) {
  const [reason, setReason] = useState('Soporte técnico');
  const [entering, setEntering] = useState(false);
  const [error, setError] = useState('');
  const valid = reason.trim().length >= 10 && reason.trim().length <= 300;

  const enter = async () => {
    if (!company) return;
    setEntering(true); setError('');
    try {
      await api.startImpersonation(company.id, reason.trim());
      window.location.href = '/';
    } catch (e: any) {
      setError(e.response?.data?.error?.message || e.message || 'No se pudo entrar como la agencia');
      setEntering(false);
    }
  };

  return (
    <Modal
      isOpen={!!company}
      onClose={onClose}
      title={`Entrar como ${company?.nombre ?? 'la agencia'}`}
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={entering}>Cancelar</Button>
          <Button onClick={enter} disabled={entering || !valid}>{entering ? 'Entrando…' : 'Entrar'}</Button>
        </div>
      }
    >
      <FormField label="Motivo (queda en la auditoría)" error={reason.trim() && !valid ? 'Entre 10 y 300 caracteres' : undefined} className="mb-0">
        <Input value={reason} onChange={e => setReason(e.target.value)} maxLength={300} autoFocus />
      </FormField>
      {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
    </Modal>
  );
}
