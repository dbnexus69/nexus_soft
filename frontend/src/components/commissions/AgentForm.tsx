import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CommissionAgent } from '../../types';
import { FormField, Input, Select } from '../ui/Form';
import { AvatarField } from '../ui/AvatarField';
import {
  limpiarDocumento, limpiarTelefono, mensajeDocumento, mensajeEmail, mensajeTelefono, normalizarDocumento,
} from '../../utils/datosPersona';
import { capitalizeName } from '../../utils/formatters';
import { docTypeAbbreviation, DEFAULT_PAYMENT_MINIMUM } from './commissionRules';

export type AgentDocumentType = { id: number | string; name?: string; abbreviation?: string };

/** Lo que valida el formulario antes de enviar. */
const VALIDATED = ['name', 'docTypeId', 'docNumber', 'phone', 'email'] as const;
type ValidatedField = (typeof VALIDATED)[number];
/** Campos que el servidor puede rechazar con `error.details` y que se pintan junto a su input. */
const SERVER_FIELDS = ['name', 'type', 'docTypeId', 'docNumber', 'status', 'phone', 'email', 'avatar', 'paymentThreshold', 'banco', 'tipoCuenta', 'numeroCuenta'];

function initialData(agent: CommissionAgent | null, documentTypes: AgentDocumentType[]) {
  return {
    name: agent?.name || '',
    // Uno nuevo parte como «Comisionista independiente» y con el primer tipo de documento del catálogo.
    type: agent ? agent.type || '' : 'Comisionista',
    docTypeId: agent
      ? String(agent.docTypeId ?? documentTypes.find(dt => docTypeAbbreviation(dt) === agent.docType)?.id ?? '')
      : String(documentTypes[0]?.id ?? ''),
    docNumber: agent?.docNumber || '',
    phone: agent?.phone || '',
    email: agent?.email || '',
    // Sin avatar elegido: solo se envía si hay uno (el servidor solo acepta una URL del selector).
    avatar: agent?.avatar || '',
    status: agent?.status || 'Activo',
    paymentThreshold: (agent ? agent.paymentThreshold ?? '' : DEFAULT_PAYMENT_MINIMUM) as number | '',
    banco: agent?.banco || '',
    tipoCuenta: agent?.tipoCuenta || '',
    numeroCuenta: agent?.numeroCuenta || '',
  };
}

export type AgentFormData = ReturnType<typeof initialData>;

/**
 * El estado, la validación y el guardado del formulario de un comisionista, para crearlo (`AgentFormModal`) o
 * editarlo en su panel (`AgentDetailPanel`, 2026-11-29, como un usuario o un deudor). `resetKey` vuelve a empezar desde
 * `agent` cuando cambia.
 *
 * Envía solo sus campos, no la fila (id, acumulado, abreviatura...). Al editar, un opcional vacío viaja vacío y el
 * servidor lo borra (teléfono, correo, categoría y datos bancarios); el estado solo viaja al editar, porque uno nuevo
 * nace activo.
 *
 * Cada vez que se vuelve a empezar es una edición nueva: un guardado de una edición anterior que termina después no
 * toca la actual (`submit` devuelve `false`) y, si falló, lo avisa con `onStaleError`, porque ya no hay formulario
 * donde pintarlo. Igual que `useUserForm` y `useDebtorForm`.
 */
