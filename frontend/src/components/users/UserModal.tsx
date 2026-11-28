import React from "react";
import { Shield } from "lucide-react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import AvatarPicker, { AVATARS } from "../ui/AvatarPicker";
import { User } from "../../types";
import { useUserForm, UserFields, type DocumentType } from "./UserForm";

interface UserModalProps {
  isOpen: boolean;
  onClose: () => void;
  documentTypes: DocumentType[];
  existingUsers: User[];
  onSave: (user: Partial<User>) => Promise<void>;
}

/** Las clases de siempre de los campos de esta modal (altos y redondeados). */
const MODAL_INPUT = "h-12 rounded-xl bg-white dark:bg-slate-900 focus:bg-gray-50 dark:focus:bg-slate-800 transition-colors";

/**
 * Registrar un usuario interno. Editarlo ya no pasa por aquí: se edita en su panel (`UserDetailPanel`, 2026-11-27).
 * El estado, la validación y los campos son los de `UserForm.tsx`, los mismos del panel.
 */
export const UserModal: React.FC<UserModalProps> = ({ isOpen, onClose, documentTypes, existingUsers, onSave }) => {
  const form = useUserForm({ user: null, documentTypes, existingUsers, onSave, resetKey: isOpen });

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Registrar nuevo usuario" size="xl">
      <div className="flex flex-col md:flex-row min-h-[500px]">
        {/* Panel Izquierdo - Avatar */}
        <div className="w-full md:w-1/3 bg-gray-50/50 dark:bg-slate-800/30 p-6 md:p-8 border-b md:border-b-0 md:border-r border-gray-100 dark:border-slate-700/50 flex flex-col items-center justify-start relative overflow-hidden">
          <div className="relative z-10 w-full flex flex-col items-center">
            <AvatarPicker 
              value={form.formData.avatar || AVATARS[0]}
              onChange={(avatar) => form.setFormData(prev => ({ ...prev, avatar }))}
            />
            <div className="mt-6 text-center text-sm text-gray-500 bg-[#ffffff] dark:bg-slate-800 p-4 rounded-xl border border-gray-100 dark:border-slate-700/50">
              <p>Selecciona un avatar moderno y premium para representar a este usuario en la plataforma.</p>
            </div>
          </div>
        </div>

        {/* Panel Derecho - Formulario */}
        <div className="w-full md:w-2/3 p-6 md:p-8 flex flex-col">
          <div className="flex-1 space-y-6">
            <div className="p-4 bg-primary/5 rounded-2xl border border-primary/10 flex items-center gap-4 mb-6">
              <div className="w-12 h-12 bg-primary rounded-xl flex items-center justify-center text-white shadow-inner">
                <Shield size={24} />
              </div>
              <div>
                <h4 className="font-bold text-primary">Información de la Cuenta</h4>
                <p className="text-xs text-gray-500 dark:text-slate-400">Credenciales y configuración de acceso.</p>
              </div>
            </div>

            <UserFields form={form} user={null} documentTypes={documentTypes} inputClassName={MODAL_INPUT} />
          </div>

          <div className="flex gap-4 justify-end pt-8 mt-4 border-t border-gray-100 dark:border-slate-800">
            <Button variant="outline" onClick={onClose} disabled={form.isSaving} className="h-12 px-8 rounded-xl font-bold border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-800">
              Cancelar
            </Button>
            <Button onClick={async () => { if (await form.submit()) onClose(); }} disabled={form.isSaving} className="px-10 h-12 rounded-xl font-bold">
              {form.isSaving ? "Guardando..." : "Registrar usuario"}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
