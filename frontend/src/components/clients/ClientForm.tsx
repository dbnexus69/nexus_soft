import { useEffect, useRef, useState } from 'react';
import { Input, Select, FormField } from '../ui/Form';
import { DatePicker } from '../sales/forms/TicketForm';
import { DestinosField } from './DestinosField';
import { capitalizeName, todayStr } from '../../utils/formatters';
import {
  documentoSoloNumeros, limpiarDocumento, limpiarNombre, limpiarTelefono,
  mensajeDocumento, mensajeEmail, mensajeNacimiento, mensajeNombre, mensajeTelefono,
  normalizarDocumento, normalizarNombre,
} from '../../utils/datosPersona';
import type { Client } from '../../types';

export type ClientDocumentType = { id: number; name: string; abbreviation: string };

const FIELDS = ['firstName', 'lastName', 'docType', 'docNumber', 'email', 'phone', 'birthDate', 'address'] as const;
/** El tope de la dirección en el servidor (`clients.schema.js`). */
const MAX_ADDRESS = 200;
type Field = (typeof FIELDS)[number];

function initialData(client: Client | null) {
  return {
    firstName: client ? client.firstName || client.name.split(' ')[0] : '',
    lastName: client ? client.lastName || client.name.split(' ').slice(1).join(' ') : '',
    // La abreviatura: es la que elige la regla del número. Viaja por id (`docTypeId`).
    docType: client?.docType || '',
    docNumber: client?.docNumber || '',
    email: client?.email || '',
    phone: client?.phone || '',
    address: client?.address || '',
    birthDate: client?.birthDate || '',
    // El que tenga, o ninguno: es opcional (`AvatarField`). Antes, al crear, venía elegido el primero del selector, y
    // al editar se le ponía a un cliente sin avatar al guardar cualquier otro cambio.
    avatar: client?.avatar || '',
    destinations: client?.destinations || [],
  };
}

export type ClientFormData = ReturnType<typeof initialData>;

/**
 * El estado, la validación y el guardado del formulario de un cliente, para crearlo (`ClientModal`) o
 * editarlo en su panel (`ClientDetailPanel`). Las reglas son las de antes de moverlo aquí (spec 003 y
 * spec 046: correo, teléfono y nacimiento opcionales; escritos, se valida su formato). `resetKey` vuelve
 * a empezar desde `client` cuando cambia.
 *
 * Cada vez que se vuelve a empezar es una edición nueva: un guardado de una edición anterior que termina
 * después no toca la actual (`submit` devuelve `false`) y, si falló, lo avisa con `onStaleError`. Igual que
 * `useUserForm` y `useDebtorForm`.
 */
