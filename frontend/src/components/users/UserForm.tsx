import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input, Select, FormField } from "../ui/Form";
import { DatePicker } from "../sales/forms/TicketForm";
import { User } from "../../types";
import { useAuth } from "../../context/AuthContext";
import { capitalizeName, todayStr } from "../../utils/formatters";
import { AYUDA_CONTRASENA, mensajeContrasena } from "../../utils/contrasena";
import {
  limpiarDocumento, limpiarNombre, limpiarTelefono,
  mensajeDocumento, mensajeNacimiento, mensajeNombre, mensajeTelefono,
  normalizarDocumento, normalizarNombre,
} from "../../utils/datosPersona";

export type DocumentType = { id: number; name?: string; nombre?: string; abbreviation?: string; abreviatura?: string };

const FIELDS = ["firstName", "lastName", "email", "password", "docTypeId", "docNumber", "phone", "birth_date", "role"];

// Los tipos vienen de la base (id, nombre, abreviatura); las dos formas de escribirlos conviven en el contexto.
const abbreviationOf = (dt?: { abbreviation?: string; abreviatura?: string; name?: string }) => dt?.abbreviation || dt?.abreviatura || dt?.name || "";
const nameOf = (dt: DocumentType) => dt.name || dt.nombre || abbreviationOf(dt);

function initialData(user: User | null, documentTypes: DocumentType[]) {
  if (!user) {
    return {
      firstName: "", lastName: "", email: "", password: "", role: "asesor",
      docTypeId: String(documentTypes?.[0]?.id ?? ""), docNumber: "", phone: "", birthDate: "", status: "active",
      // Sin avatar elegido (2026-11-29), como el alta de un cliente: se muestra la inicial hasta que se elija uno.
      avatar: "",
    };
  }
  return {
    firstName: user.firstName || user.name?.split(" ")[0] || "",
    lastName: user.lastName || user.name?.split(" ").slice(1).join(" ") || "",
    email: user.email || "",
    password: "",
    role: user.role || "asesor",
    docTypeId: String(user.docTypeId ?? documentTypes.find(dt => abbreviationOf(dt) === user.docType)?.id ?? documentTypes?.[0]?.id ?? ""),
    docNumber: user.docNumber || "",
    phone: user.phone || "",
    birthDate: user.birthDate ? String(user.birthDate).split("T")[0] : "",
    status: user.status || "active",
    // El que tenga, o ninguno: antes un usuario sin avatar recibía el primero del selector al guardar otro cambio.
    avatar: user.avatar || "",
  };
}

export type UserFormData = ReturnType<typeof initialData>;

/**
 * El estado, la validación y el guardado del formulario de un usuario interno, para crearlo (`UserModal`) o editarlo
 * en el panel del usuario (`UserDetailPanel`). `resetKey` vuelve a empezar desde `user` cuando cambia (abrir la modal,
 * entrar o salir de editar). Los errores del servidor llegan por campo (`error.details`) y se pintan junto a su input
 * (spec 003).
 *
 * Cada vez que se vuelve a empezar es una edición nueva. Un guardado de una edición anterior que termina después no
 * toca la actual (ni su `isSaving`, ni sus errores, ni la cierra: `submit` devuelve `false`); si falló, lo avisa con
 * `onStaleError`, porque ya no hay formulario donde pintarlo.
 */
