import { useState } from 'react';
import type { User } from '../../types';

/**
 * Qué usuario muestra su panel y si está editando (2026-11-27). Lo usa `Users.tsx`: el ojo de la tabla abre el
 * panel y el lápiz lo abre ya editando.
 *
 * - Pulsar al usuario que ya está abierto no toca el modo: el ojo no descarta un borrador a medias, y el lápiz solo
 *   entra a editar.
 * - Pulsar a otro con cambios sin guardar no cambia en el acto: el panel pregunta (`switchRequested`) y el cambio se
 *   hace solo si se descartan (`onSwitchResolved(true)`).
 */
export function useUserPanel(canEditUsers: boolean) {
  const [userId, setUserId] = useState<User['id'] | null>(null);
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<{ id: User['id']; edit: boolean } | null>(null);

  const show = (id: User['id'], edit: boolean) => {
    setUserId(id);
    setEditing(edit && canEditUsers);
    setDirty(false);
    setPending(null);
  };

  const open = (user: User, edit = false) => {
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
    userId,
    open,
    close,
    /** Lo que `UserDetailPanel` necesita para editar y para preguntar antes de cambiar de usuario. */
    panelProps: { editing, onEditingChange: setEditing, onDirtyChange: setDirty, switchRequested: pending != null, onSwitchResolved },
  };
}
