import { useEffect, useRef, useState } from 'react';
import { FormField, Input, Select } from '../ui/Form';
import { capitalizeName } from '../../utils/formatters';
import {
  limpiarDocumento, limpiarNombre, limpiarTelefono, mensajeDocumento, mensajeNombre, mensajeTelefono, normalizarDocumento, normalizarNombre,
} from '../../utils/datosPersona';
import type { Responsable } from '../../types';

export type DebtorDocumentType = { id: number | string; name?: string; abbreviation?: string };

const FIELDS = ['firstName', 'lastName', 'docTypeId', 'docNumber', 'phone', 'email', 'address'] as const;
/** El tope de la dirección en el servidor (`personaCampos.js`), el mismo que la de un cliente. */
const MAX_ADDRESS = 200;

function initialData(responsable: Responsable | null) {
  return {
    firstName: responsable?.firstName || '',
    lastName: responsable?.lastName || '',
    docTypeId: responsable?.docTypeId ? String(responsable.docTypeId) : '',
    docNumber: responsable?.docNumber || '',
    phone: responsable?.phone || '',
    email: responsable?.email || '',
    address: responsable?.address || '',
    // Sin `status`: el estado tiene su botón (con confirmación y la regla de la deuda). Enviarlo al editar
    // reactivaba sin aviso a un deudor que otra persona había desactivado mientras se editaba.
  };
}

export type DebtorFormData = ReturnType<typeof initialData>;

/**
 * El estado, la validación y el guardado del formulario de un deudor, para crearlo (la modal de
 * `ResponsibleParties.tsx`) o editarlo en su panel (`DebtorDetailPanel`). `resetKey` vuelve a empezar desde
 * `responsable` cuando cambia.
 *
 * Solo nombres y apellidos son obligatorios, como en el servidor (`responsables.schema.js`). Documento,
 * teléfono y correo se validan si se escriben; el tipo y el número van juntos. Al editar, vaciar el correo o
 * el teléfono los borra; el documento, una vez puesto, no se puede quitar (la persona es compartida, spec 024).
 *
 * Cada vez que se vuelve a empezar es una edición nueva: un guardado de una edición anterior que termina
 * después no toca la actual (`submit` devuelve `false`) y, si falló, lo avisa con `onStaleError`, porque ya
 * no hay formulario donde pintarlo. Igual que `useUserForm`.
 */
