import { useState } from 'react';

/**
 * Qué fila muestra su panel de detalle y si está editando (2026-11-27). Lo usan Usuarios (`useUserPanel`) y Deudores:
 * el ojo de la tabla abre el panel y el lápiz lo abre ya editando.
 *
 * - Pulsar al usuario que ya está abierto no toca el modo: el ojo no descarta un borrador a medias, y el lápiz solo
 *   entra a editar.
 * - Pulsar a otro con cambios sin guardar no cambia en el acto: el panel pregunta (`switchRequested`) y el cambio se
 *   hace solo si se descartan (`onSwitchResolved(true)`).
 */
export function useDetailPanel(canEditUsers: boolean) {
  const [userId, setUserId] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<{ id: number; edit: boolean } | null>(null);

  const show = (id: number, edit: boolean) => {
    setUserId(id);
    setEditing(edit && canEditUsers);
    setDirty(false);
    setPending(null);
  };

  const open = (user: { id: number }, edit = false) => {
    if (user.id === userId) {
      if (edit && canEditUsers) setEditing(true);
      return;
    }
    if (editing && dirty) {
      setPending({ id: user.id, edit });
      return;
    }
    show(user.id, edit);
  };

  const close = () => {
    setUserId(null);
    setEditing(false);
    setDirty(false);
    setPending(null);
  };

  const onSwitchResolved = (proceed: boolean) => {
    if (proceed && pending) show(pending.id, pending.edit);
    else setPending(null);
  };

  return {
    /** El id de la fila abierta (`userId` es su nombre de cuando solo lo usaba Usuarios). */
    selectedId: userId,
    userId,
    open,
    close,
    /** Lo que el panel (`UserDetailPanel`, `DebtorDetailPanel`) necesita para editar y para preguntar antes de cambiar de fila. */
    panelProps: { editing, onEditingChange: setEditing, onDirtyChange: setDirty, switchRequested: pending != null, onSwitchResolved },
  };
}