export function useAgentForm({ agent, documentTypes, knownAgents, onSave, resetKey, onStaleError }: {
  agent: CommissionAgent | null;
  documentTypes: AgentDocumentType[];
  /** Los comisionistas cargados, para avisar de un documento repetido antes de enviar (el servidor lo valida igual). */
  knownAgents: CommissionAgent[];
  onSave: (data: Record<string, unknown>) => Promise<void>;
  resetKey?: unknown;
  onStaleError?: (message: string) => void;
}) {
  const [formData, setFormData] = useState(() => initialData(agent, documentTypes));
  const initial = useRef(formData);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const session = useRef(0);

  const abbreviation = docTypeAbbreviation(documentTypes.find(dt => String(dt.id) === String(formData.docTypeId)));

  useEffect(() => {
    const data = initialData(agent, documentTypes);
    session.current += 1;
    setIsSaving(false);
    initial.current = data;
    setFormData(data);
    setErrors({});
    // `agent` entra por su id: la lista se relee tras guardar y no debe borrar lo que se está escribiendo.
  }, [agent?.id, resetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // El comisionista cambió (terminó un guardado de una edición ya dejada) y aquí no se ha tocado nada: se parte de ella.
  // Si no, la edición nueva enseñaría los datos viejos y al guardarla pisaría lo que se acaba de guardar.
  const sourceKey = JSON.stringify(initialData(agent, documentTypes));
  const untouched = JSON.stringify(formData) === JSON.stringify(initial.current);
  useEffect(() => {
    if (!untouched || sourceKey === JSON.stringify(initial.current)) return;
    const data = initialData(agent, documentTypes);
    initial.current = data;
    setFormData(data);
  }, [sourceKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Desmontar también termina la edición.
  useEffect(() => () => { session.current += 1; }, []);

  const isDirty = JSON.stringify(formData) !== JSON.stringify(initial.current);

  /** El mensaje de un campo con el valor dado, o '' si está bien. */
  const messageFor = (field: ValidatedField, value: string): string => {
    switch (field) {
      case 'name':
        return value.trim() ? '' : 'El nombre es obligatorio';
      case 'docTypeId':
        return value ? '' : 'Seleccione un tipo de documento';
      case 'docNumber': {
        // Las reglas del número son las de las personas (utils/datosPersona), según la abreviatura del tipo.
        const number = normalizarDocumento(value);
        if (!number) return 'El número de documento es obligatorio';
        const rule = mensajeDocumento(abbreviation, number);
        if (rule) return rule;
        return knownAgents.some(a => a.docNumber === number && (!agent || a.id !== agent.id)) ? 'Este número de documento ya está registrado' : '';
      }
      // Teléfono y correo: vacíos valen; escritos, las reglas de las personas (las mismas del servidor).
      case 'phone':
        return value.trim() ? mensajeTelefono(value.trim()) || '' : '';
      case 'email':
        return value.trim() ? mensajeEmail(value.trim()) || '' : '';
    }
  };

  const validateField = (field: ValidatedField, value: string) =>
    setErrors(prev => ({ ...prev, [field]: messageFor(field, value) }));

  /** Valida y guarda. Devuelve `true` si se guardó (y la edición sigue siendo esta). */
  const submit = async (): Promise<boolean> => {
    const newErrors: Record<string, string> = {};
    for (const field of VALIDATED) {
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
      const text = (value: unknown) => String(value ?? '').trim();
      await onSave({
        name: capitalizeName(text(formData.name)),
        type: text(formData.type),
        docTypeId: Number(formData.docTypeId),
        docNumber: normalizarDocumento(formData.docNumber),
        phone: text(formData.phone),
        email: text(formData.email).toLowerCase(),
        paymentThreshold: formData.paymentThreshold === '' ? 0 : Number(formData.paymentThreshold),
        banco: text(formData.banco),
        tipoCuenta: text(formData.tipoCuenta),
        numeroCuenta: text(formData.numeroCuenta),
        ...(agent ? { status: formData.status || 'Activo' } : {}),
        ...(formData.avatar ? { avatar: formData.avatar } : {}),
      });
      return mySession === session.current;
    } catch (err: any) {
      const reply = err?.response?.data?.error;
      if (mySession !== session.current) {
        onStaleError?.(reply?.message || err?.message || 'Error al guardar el comisionista');
        return false;
      }
      // Un error con campo (`error.details`, el documento repetido incluido) se pinta junto a su input; el resto, arriba.
      const details: Array<{ field: string; message: string }> = Array.isArray(reply?.details) ? reply.details : [];
      const byField: Record<string, string> = {};
      const loose: string[] = [];
      for (const d of details) {
        if (SERVER_FIELDS.includes(d.field)) byField[d.field] = d.message;
        else loose.push(d.message);
      }
      const general = details.length === 0
        ? reply?.message || 'No se pudo guardar el comisionista. Revisa la conexión e inténtalo de nuevo.'
        : loose.join('. ');
      setErrors({ ...byField, ...(general ? { submit: general } : {}) });
      return false;
    } finally {
      if (mySession === session.current) setIsSaving(false);
    }
  };

  return { formData, setFormData, errors, setErrors, isSaving, isDirty, submit, validateField, abbreviation, editing: Boolean(agent) };
}

export type AgentFormState = ReturnType<typeof useAgentForm>;

/** Un grupo de campos con su título, sin más texto: lo opcional es lo que no lleva asterisco. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 pt-4 first:pt-0">
      <legend className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</legend>
      <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

/**
 * Los campos de un comisionista, los mismos al crear (modal) y al editar (panel): el avatar en una fila compacta
 * (`AvatarField`) y los datos en tres grupos —quién es, contacto y pago de comisiones—. Los obligatorios llevan
 * asterisco; ni las etiquetas ni los grupos repiten «opcional». El estado solo al editar: uno nuevo nace activo.
 */
export function AgentFields({ form, documentTypes }: { form: AgentFormState; documentTypes: AgentDocumentType[] }) {
  const { formData, setFormData, errors, setErrors, validateField, abbreviation, editing, isSaving } = form;
  const set = <K extends keyof AgentFormData>(field: K, value: AgentFormData[K]) => setFormData(prev => ({ ...prev, [field]: value }));
  const clear = (...fields: string[]) => {
    if (fields.some(f => errors[f])) setErrors(prev => ({ ...prev, ...Object.fromEntries(fields.map(f => [f, ''])) }));
  };
  const docUpper = abbreviation.toUpperCase();

  return (
    <div className="space-y-4">
      {errors.submit && (
        <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
          {errors.submit}
        </p>
      )}
      <AvatarField
        value={formData.avatar}
        onChange={avatar => set('avatar', avatar)}
        initial={formData.name}
        hint="Lo identifica en el directorio y en los pagos."
        disabled={isSaving}
      />

      <div className="border-t border-gray-border pt-4 dark:border-slate-800">
        <Group title="Quién es">
          <FormField label="Nombre o razón social" error={errors.name} required className="sm:col-span-2">
            <Input value={formData.name} placeholder="Juan Asesor o Agencia Viajes Plus" error={errors.name} maxLength={160}
              onChange={e => { set('name', e.target.value); clear('name'); }}
              onBlur={e => validateField('name', e.target.value)} />
          </FormField>
          <FormField label="Tipo de documento" error={errors.docTypeId} required>
            <Select value={formData.docTypeId} error={errors.docTypeId}
              onChange={e => { setFormData(prev => ({ ...prev, docTypeId: e.target.value, docNumber: '' })); clear('docTypeId', 'docNumber'); }}
              options={[{ value: '', label: 'Seleccionar...' }, ...documentTypes.map(dt => ({ value: String(dt.id), label: dt.name || docTypeAbbreviation(dt) }))]} />
          </FormField>
          <FormField label="Número de documento" error={errors.docNumber} required>
            <Input value={formData.docNumber} maxLength={20} error={errors.docNumber}
              placeholder={docUpper === 'NIT' ? '900123456' : docUpper === 'PA' ? 'AB1234567' : '1234567890'}
              onChange={e => { set('docNumber', limpiarDocumento(abbreviation, e.target.value)); clear('docNumber'); }}
              onBlur={e => validateField('docNumber', e.target.value)} />
          </FormField>
          <FormField label="Categoría" error={errors.type} className={editing ? '' : 'sm:col-span-2'}>
            <Select value={formData.type} error={errors.type} onChange={e => { set('type', e.target.value); clear('type'); }}
              options={[
                { value: '', label: 'Seleccionar...' },
                { value: 'Comisionista', label: 'Comisionista independiente' },
                { value: 'Agencia Externa', label: 'Agencia de viajes externa' },
                { value: 'Referido', label: 'Referido / Amigo' },
                { value: 'Otro', label: 'Otro comisionista' },
              ]} />
          </FormField>
          {/* El estado solo al editar: uno nuevo nace activo, como un cliente o un deudor. */}
          {editing && (
            <FormField label="Estado" error={errors.status}>
              <Select value={formData.status} error={errors.status} onChange={e => { set('status', e.target.value as AgentFormData['status']); clear('status'); }}
                options={[{ value: 'Activo', label: 'Activo, recibe comisiones' }, { value: 'Inactivo', label: 'Inactivo, suspendido' }]} />
            </FormField>
          )}
        </Group>

        <Group title="Contacto">
          <FormField label="Teléfono" error={errors.phone}>
            <Input value={formData.phone} placeholder="300 555 6677" maxLength={20} inputMode="tel" error={errors.phone}
              onChange={e => { set('phone', limpiarTelefono(e.target.value)); clear('phone'); }}
              onBlur={e => validateField('phone', e.target.value)} />
          </FormField>
          <FormField label="Correo" error={errors.email}>
            <Input type="email" value={formData.email} placeholder="correo@ejemplo.com" maxLength={180} error={errors.email}
              onChange={e => { set('email', e.target.value.replace(/\s/g, '').toLowerCase()); clear('email'); }}
              onBlur={e => validateField('email', e.target.value)} />
          </FormField>
        </Group>

        <Group title="Pago de comisiones">
          <div className="sm:col-span-2">
            <FormField label="Mínimo para retirar" error={errors.paymentThreshold} className="mb-1">
              <Input type="number" min={0} step={1000} placeholder="50000" error={errors.paymentThreshold}
                value={formData.paymentThreshold}
                onChange={e => { set('paymentThreshold', e.target.value === '' ? '' : Number(e.target.value)); clear('paymentThreshold'); }} />
            </FormField>
            {/* Lo único que el campo no dice por sí mismo: qué significa. */}
            <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">Se le paga cuando lo que acumula llega a este valor.</p>
          </div>
          <FormField label="Banco" error={errors.banco}>
            <Input value={formData.banco} placeholder="Bancolombia" maxLength={100} error={errors.banco}
              onChange={e => { set('banco', e.target.value); clear('banco'); }} />
          </FormField>
          <FormField label="Tipo de cuenta" error={errors.tipoCuenta}>
            <Select value={formData.tipoCuenta} error={errors.tipoCuenta} onChange={e => { set('tipoCuenta', e.target.value); clear('tipoCuenta'); }}
              options={[
                { value: '', label: 'Seleccionar...' },
                { value: 'Ahorros', label: 'Cuenta de ahorros' },
                { value: 'Corriente', label: 'Cuenta corriente' },
                { value: 'Nequi', label: 'Nequi' },
                { value: 'Daviplata', label: 'Daviplata' },
                { value: 'Otro', label: 'Otro' },
              ]} />
          </FormField>
          <FormField label="Número de cuenta" error={errors.numeroCuenta} className="sm:col-span-2">
            <Input value={formData.numeroCuenta} placeholder="1234567890" maxLength={20} inputMode="numeric" error={errors.numeroCuenta}
              onChange={e => { set('numeroCuenta', e.target.value.replace(/\D/g, '')); clear('numeroCuenta'); }} />
          </FormField>
        </Group>
      </div>
    </div>
  );
}