export function useDebtorForm({ responsable, documentTypes, existing, onSave, resetKey, onStaleError }: {
  responsable: Responsable | null;
  documentTypes: DebtorDocumentType[];
  /** Los deudores de la agencia, para avisar de un documento repetido antes de enviar. */
  existing: Responsable[];
  onSave: (data: Record<string, unknown>) => Promise<void>;
  resetKey?: unknown;
  onStaleError?: (message: string) => void;
}) {
  const [formData, setFormData] = useState(() => initialData(responsable));
  const initial = useRef(formData);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const session = useRef(0);

  // El contrato es el id del tipo (`tipos_documento`); la regla del número usa su abreviatura.
  const abbreviationOf = (id: string | number) => {
    const found = documentTypes.find(d => String(d.id) === String(id));
    return found ? (found.abbreviation || found.name || '') : '';
  };

  useEffect(() => {
    const data = initialData(responsable);
    session.current += 1;
    setIsSaving(false);
    initial.current = data;
    setFormData(data);
    setErrors({});
    // `responsable` entra por su id: la lista se relee tras guardar y no debe borrar lo que se está escribiendo.
  }, [responsable?.id, resetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // El deudor cambió (terminó un guardado de una edición ya dejada) y aquí no se ha tocado nada: se parte de ella.
  // Si no, la edición nueva enseñaría los datos viejos y al guardarla pisaría lo que se acaba de guardar.
  const sourceKey = JSON.stringify(initialData(responsable));
  const untouched = JSON.stringify(formData) === JSON.stringify(initial.current);
  useEffect(() => {
    if (!untouched || sourceKey === JSON.stringify(initial.current)) return;
    const data = initialData(responsable);
    initial.current = data;
    setFormData(data);
  }, [sourceKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Desmontar también termina la edición.
  useEffect(() => () => { session.current += 1; }, []);

  const isDirty = JSON.stringify(formData) !== JSON.stringify(initial.current);

  const isDuplicateDoc = (docNumber: string) =>
    existing.some(r => r.docNumber === docNumber && (!responsable || r.id !== responsable.id));

  /** El mensaje de un campo con el valor dado, o '' si está bien. */
  const messageFor = (field: (typeof FIELDS)[number], value: string, data = formData): string => {
    switch (field) {
      case 'firstName':
        return !value.trim() ? 'El nombre es obligatorio' : mensajeNombre(normalizarNombre(value)) || '';
      case 'lastName':
        return !value.trim() ? 'El apellido es obligatorio' : mensajeNombre(normalizarNombre(value)) || '';
      case 'docTypeId':
        return !value && data.docNumber.trim() ? 'Elige el tipo de este documento' : '';
      case 'docNumber': {
        if (!value.trim()) {
          if (responsable?.docNumber) return 'El documento no se puede quitar, solo cambiar';
          return data.docTypeId ? 'Escribe el número de documento' : '';
        }
        const rule = data.docTypeId ? mensajeDocumento(abbreviationOf(data.docTypeId), normalizarDocumento(value)) : null;
        if (rule) return rule;
        return isDuplicateDoc(value) ? 'Este documento ya está registrado' : '';
      }
      case 'phone':
        // La misma regla que el servidor (`datosPersona`): entre 7 y 15 dígitos.
        return value.trim() ? mensajeTelefono(value.trim()) || '' : '';
      case 'email':
        if (!value.trim()) return '';
        if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(value)) return 'El correo no es válido';
        // El tope del servidor (`personaCampos.js`): con 40, un correo largo ya guardado impedía editar otros campos.
        return value.length > 180 ? 'Máximo 180 caracteres' : '';
      // Opcional, para cobrarle (2026-11-29). Las mismas reglas que el servidor y que la de un cliente.
      case 'address':
        if (value.trim().length > MAX_ADDRESS) return `Máximo ${MAX_ADDRESS} caracteres`;
        return /[\u0000-\u001f\u007f]/.test(value) ? 'La dirección no puede llevar saltos de línea ni caracteres especiales' : '';
    }
  };

  const validateField = (field: (typeof FIELDS)[number], value: string) =>
    setErrors(prev => ({ ...prev, [field]: messageFor(field, value) }));

  /** Valida y guarda. Devuelve `true` si se guardó (y la edición sigue siendo esta). */
  const submit = async (): Promise<boolean> => {
    const newErrors: Record<string, string> = {};
    for (const field of FIELDS) {
      const message = messageFor(field, String(formData[field] ?? ''));
      if (message) newErrors[field] = message;
    }
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return false;
    }

    const mySession = session.current;
    setIsSaving(true);
    try {
      const firstName = capitalizeName(normalizarNombre(formData.firstName));
      const lastName = capitalizeName(normalizarNombre(formData.lastName));
      await onSave({
        ...formData,
        firstName,
        lastName,
        name: `${firstName} ${lastName}`.trim(),
        docNumber: normalizarDocumento(formData.docNumber),
        phone: formData.phone.trim(),
        address: formData.address.trim(),
      });
      return mySession === session.current;
    } catch (err: any) {
      const reply = err?.response?.data?.error;
      if (mySession !== session.current) {
        onStaleError?.(reply?.message || err?.message || 'Error al guardar el deudor');
        return false;
      }
      // Un error con campo (`error.details`) se pinta junto a su input; el resto, arriba del formulario.
      const details: Array<{ field: string; message: string }> = Array.isArray(reply?.details) ? reply.details : [];
      const byField: Record<string, string> = {};
      const loose: string[] = [];
      for (const d of details) {
        if ((FIELDS as readonly string[]).includes(d.field)) byField[d.field] = d.message;
        else loose.push(d.message);
      }
      const general = details.length === 0 ? reply?.message || err?.message || 'Error al guardar el deudor' : loose.join('. ');
      setErrors({ ...byField, ...(general ? { submit: general } : {}) });
      return false;
    } finally {
      if (mySession === session.current) setIsSaving(false);
    }
  };

  return { formData, setFormData, errors, setErrors, isSaving, isDirty, submit, validateField, messageFor, abbreviationOf };
}

export type DebtorFormState = ReturnType<typeof useDebtorForm>;

/** El título de un grupo de campos, sin texto de ayuda: los obligatorios llevan asterisco y nada dice «opcional». */
function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="min-w-0 pt-4 first:pt-0">
      <legend className="text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</legend>
      <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4">{children}</div>
    </fieldset>
  );
}

/**
 * Los campos de un deudor, los mismos al crear (modal) y al editar (panel), en tres grupos (2026-11-29): el
 * nombre, lo único obligatorio; el documento (tipo y número van juntos: si falta uno, el error lo dice); y el contacto
 * para cobrarle, con la dirección.
 */
