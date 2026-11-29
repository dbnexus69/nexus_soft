import React from "react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import AvatarPicker, { AVATARS } from "../ui/AvatarPicker";
import { Client } from "../../types";
import { ClientFields, useClientForm, type ClientDocumentType } from "./ClientForm";

interface ClientModalProps {
  isOpen: boolean;
  onClose: () => void;
  documentTypes: ClientDocumentType[];
  onSave: (clientData: Partial<Client>) => Promise<void>;
}

/**
 * Registrar un cliente nuevo. Editarlo se hace en su panel (`ClientDetailPanel`, 2026-11-29); los dos usan
 * los mismos campos y reglas (`ClientForm`).
 */
export const ClientModal: React.FC<ClientModalProps> = ({ isOpen, onClose, documentTypes, onSave }) => {
  // `resetKey`: cada vez que se abre empieza vacío.
  const form = useClientForm({ client: null, documentTypes, onSave, resetKey: isOpen });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await form.submit()) onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Nuevo cliente" size="xl">
      <form onSubmit={handleSubmit} className="flex flex-col md:flex-row min-h-[500px]">
        <div className="w-full md:w-1/3 bg-gray-50/50 dark:bg-slate-800/30 p-6 md:p-8 border-b md:border-b-0 md:border-r border-gray-100 dark:border-slate-700/50">
          <AvatarPicker
            value={form.formData.avatar || AVATARS[0]}
            onChange={(avatar) => form.setFormData((prev) => ({ ...prev, avatar }))}
          />
        </div>
        <div className="w-full md:w-2/3 p-6 md:p-8 flex flex-col justify-between bg-white dark:bg-slate-900">
          {/* Mientras guarda, los campos se bloquean: lo escrito ahí no iría en el guardado. */}
          <fieldset disabled={form.isSaving} className="min-w-0">
            <ClientFields form={form} documentTypes={documentTypes} disabled={form.isSaving} />
          </fieldset>
          <div className="flex justify-end gap-3 mt-8 pt-6 border-t border-gray-100 dark:border-slate-700/50">
            <Button type="button" variant="outline" onClick={onClose} disabled={form.isSaving} className="min-w-[120px]">
              Cancelar
            </Button>
            <Button type="submit" disabled={form.isSaving} className="min-w-[160px]">
              {form.isSaving ? "Guardando..." : "Guardar cliente"}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
