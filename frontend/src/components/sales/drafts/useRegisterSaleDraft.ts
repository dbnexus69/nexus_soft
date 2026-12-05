import { useState } from "react";
import { useAuth } from "../../../context/AuthContext";
import { useData } from "../../../context/DataContext";
import { usePermissions } from "../../../context/PermissionsContext";
import { useSalesContext } from "../../../context/SalesContext";
import { removeLocalDraft } from "../../../utils/saleDraftStorage";
import { buildSalePayload } from "../wizard/buildSalePayload";
import { firstIncompleteStep } from "../wizard/saleReadiness";
import type { OpenedSaleDraft } from "../../../hooks/useSaleDrafts";

/** Lo que pasó al registrar: la venta creada, o el borrador abierto y el paso donde le falta algo. */
export type RegisterDraftResult =
  | { kind: "registered"; numero: number }
  | { kind: "incomplete"; draft: OpenedSaleDraft; step: 1 | 2 | 3 };

/**
 * «Registrar venta» de la pestaña Borradores (spec 068): crea la venta de un borrador listo sin abrir el asistente.
 *
 * El borrador se marcó listo al guardarlo, pero desde entonces pueden haber cambiado los catálogos o el día: antes de
 * enviarlo se vuelve a pasar la validación del asistente, y si algo falta se devuelve el paso para abrirlo ahí. La
 * venta sale de `buildSalePayload`, igual que desde el asistente, con el `draftId` que la borra en su transacción.
 * No hay vouchers: un borrador no los guarda; se adjuntan después desde el detalle de la venta.
 *
 * `open` abre el borrador (la copia local si sigue al día) y `localKey` da su clave local, que se borra al registrar.
 * Relanza el error original de la API.
 */
export function useRegisterSaleDraft(
  open: (id: number) => Promise<OpenedSaleDraft | null>,
  localKey: (draftId: number) => string,
) {
  const { user } = useAuth();
  const { data, invalidateDashboard } = useData();
  const { scopeOf } = usePermissions();
  const { handleCreateSale } = useSalesContext();
  const [registeringId, setRegisteringId] = useState<number | null>(null);

  const register = async (draftId: number): Promise<RegisterDraftResult | null> => {
    if (!user) return null;
    setRegisteringId(draftId);
    try {
      const draft = await open(draftId);
      if (!draft) return null;
      const step = firstIncompleteStep(draft.form, data, scopeOf("sales", "backdate") === "all");
      if (step !== null) return { kind: "incomplete", draft, step };
      const sale = await handleCreateSale(buildSalePayload(draft.form, {
        user: { id: user.id, name: user.name },
        showResponsables: scopeOf("responsables", "view") !== "none",
        draftId: draft.id,
      }));
      removeLocalDraft(localKey(draft.id));
      invalidateDashboard();
      return { kind: "registered", numero: sale.numero ?? sale.id };
    } finally {
      setRegisteringId(null);
    }
  };

  return { register, registeringId };
}