export function DebtorFields({ form, documentTypes }: { form: DebtorFormState; documentTypes: DebtorDocumentType[] }) {
  const { formData, setFormData, errors, setErrors, validateField, messageFor, abbreviationOf } = form;
  const clear = (field: string) => { if (errors[field]) setErrors(prev => ({ ...prev, [field]: '' })); };

  return (
    <div>
      {errors.submit && (
        <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
          {errors.submit}
        </p>
      )}
      <Group title="Nombre">
        <FormField label="Nombres" error={errors.firstName} required>
          <Input
            value={formData.firstName}
            onChange={e => { setFormData({ ...formData, firstName: limpiarNombre(e.target.value) }); clear('firstName'); }}
            onBlur={e => validateField('firstName', e.target.value)}
            placeholder="Juan"
            error={errors.firstName}
            maxLength={40}
          />
        </FormField>
        <FormField label="Apellidos" error={errors.lastName} required>
          <Input
            value={formData.lastName}
            onChange={e => { setFormData({ ...formData, lastName: limpiarNombre(e.target.value) }); clear('lastName'); }}
            onBlur={e => validateField('lastName', e.target.value)}
            placeholder="Pérez"
            error={errors.lastName}
            maxLength={40}
          />
        </FormField>
      </Group>
      <Group title="Documento">
        <FormField label="Tipo de documento" error={errors.docTypeId}>
          <Select
            value={formData.docTypeId}
            onChange={e => {
              const next = { ...formData, docTypeId: e.target.value };
              setFormData(next);
              // Al cambiar el tipo se revalida el número ya escrito, sin borrarlo.
              const number = normalizarDocumento(formData.docNumber);
              setErrors(prev => ({
                ...prev,
                docTypeId: messageFor('docTypeId', e.target.value, next),
                // Sin tipo, el aviso va en el tipo (lo pide `messageFor`), no en el número.
                docNumber: number && e.target.value ? mensajeDocumento(abbreviationOf(e.target.value), number) || '' : '',
              }));
            }}
            options={[{ value: '', label: 'Sin documento' }, ...documentTypes.map(d => ({ value: String(d.id), label: d.name || d.abbreviation || '' }))]}
            error={errors.docTypeId}
          />
        </FormField>
        <FormField label="Número de documento" error={errors.docNumber}>
          <Input
            value={formData.docNumber}
            onChange={e => {
              setFormData({ ...formData, docNumber: limpiarDocumento(abbreviationOf(formData.docTypeId), e.target.value) });
              clear('docNumber');
              clear('docTypeId');
            }}
            onBlur={e => validateField('docNumber', e.target.value)}
            placeholder={formData.docTypeId ? '1046131000' : 'Elige primero el tipo'}
            error={errors.docNumber}
            maxLength={20}
          />
        </FormField>
      </Group>
      <Group title="Contacto">
        <FormField label="Teléfono" error={errors.phone}>
          <Input
            value={formData.phone}
            // Como el servidor y el formulario de usuarios: dígitos, + al inicio, espacios y guiones.
            onChange={e => { setFormData({ ...formData, phone: limpiarTelefono(e.target.value) }); clear('phone'); }}
            onBlur={e => validateField('phone', e.target.value)}
            placeholder="300 555 6677"
            error={errors.phone}
            maxLength={20}
            inputMode="tel"
          />
        </FormField>
        <FormField label="Correo" error={errors.email}>
          <Input
            type="email"
            value={formData.email}
            // Sin espacios y en minúsculas, como siempre en los correos.
            onChange={e => { setFormData({ ...formData, email: e.target.value.replace(/\s/g, '').toLowerCase() }); clear('email'); }}
            onBlur={e => validateField('email', e.target.value)}
            placeholder="correo@ejemplo.com"
            error={errors.email}
            maxLength={180}
          />
        </FormField>
        <FormField label="Dirección" error={errors.address} className="sm:col-span-2">
          <Input
            value={formData.address}
            onChange={e => { setFormData({ ...formData, address: e.target.value.replace(/[\r\n]+/g, ' ') }); clear('address'); }}
            onBlur={e => validateField('address', e.target.value)}
            placeholder="Calle 10 # 20-30, Barranquilla"
            error={errors.address}
            maxLength={MAX_ADDRESS}
            autoComplete="street-address"
          />
        </FormField>
      </Group>
    </div>
  );
}
