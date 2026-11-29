import React from "react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { AvatarField } from "../ui/AvatarField";
import { User } from "../../types";
import { useUserForm, UserFields, type DocumentType } from "./UserForm";

interface UserModalProps {
  isOpen: boolean;
  onClose: () => void;
  documentTypes: DocumentType[];
  existingUsers: User[];
  onSave: (user: Partial<User>) => Promise<void>;
}

/**
 * Registrar un usuario interno. Editarlo ya no pasa por aquí: se edita en su panel (`UserDetailPanel`, 2026-11-27).
 * El estado, la validación y los campos son los de `UserForm.tsx`, los mismos del panel.
 *
 * Con el diseño del alta de un cliente (2026-11-29): el avatar en una fila compacta arriba (`AvatarField`) en vez de
 * una columna entera, los campos del sistema a todo el ancho y Cancelar y Registrar en el pie de la modal.
 */
export const UserModal: React.FC<UserModalProps> = ({ isOpen, onClose, documentTypes, existingUsers, onSave }) => {
  const form = useUserForm({ user: null, documentTypes, existingUsers, onSave, resetKey: isOpen });

  const save = async () => {
    if (await form.submit()) onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Nuevo usuario"
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={form.isSaving}>Cancelar</Button>
          <Button onClick={save} disabled={form.isSaving}>{form.isSaving ? "Guardando..." : "Registrar usuario"}</Button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-5">
        <AvatarField
          value={form.formData.avatar}
          onChange={(avatar) => form.setFormData((prev) => ({ ...prev, avatar }))}
          initial={form.formData.firstName}
          hint="Se muestra junto a su nombre en la plataforma."
          disabled={form.isSaving}
        />
        <div className="border-t border-gray-border pt-4">
          {/* `UserFields` trae su propio `<fieldset disabled>` mientras guarda, con el calendario incluido. */}
          <UserFields form={form} user={null} documentTypes={documentTypes} />
        </div>
        {/* Enter en un campo registra, igual que el botón del pie. */}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
};
