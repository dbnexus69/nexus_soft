import React from "react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { Client } from "../../types";
import { ClientFields, useClientForm, type ClientDocumentType } from "./ClientForm";
import { AvatarField } from "../ui/AvatarField";

interface ClientModalProps {
  isOpen: boolean;
  onClose: () => void;
  documentTypes: ClientDocumentType[];
  onSave: (clientData: Partial<Client>) => Promise<void>;
}

/**
 * Registrar un cliente nuevo. Editarlo se hace en su panel (`ClientDetailPanel`, 2026-11-29); los dos usan los
 * mismos campos y reglas (`ClientForm`) y el mismo avatar compacto (`AvatarField`): una fila arriba que despliega
 * la rejilla, en vez de una columna entera para un dato opcional. Así el formulario tiene todo el ancho.
 */
export const ClientModal: React.FC<ClientModalProps> = ({ isOpen, onClose, documentTypes, onSave }) => {
  // `resetKey`: cada vez que se abre empieza vacío.
  const form = useClientForm({ client: null, documentTypes, onSave, resetKey: isOpen });

  const save = async () => {
    if (await form.submit()) onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Nuevo cliente"
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={form.isSaving}>Cancelar</Button>
          <Button onClick={save} disabled={form.isSaving}>{form.isSaving ? "Guardando..." : "Guardar cliente"}</Button>
        </>
      }
    >
      <form
        onSubmit={(e) => { e.preventDefault(); save(); }}
        className="space-y-5"
      >
        {/* Mientras guarda, los campos se bloquean: lo escrito ahí no iría en el guardado. */}
        <fieldset disabled={form.isSaving} className="min-w-0 space-y-5">
          <AvatarField
            value={form.formData.avatar}
            onChange={(avatar) => form.setFormData((prev) => ({ ...prev, avatar }))}
            initial={form.formData.firstName}
            hint="Opcional. Ayuda a reconocer al cliente en las listas."
            disabled={form.isSaving}
          />
          <div className="border-t border-gray-border pt-4">
            <ClientFields form={form} documentTypes={documentTypes} disabled={form.isSaving} />
          </div>
        </fieldset>
        {/* Enter en un campo guarda, como antes. */}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
};