export function useClientForm({ client, documentTypes, onSave, resetKey, onStaleError }: {
  client: Client | null;
  documentTypes: ClientDocumentType[];
  onSave: (data: Partial<Client>) => Promise<void>;
  resetKey?: unknown;
  onStaleError?: (message: string) => void;
}) {
  const [formData, setFormData] = useState(() => initialData(client));
  const initial = useRef(formData);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const session = useRef(0);

  useEffect(() => {
    const data = initialData(client);
    session.current += 1;
    setIsSaving(false);
    initial.current = data;
    setFormData(data);
    setErrors({});
    // `client` entra por su id: la lista se relee tras guardar y no debe borrar lo que se está escribiendo.
  }, [client?.id, resetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // El cliente cambió (terminó un guardado de una edición ya dejada) y aquí no se ha tocado nada: se parte de ella.
  // Si no, la edición nueva enseñaría los datos viejos y al guardarla pisaría lo que se acaba de guardar.
  const sourceKey = JSON.stringify(initialData(client));
  const untouched = JSON.stringify(formData) === JSON.stringify(initial.current);
  useEffect(() => {
    if (!untouched || sourceKey === JSON.stringify(initial.current)) return;
    const data = initialData(client);
    initial.current = data;
    setFormData(data);
  }, [sourceKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { session.current += 1; }, []);

  const isDirty = JSON.stringify(formData) !== JSON.stringify(initial.current);

  /** El mensaje de un campo con el valor dado, o '' si está bien. `docType` deja juzgar el número con otro tipo. */
  const messageFor = (field: Field, value: string, docType: string = formData.docType): string => {
    switch (field) {
      case 'firstName':
      case 'lastName':
        return mensajeNombre(normalizarNombre(value)) || '';
      case 'docType':
        return value ? '' : 'Seleccione tipo';
      case 'docNumber':
        return mensajeDocumento(docType, normalizarDocumento(value)) || '';
      // Correo y teléfono son opcionales (spec 046): vacíos no son error; escritos, se valida su formato.
      case 'email':
        return value.trim() ? mensajeEmail(value.trim()) || '' : '';
      case 'phone':
        return value.trim() ? mensajeTelefono(value.trim()) || '' : '';
      case 'birthDate':
        return mensajeNacimiento(value) || '';
      // Opcional (2026-11-29). Las mismas reglas que el servidor: hasta 200 caracteres, sin saltos de línea.
      case 'address':
        if (value.trim().length > MAX_ADDRESS) return `Máximo ${MAX_ADDRESS} caracteres`;
        return /[\u0000-\u001f\u007f]/.test(value) ? 'La dirección no puede llevar saltos de línea ni caracteres especiales' : '';
    }
  };

  const validateField = (field: Field, value: string, docType?: string) =>
    setErrors(prev => ({ ...prev, [field]: messageFor(field, value, docType) }));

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
      // El tipo viaja por id; la abreviatura del estado es solo para las reglas de esta pantalla.
      const { docType, avatar, ...rest } = formData;
      await onSave({
        ...rest,
        // Sin avatar elegido no se envía: el servidor lo deja como está.
        ...(avatar ? { avatar } : {}),
        address: formData.address.trim(),
        docTypeId: documentTypes.find(dt => dt.abbreviation === docType)?.id,
        firstName,
        lastName,
        name: `${firstName} ${lastName}`.trim(),
        docNumber: normalizarDocumento(formData.docNumber),
        email: formData.email.trim().toLowerCase(),
        phone: formData.phone.trim(),
      } as Partial<Client>);
      return mySession === session.current;
    } catch (err: any) {
      const reply = err?.response?.data?.error;
      if (mySession !== session.current) {
        onStaleError?.(reply?.message || err?.message || 'Error al guardar el cliente');
        return false;
      }
      // El servidor manda cada error con su campo (`error.details`): se pinta junto al input, no en un aviso general.
      const details: Array<{ field: string; message: string }> = Array.isArray(reply?.details) ? reply.details : [];
      const byField: Record<string, string> = {};
      const loose: string[] = [];
      for (const d of details) {
        // El servidor nombra el tipo `docTypeId`; en esta pantalla su campo es `docType`.
        // `destinations` y `destinations.<i>` se pintan juntos, bajo el campo de destinos.
        const field = d.field === 'docTypeId' ? 'docType' : d.field.startsWith('destinations') ? 'destinations' : d.field;
        if ((FIELDS as readonly string[]).includes(field) || field === 'destinations') byField[field] = d.message;
        else loose.push(d.message);
      }
      const general = details.length === 0 ? reply?.message || err?.message || 'Error al guardar el cliente' : loose.join('. ');
      setErrors({ ...byField, ...(general ? { submit: general } : {}) });
      return false;
    } finally {
      if (mySession === session.current) setIsSaving(false);
    }
  };

  return { formData, setFormData, errors, setErrors, isSaving, isDirty, submit, validateField };
}

export type ClientFormState = ReturnType<typeof useClientForm>;

/**
 * Los campos de un cliente, los mismos al crear (modal) y al editar (panel). El avatar va aparte: la
 * modal lo elige en su columna y el panel en un bloque plegable. `disabled` también va al calendario de
 * la fecha de nacimiento, que se abre en un portal fuera de cualquier `<fieldset disabled>`.
 */
export function ClientFields({ form, documentTypes, disabled = false }: {
  form: ClientFormState;
  documentTypes: ClientDocumentType[];
  disabled?: boolean;
}) {
  const { formData, setFormData, errors, setErrors, validateField } = form;

  return (
    <div className="space-y-1">
      {errors.submit && (
        <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
          {errors.submit}
        </p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
        <FormField label="Nombres" required error={errors.firstName}>
          <Input
            value={formData.firstName}
            onChange={e => setFormData({ ...formData, firstName: limpiarNombre(e.target.value) })}
            onBlur={e => validateField('firstName', e.target.value)}
            placeholder="Juan Pablo"
            maxLength={40}
            error={errors.firstName}
          />
        </FormField>
        <FormField label="Apellidos" required error={errors.lastName}>
          <Input
            value={formData.lastName}
            onChange={e => setFormData({ ...formData, lastName: limpiarNombre(e.target.value) })}
            onBlur={e => validateField('lastName', e.target.value)}
            placeholder="Pérez Gómez"
            maxLength={40}
            error={errors.lastName}
          />
        </FormField>
        <FormField label="Tipo de documento" required error={errors.docType}>
          <Select
            // El valor es el id del tipo y se muestra su nombre; el estado guarda la abreviatura.
            value={String(documentTypes.find(dt => dt.abbreviation === formData.docType)?.id ?? '')}
            onChange={e => {
              const docType = documentTypes.find(dt => String(dt.id) === e.target.value)?.abbreviation || '';
              setFormData({ ...formData, docType });
              validateField('docType', docType);
              // Un número ya escrito puede dejar de valer con el tipo nuevo: se avisa, no se borra.
              if (formData.docNumber) validateField('docNumber', formData.docNumber, docType);
              else setErrors(prev => ({ ...prev, docNumber: '' }));
            }}
            options={[{ value: '', label: 'Seleccionar...' }, ...documentTypes.map(dt => ({ value: String(dt.id), label: dt.name || dt.abbreviation }))]}
            error={errors.docType}
          />
        </FormField>
        <FormField label="Número de documento" required error={errors.docNumber}>
          <Input
            value={formData.docNumber}
            onChange={e => setFormData({ ...formData, docNumber: limpiarDocumento(formData.docType, e.target.value) })}
            onBlur={e => validateField('docNumber', e.target.value)}
            inputMode={documentoSoloNumeros(formData.docType) ? 'numeric' : 'text'}
            maxLength={20}
            placeholder={!formData.docType ? 'Elige primero el tipo' : documentoSoloNumeros(formData.docType) ? 'Solo números' : 'Letras y números'}
            error={errors.docNumber}
          />
        </FormField>
        <FormField label="Teléfono" error={errors.phone}>
          <Input
            value={formData.phone}
            onChange={e => setFormData({ ...formData, phone: limpiarTelefono(e.target.value) })}
            onBlur={e => validateField('phone', e.target.value)}
            inputMode="tel"
            maxLength={20}
            placeholder="300 123 4567"
            error={errors.phone}
          />
        </FormField>
        <FormField label="Nacimiento" error={errors.birthDate}>
          <DatePicker
            value={formData.birthDate}
            onChange={date => { setFormData({ ...formData, birthDate: date }); validateField('birthDate', date || ''); }}
            max={todayStr()}
            fieldName="birthDate"
            disabled={disabled}
            // Sin tamaño de letra propio: hereda el del formulario, como `Input`, y mide lo mismo que los demás.
            textClassName=""
          />
        </FormField>
        <FormField label="Dirección" error={errors.address} className="sm:col-span-2">
          <Input
            value={formData.address}
            onChange={e => setFormData({ ...formData, address: e.target.value.replace(/[\r\n]+/g, ' ') })}
            onBlur={e => validateField('address', e.target.value)}
            placeholder="Calle 10 # 20-30, Barranquilla"
            maxLength={MAX_ADDRESS}
            autoComplete="street-address"
            error={errors.address}
          />
        </FormField>
        <FormField label="Correo" error={errors.email} className="sm:col-span-2">
          <Input
            type="email"
            value={formData.email}
            onChange={e => setFormData({ ...formData, email: e.target.value })}
            onBlur={e => validateField('email', e.target.value)}
            placeholder="cliente@correo.com"
            error={errors.email}
          />
        </FormField>
      </div>
      <DestinosField
        value={formData.destinations}
        onChange={destinations => {
          setFormData(prev => ({ ...prev, destinations }));
          setErrors(prev => ({ ...prev, destinations: '' }));
        }}
        error={errors.destinations}
      />
    </div>
  );
}
