import { useState } from 'react';
import { Modal } from '../../ui/Modal';
import { Button } from '../../ui/Button';
import { FormField, Textarea } from '../../ui/Form';

interface ReversalDialogProps {
  open: boolean;
  title: string;
  /** Qué se está revirtiendo o anulando y por qué conviene confirmar antes (spec 071: «advertencia antes de confirmar»). */
  description: string;
  confirmLabel?: string;
  onConfirm: (motivo: string) => Promise<void>;
  onClose: () => void;
}

/**
 * Diálogo genérico de motivo + confirmación (spec 071): revertir un préstamo, revertir una
 * devolución o anular un ingreso son, en la pantalla, la misma forma — solo cambia el texto y a
 * qué función de la API llama quien lo abre. Nada se borra; todo esto queda en el historial.
 */
export function ReversalDialog({ open, title, description, confirmLabel = 'Confirmar', onConfirm, onClose }: ReversalDialogProps) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const cerrar = () => {
    setMotivo(''); setError(null);
    onClose();
  };

  const confirmar = async () => {
    const limpio = motivo.trim();
    if (limpio.length < 3) { setError('Indica el motivo (al menos 3 caracteres)'); return; }
    setEnviando(true);
    setError(null);
    try {
      await onConfirm(limpio);
      cerrar();
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || 'No se pudo completar la operación.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal
      isOpen={open}
      onClose={cerrar}
      title={title}
      size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={cerrar} disabled={enviando}>Cancelar</Button>
          <Button variant="danger" size="sm" onClick={confirmar} disabled={enviando}>
            {enviando ? 'Procesando…' : confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 p-1">
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          {description}
        </p>
        <FormField label="Motivo" required>
          <Textarea value={motivo} onChange={e => setMotivo(e.target.value)} rows={3} disabled={enviando} />
        </FormField>
        {error && (
          <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
