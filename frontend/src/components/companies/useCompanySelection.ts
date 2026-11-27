import { useState } from 'react';
import type { Empresa } from '../../api';

/**
 * Qué agencia muestra su panel (2026-11-27). Pulsar la que ya está abierta solo refresca sus datos de la fila, sin
 * tocar el modo de edición; pulsar otra con cambios sin guardar no cambia en el acto: el panel pregunta
 * (`switchRequested`) y el cambio se hace solo si se descartan (`onSwitchResolved(true)`). Igual que `useUserPanel`.
 */
export function useCompanySelection() {
  const [selected, setSelected] = useState<Empresa | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<Empresa | null>(null);

  const show = (company: Empresa) => {
    setSelected(company);
    setDirty(false);
    setPending(null);
  };

  const select = (company: Empresa) => {
    if (selected && company.id === selected.id) { setSelected(company); return; }
    if (dirty) { setPending(company); return; }
    show(company);
  };

  const close = () => {
    setSelected(null);
    setDirty(false);
    setPending(null);
  };

  const onSwitchResolved = (proceed: boolean) => {
    if (proceed && pending) show(pending);
    else setPending(null);
  };

  return {
    selected,
    select,
    close,
    /** Lo que `CompanyPanel` necesita para preguntar antes de abrir otra agencia. */
    panelProps: { onDirtyChange: setDirty, switchRequested: pending != null, onSwitchResolved },
  };
}