export function useUserForm({ user, documentTypes, existingUsers, onSave, resetKey, onStaleError }: {
  user: User | null;
  documentTypes: DocumentType[];
  existingUsers: User[];
  onSave: (user: Partial<User>) => Promise<void>;
  resetKey?: unknown;
  onStaleError?: (message: string) => void;
}) {
  const [formData, setFormData] = useState(() => initialData(user, documentTypes));
  const initial = useRef(formData);
  const [showPassword, setShowPassword] = useState(false);
  const [changePassword, setChangePassword] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const session = useRef(0);

  const { user: editor } = useAuth();
  // Igual que `users.service.js::comprobarEdicion`: el servidor es el que decide; esto solo evita ofrecerlo.
  const protectedAccount = Boolean(user) && editor?.role !== "superadmin" && (
    user?.role === "superadmin" || (user?.role === "admin" && user?.id !== editor?.id)
  );
  const abbreviation = abbreviationOf(documentTypes.find(dt => String(dt.id) === String(formData.docTypeId)));

  useEffect(() => {
    const data = initialData(user, documentTypes);
    session.current += 1;
    setIsSaving(false);
    initial.current = data;
    setFormData(data);
    setChangePassword(false);
    setErrors({});
    // `user` entra por su id: la lista se recarga tras guardar y no debe borrar lo que se está escribiendo.
  }, [user?.id, resetKey, documentTypes]); // eslint-disable-line react-hooks/exhaustive-deps

  // El usuario cambió en la lista (terminó un guardado de una edición ya dejada) y aquí no se ha tocado nada: se parte
  // de él. Si no, la edición nueva enseñaría los datos viejos y al guardarla pisaría lo que se acaba de guardar.
  const userKey = JSON.stringify(initialData(user, documentTypes));
  const untouched = JSON.stringify(formData) === JSON.stringify(initial.current);
  useEffect(() => {
    if (!untouched || userKey === JSON.stringify(initial.current)) return;
    const data = initialData(user, documentTypes);
    initial.current = data;
    setFormData(data);
  }, [userKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Desmontar también termina la edición: un guardado que acaba después avisa por `onStaleError` si falló.
  useEffect(() => () => { session.current += 1; }, []);

  const isDirty = JSON.stringify(formData) !== JSON.stringify(initial.current);

  /** Valida y guarda. Devuelve `true` si se guardó. */
  const submit = async (): Promise<boolean> => {
    const newErrors: Record<string, string> = {};
    const firstNames = normalizarNombre(formData.firstName);
    const lastNames = normalizarNombre(formData.lastName);
    const docNumber = normalizarDocumento(formData.docNumber);
    if (!firstNames) newErrors.firstName = "El nombre es obligatorio";
    else if (mensajeNombre(firstNames)) newErrors.firstName = mensajeNombre(firstNames)!;
    if (!lastNames) newErrors.lastName = "El apellido es obligatorio";
    else if (mensajeNombre(lastNames)) newErrors.lastName = mensajeNombre(lastNames)!;
    if (!formData.email.trim()) newErrors.email = "El correo es obligatorio";
    if ((!user || changePassword) && !formData.password.trim()) newErrors.password = "La contraseña es obligatoria";
    else if (formData.password && mensajeContrasena(formData.password)) newErrors.password = mensajeContrasena(formData.password)!;
    if (!formData.docTypeId) newErrors.docTypeId = "Seleccione el tipo de documento";
    if (!docNumber) newErrors.docNumber = "El número de documento es obligatorio";
    else if (formData.docTypeId && mensajeDocumento(abbreviation, docNumber)) newErrors.docNumber = mensajeDocumento(abbreviation, docNumber)!;
    if (mensajeTelefono(formData.phone.trim())) newErrors.phone = mensajeTelefono(formData.phone.trim())!;
    if (mensajeNacimiento(formData.birthDate)) newErrors.birthDate = mensajeNacimiento(formData.birthDate)!;
    if (existingUsers.some(u => u.email.toLowerCase() === formData.email.toLowerCase() && (!user || u.id !== user.id))) {
      newErrors.email = "Este correo ya está registrado";
    }
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return false;
    }

    const mySession = session.current;
    setIsSaving(true);
    try {
      const firstName = capitalizeName(firstNames);
      const lastName = capitalizeName(lastNames);
      const { docTypeId, ...rest } = formData;
      const payload: any = {
        ...rest,
        firstName,
        lastName,
        name: `${firstName} ${lastName}`.trim(),
        docTypeId: Number(docTypeId),
        docNumber,
        phone: formData.phone.trim(),
      };
      if (!payload.password) delete payload.password;
      // Sin avatar no se envía: el servidor solo acepta una URL del selector, y vacío no lo cambia.
      if (!payload.avatar) delete payload.avatar;
      await onSave(payload);
      return mySession === session.current;
    } catch (err: any) {
      const reply = err?.response?.data?.error;
      if (mySession !== session.current) {
        onStaleError?.(reply?.message || err?.message || 'Error al guardar');
        return false;
      }
      const details: Array<{ field: string; message: string }> = Array.isArray(reply?.details) ? reply.details : [];
      const byField: Record<string, string> = {};
      const loose: string[] = [];
      for (const d of details) {
        if (FIELDS.includes(d.field)) byField[d.field] = d.message;
        else loose.push(d.message);
      }
      const general = details.length === 0 ? reply?.message || err?.message || "Error al guardar" : loose.join(". ");
      setErrors({ ...byField, ...(general ? { submit: general } : {}) });
      return false;
    } finally {
      if (mySession === session.current) setIsSaving(false);
    }
  };

  return {
    formData, setFormData, errors, setErrors, isSaving, isDirty, submit, protectedAccount, abbreviation,
    showPassword, setShowPassword, changePassword, setChangePassword,
  };
}

export type UserFormState = ReturnType<typeof useUserForm>;

/** Los campos del formulario de un usuario, los mismos al crear (modal) y al editar (panel). */
export function UserFields({ form, user, documentTypes }: {
  form: UserFormState;
  user: User | null;
  documentTypes: DocumentType[];
}) {
  const { formData, setFormData, errors, setErrors, protectedAccount, abbreviation, showPassword, setShowPassword, changePassword, setChangePassword } = form;

  const passwordInput = (autoFocus = false) => (
    <div className="relative">
      <Input
        className="pr-10"
        type={showPassword ? "text" : "password"}
        value={formData.password}
        onChange={(e) => setFormData({ ...formData, password: e.target.value })}
        placeholder="••••••••"
        autoFocus={autoFocus}
      />
      <button
        type="button"
        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 transition-colors hover:text-primary"
        onClick={() => setShowPassword(!showPassword)}
        aria-label={showPassword ? "Ocultar la contraseña" : "Mostrar la contraseña"}
        aria-pressed={showPassword}
      >
        {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );

  return (
    // Bloqueado mientras guarda: lo que se escribiera ahí no iría en este guardado y se perdería al terminar.
    <fieldset disabled={form.isSaving} className="min-w-0 space-y-4">
      <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
        <FormField label="Nombres" error={errors.firstName} required>
          <Input
            value={formData.firstName}
            onChange={(e) => setFormData({ ...formData, firstName: limpiarNombre(e.target.value) })}
            placeholder="Juan"
          />
        </FormField>
        <FormField label="Apellidos" error={errors.lastName} required>
          <Input
            value={formData.lastName}
            onChange={(e) => setFormData({ ...formData, lastName: limpiarNombre(e.target.value) })}
            placeholder="Pérez"
          />
        </FormField>

        <FormField label="Tipo de documento" error={errors.docTypeId} required>
          <Select
            value={formData.docTypeId}
            onChange={(e) => {
              const docTypeId = e.target.value;
              setFormData({ ...formData, docTypeId });
              // Al cambiar el tipo se revalida el número ya escrito, sin borrarlo.
              const next = abbreviationOf(documentTypes.find(dt => String(dt.id) === docTypeId));
              const number = normalizarDocumento(formData.docNumber);
              setErrors((prev) => ({ ...prev, docNumber: number ? mensajeDocumento(next, number) || "" : "" }));
            }}
          >
            {documentTypes.map((dt) => <option key={dt.id} value={dt.id}>{nameOf(dt)}</option>)}
          </Select>
        </FormField>
        <FormField label="Número de documento" error={errors.docNumber} required>
          <Input
            value={formData.docNumber}
            onChange={(e) => setFormData({ ...formData, docNumber: limpiarDocumento(abbreviation, e.target.value) })}
            placeholder="1098765432"
          />
        </FormField>

        <FormField label="Teléfono / WhatsApp" error={errors.phone}>
          <Input
            value={formData.phone}
            onChange={(e) => setFormData({ ...formData, phone: limpiarTelefono(e.target.value) })}
            placeholder="300 123 4567"
          />
        </FormField>
        <FormField label="Fecha de nacimiento" error={errors.birthDate || errors.birth_date}>
          <DatePicker
            value={formData.birthDate || ""}
            onChange={(date) => setFormData({ ...formData, birthDate: date || "" })}
            max={todayStr()}
            fieldName="birthDate"
            // El calendario se abre desde un portal, fuera del fieldset: hay que bloquearlo aparte.
            disabled={form.isSaving}
            // Sin tamaño de letra propio: hereda el del formulario, como `Input`, y mide lo mismo que los demás.
            textClassName=""
          />
        </FormField>
      </div>

      <FormField label="Correo electrónico" error={errors.email} required>
        <Input
          type="email"
          value={formData.email}
          onChange={(e) => setFormData({ ...formData, email: e.target.value })}
          placeholder="juan.perez@nexus.com"
          disabled={protectedAccount}
        />
      </FormField>

      {!user && (
        <FormField label="Contraseña temporal" error={errors.password} required>
          {passwordInput()}
          <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">{AYUDA_CONTRASENA}</p>
        </FormField>
      )}

      <FormField label="Rol" error={errors.role} required>
        {/* El superadministrador no está en la lista (no se asigna desde aquí): sin esto, la lista
            mostraba «Asesor», su primera opción, aunque el rol guardado fuera otro. */}
        {user?.role === "superadmin" ? (
          <p className="flex h-10 items-center rounded-lg border border-gray-border px-3 text-sm font-semibold text-primary dark:border-slate-700 dark:text-white">
            Superadministrador
          </p>
        ) : (
          <Select
            value={formData.role}
            onChange={(e) => setFormData({ ...formData, role: e.target.value })}
            disabled={protectedAccount}
          >
            <option value="asesor">Asesor</option>
            <option value="freelancer">Freelancer</option>
            <option value="admin">Administrador</option>
          </Select>
        )}
      </FormField>

      {protectedAccount && (
        <p className="text-xs text-amber-700 dark:text-amber-500">
          La contraseña, el correo y el rol de esta cuenta solo los cambia el superadministrador.
        </p>
      )}

      {user && !changePassword && !protectedAccount && (
        <button type="button" className="text-sm font-medium text-primary hover:underline dark:text-highlight" onClick={() => setChangePassword(true)}>
          Cambiar contraseña
        </button>
      )}

      {user && changePassword && (
        <FormField label="Nueva contraseña" error={errors.password} required>
          {passwordInput(true)}
          <div className="mt-1 flex items-center justify-between">
            <p className="text-xs text-gray-500 dark:text-slate-400">{AYUDA_CONTRASENA}</p>
            <button
              type="button"
              className="text-xs font-medium text-slate-500 hover:underline"
              onClick={() => { setChangePassword(false); setFormData({ ...formData, password: "" }); setErrors(prev => ({ ...prev, password: "" })); }}
            >
              Cancelar
            </button>
          </div>
          {/* Igual que cuando un admin inhabilita una cuenta: cambiar la contraseña le cierra las
              sesiones abiertas (`users.service.js::updateUser`), para que no quede entrando con la vieja. */}
          <p className="mt-1 text-xs text-amber-700 dark:text-amber-500">Esto cierra cualquier sesión abierta de este usuario.</p>
        </FormField>
      )}

      {errors.submit && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          {errors.submit}
        </p>
      )}
    </fieldset>
  );
}
