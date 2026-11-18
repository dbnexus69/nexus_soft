import React, { useState, useEffect } from "react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { Input, Select, FormField } from "../ui/Form";
import { DatePicker } from "../sales/forms/TicketForm";
import AvatarPicker, { AVATARS } from "../ui/AvatarPicker";
import { Client } from "../../types";
import { DestinosField } from "./DestinosField";
import { capitalizeName, todayStr } from "../../utils/formatters";
import {
  documentoSoloNumeros, limpiarDocumento, limpiarNombre, limpiarTelefono,
  mensajeDocumento, mensajeEmail, mensajeNacimiento, mensajeNombre, mensajeTelefono,
  normalizarDocumento, normalizarNombre,
} from "../../utils/datosPersona";

const CAMPOS_DEL_FORMULARIO = ["firstName", "lastName", "docType", "docNumber", "email", "phone", "birthDate"];

interface ClientModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingClient: Client | null;
  documentTypes: Array<{ id: number; name: string; abbreviation: string }>;
  onSave: (clientData: Partial<Client>) => Promise<void>;
}

export const ClientModal: React.FC<ClientModalProps> = ({
  isOpen,
  onClose,
  editingClient,
  documentTypes,
  onSave,
}) => {
  const [formData, setFormData] = useState<Partial<Client>>({
    firstName: "",
    lastName: "",
    docType: "",
    docNumber: "",
    email: "",
    phone: "",
    address: "",
    birthDate: "",
    avatar: AVATARS[0],
    destinations: [],
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (editingClient) {
      setFormData({
        firstName: editingClient.firstName || editingClient.name.split(" ")[0],
        lastName: editingClient.lastName || editingClient.name.split(" ").slice(1).join(" "),
        docType: editingClient.docType,
        docNumber: editingClient.docNumber,
        email: editingClient.email,
        phone: editingClient.phone,
        address: editingClient.address,
        birthDate: editingClient.birthDate,
        avatar: editingClient.avatar || AVATARS[0],
        destinations: editingClient.destinations || [],
      });
    } else {
      setFormData({
        firstName: "",
        lastName: "",
        docType: "",
        docNumber: "",
        email: "",
        phone: "",
        address: "",
        birthDate: "",
        avatar: AVATARS[0],
        destinations: [],
      });
    }
    setErrors({});
  }, [editingClient, isOpen]);

  // El número de documento se juzga según el tipo: al cambiar el tipo se pasa el nuevo, porque el estado aún no lo tiene.
  const validateField = (name: string, value: string, tipoDoc: string = formData.docType || "") => {
    let errorMsg = "";
    switch (name) {
      case "firstName":
      case "lastName":
        errorMsg = mensajeNombre(normalizarNombre(value)) || "";
        break;
      case "docType":
        if (!value) errorMsg = "Seleccione tipo";
        break;
      case "docNumber":
        errorMsg = mensajeDocumento(tipoDoc, normalizarDocumento(value)) || "";
        break;
      // Correo y teléfono son opcionales (spec 046): vacíos no son error; escritos, se valida su formato.
      case "email":
        errorMsg = value.trim() ? mensajeEmail(value.trim()) || "" : "";
        break;
      case "phone":
        errorMsg = value.trim() ? mensajeTelefono(value.trim()) || "" : "";
        break;
      case "birthDate":
        errorMsg = mensajeNacimiento(value) || "";
        break;
    }
    setErrors((prev) => ({ ...prev, [name]: errorMsg }));
    return !errorMsg;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const fieldsToValidate = CAMPOS_DEL_FORMULARIO;
    let isValid = true;
    fieldsToValidate.forEach((field) => {
      if (!validateField(field, (formData as any)[field] || "")) {
        isValid = false;
      }
    });

    if (!isValid) return;

    setIsSubmitting(true);
    try {
      const firstName = capitalizeName(normalizarNombre(formData.firstName || ""));
      const lastName = capitalizeName(normalizarNombre(formData.lastName || ""));
      // El tipo viaja por id; la abreviatura del estado es solo para las reglas de esta pantalla.
      const { docType, ...resto } = formData;
      const dataToSave = {
        ...resto,
        docTypeId: (documentTypes || []).find((dt) => dt.abbreviation === docType)?.id,
        firstName,
        lastName,
        name: `${firstName} ${lastName}`.trim(),
        docNumber: normalizarDocumento(formData.docNumber || ""),
        email: formData.email?.trim().toLowerCase(),
        phone: formData.phone?.trim(),
      };
      await onSave(dataToSave);
      onClose();
    } catch (err: any) {
      // El servidor manda cada error con su campo (`error.details`): se pinta junto al input, no en un aviso general.
      const respuesta = err?.response?.data?.error;
      const detalles: Array<{ field: string; message: string }> = Array.isArray(respuesta?.details) ? respuesta.details : [];
      const porCampo: Record<string, string> = {};
      const sueltos: string[] = [];
      for (const d of detalles) {
        // El servidor nombra el tipo `docTypeId`; en esta pantalla su campo es `docType`.
        // `destinations` y `destinations.<i>` se pintan juntos, bajo el campo de destinos.
        const campo = d.field === "docTypeId" ? "docType" : d.field.startsWith("destinations") ? "destinations" : d.field;
        if (CAMPOS_DEL_FORMULARIO.includes(campo) || campo === "destinations") porCampo[campo] = d.message;
        else sueltos.push(d.message);
      }
      const general = detalles.length === 0 ? respuesta?.message || err?.message || "Error al guardar" : sueltos.join(". ");
      setErrors({ ...porCampo, ...(general ? { submit: general } : {}) });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={editingClient ? "Editar Perfil del Cliente" : "Crear Perfil de Cliente"}
      size="xl"
    >
      <form onSubmit={handleSubmit} className="flex flex-col md:flex-row min-h-[500px]">
        {/* Left Column - Avatar */}
        <div className="w-full md:w-1/3 bg-gray-50/50 dark:bg-slate-800/30 p-6 md:p-8 border-b md:border-b-0 md:border-r border-gray-100 dark:border-slate-700/50 flex flex-col items-center justify-start relative overflow-hidden">
          <div className="relative z-10 w-full">
            <AvatarPicker
              value={formData.avatar || AVATARS[0]}
              onChange={(avatar) => setFormData((prev) => ({ ...prev, avatar }))}
            />
            <div className="mt-6 text-center text-sm text-gray-500 bg-[#ffffff] dark:bg-slate-800 p-4 rounded-xl border border-gray-100 dark:border-slate-700/50">
              <p>Selecciona un avatar moderno y premium que represente a tu cliente.</p>
            </div>
          </div>
        </div>

        {/* Right Column - Form Data */}
        <div className="w-full md:w-2/3 p-6 md:p-8 flex flex-col justify-between bg-white dark:bg-slate-900">
          <div className="space-y-8">
            {errors.submit && (
              <div className="bg-red-50 text-red-600 p-4 rounded-xl text-sm mb-4 border border-red-100 flex items-center gap-2">
                <span className="font-bold">Error:</span> {errors.submit}
              </div>
            )}
            
            {/* Personal Info Section */}
            <div>
              <div className="flex items-center gap-2 mb-5">
                <div className="h-6 w-1 bg-primary rounded-full"></div>
                <h3 className="text-lg font-bold text-gray-800 dark:text-gray-100">
                  Información Personal
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <FormField label="Nombres" required error={errors.firstName}>
                  <Input
                    value={formData.firstName}
                    onChange={(e) => setFormData({ ...formData, firstName: limpiarNombre(e.target.value) })}
                    onBlur={(e) => validateField("firstName", e.target.value)}
                    placeholder="Ej: Juan Pablo"
                    maxLength={40}
                    className="bg-gray-50/50"
                  />
                </FormField>
                <FormField label="Apellidos" required error={errors.lastName}>
                  <Input
                    value={formData.lastName}
                    onChange={(e) => setFormData({ ...formData, lastName: limpiarNombre(e.target.value) })}
                    onBlur={(e) => validateField("lastName", e.target.value)}
                    placeholder="Ej: Pérez Gómez"
                    maxLength={40}
                    className="bg-gray-50/50"
                  />
                </FormField>
                
                <FormField label="Tipo Doc" required error={errors.docType}>
                  <Select
                    // El valor es el id del tipo (lo que se envía) y se muestra su nombre; el estado guarda la
                    // abreviatura porque es la que elige la regla del número.
                    value={String((documentTypes || []).find((dt) => dt.abbreviation === formData.docType)?.id ?? "")}
                    onChange={(e) => {
                      const tipo = (documentTypes || []).find((dt) => String(dt.id) === e.target.value)?.abbreviation || "";
                      setFormData({ ...formData, docType: tipo });
                      // Un número ya escrito puede dejar de valer con el tipo nuevo (letras en una cédula): se avisa, no se borra.
                      if (formData.docNumber) validateField("docNumber", formData.docNumber, tipo);
                      else setErrors((prev) => ({ ...prev, docNumber: "" }));
                    }}
                    onBlur={() => validateField("docType", formData.docType || "")}
                    className="bg-gray-50/50"
                  >
                    <option value="">Seleccione...</option>
                    {(documentTypes || []).map((dt: any) => (
                      <option key={dt.id} value={String(dt.id)}>
                        {dt.name || dt.abbreviation}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="No. Documento" required error={errors.docNumber}>
                  <Input
                    value={formData.docNumber}
                    onChange={(e) => setFormData({ ...formData, docNumber: limpiarDocumento(formData.docType, e.target.value) })}
                    onBlur={(e) => validateField("docNumber", e.target.value)}
                    inputMode={documentoSoloNumeros(formData.docType) ? "numeric" : "text"}
                    maxLength={20}
                    placeholder={!formData.docType ? "Elija primero el tipo" : documentoSoloNumeros(formData.docType) ? "Solo números" : "Letras y números"}
                    className="bg-gray-50/50"
                  />
                </FormField>
                <FormField label="Fecha Nacimiento" error={errors.birthDate}>
                  <DatePicker
                    value={formData.birthDate || ""}
                    onChange={(date) => {
                      setFormData({ ...formData, birthDate: date });
                      validateField("birthDate", date || "");
                    }}
                    max={todayStr()}
                    fieldName="birthDate"
                  />
                </FormField>
              </div>
            </div>

            {/* Contact Info Section */}
            <div>
              <div className="flex items-center gap-2 mb-5">
                <div className="h-6 w-1 bg-accent rounded-full"></div>
                <h3 className="text-lg font-bold text-gray-800 dark:text-gray-100">
                  Información de Contacto
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <FormField label="Email" error={errors.email}>
                  <Input
                    type="email"
                    value={formData.email || ""}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    onBlur={(e) => validateField("email", e.target.value)}
                    placeholder="Ej: cliente@correo.com"
                    className="bg-gray-50/50"
                  />
                </FormField>
                <FormField label="Teléfono" error={errors.phone}>
                  <Input
                    value={formData.phone || ""}
                    onChange={(e) => setFormData({ ...formData, phone: limpiarTelefono(e.target.value) })}
                    onBlur={(e) => validateField("phone", e.target.value)}
                    inputMode="tel"
                    maxLength={20}
                    placeholder="Ej: 300 123 4567"
                    className="bg-gray-50/50"
                  />
                </FormField>
              </div>
              <DestinosField
                value={formData.destinations || []}
                onChange={(destinations) => {
                  setFormData((prev) => ({ ...prev, destinations }));
                  setErrors((prev) => ({ ...prev, destinations: "" }));
                }}
                error={errors.destinations}
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 mt-10 pt-6 border-t border-gray-100 dark:border-slate-700/50">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting} className="min-w-[120px]">
              Cancelar
            </Button>
            <Button type="submit" disabled={isSubmitting} className="min-w-[160px] shadow-lg shadow-primary/20">
              {isSubmitting ? "Guardando..." : "Guardar Cliente"}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
