import type { MouseEventHandler } from 'react';
import { Plus } from 'lucide-react';
import { Button } from './Button';

interface CreateButtonProps {
  label: string;
  onClick: MouseEventHandler<HTMLButtonElement>;
  disabled?: boolean;
}

/** Acción de creación del listado: tamaño común y alineación a la derecha de los filtros. */
export function CreateButton({ label, onClick, disabled }: CreateButtonProps) {
  return (
    <Button type="button" variant="create" size="create" className="ml-auto" title={label} onClick={onClick} disabled={disabled}>
      <Plus size={18} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate">{label}</span>
    </Button>
  );
}
