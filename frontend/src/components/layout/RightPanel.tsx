import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Panel lateral derecho de la aplicación, el espejo del sidebar izquierdo: va a
 * toda la altura y, en escritorio, empuja el contenido (cabecera incluida) en
 * vez de taparlo. En pantallas estrechas se superpone.
 *
 * `Layout` es quien lo pinta y reserva su ancho; una pantalla solo dice qué
 * mostrar con `<RightPanel open>…</RightPanel>`. El contenido se monta con un
 * portal, así que sigue siendo parte del árbol de React de la pantalla (su
 * estado, sus eventos de teclado).
 */
interface RightPanelSlot {
  container: HTMLElement | null;
  setOpen: (open: boolean) => void;
}

export const RightPanelContext = createContext<RightPanelSlot>({ container: null, setOpen: () => {} });

export function RightPanel({ open, label, children }: { open: boolean; label: string; children: ReactNode }) {
  const { container, setOpen } = useContext(RightPanelContext);

  useEffect(() => {
    setOpen(open);
    return () => setOpen(false);
  }, [open, setOpen]);

  if (!open || !container) return null;
  return createPortal(<section aria-label={label} className="h-full">{children}</section>, container);
}
