import { useEffect, useState, type ReactNode } from 'react';
import type { CommissionAgent } from '../../types';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { FormField, Input, Select } from '../ui/Form';
import { AvatarField } from '../ui/AvatarField';
import { useData } from '../../context/DataContext';
import { useCommissionsContext } from '../../context/CommissionsContext';
import {
  limpiarDocumento, limpiarTelefono, mensajeDocumento, mensajeEmail, mensajeTelefono, normalizarDocumento,
} from '../../utils/datosPersona';
import { capitalizeName } from '../../utils/formatters';
import { apiMessage, docTypeAbbreviation, DEFAULT_PAYMENT_MINIMUM } from './commissionRules';

interface Props {
  isOpen: boolean;
  /** El comisionista a editar, o null para crear uno. */
  agent: CommissionAgent | null;
  /** Los cargados, para avisar de un documento repetido antes de enviar (el servidor lo valida igual). */
  knownAgents: CommissionAgent[];
  onClose: () => void;
  onSaved: (message: string) => void;
  onError: (message: string) => void;
}

/** Campos que el servidor puede rechazar con `error.details` y que se pintan junto a su input. */
const FIELD_ERRORS = ['name', 'type', 'docTypeId', 'docNumber', 'status', 'phone', 'email', 'paymentThreshold', 'banco', 'tipoCuenta', 'numeroCuenta'];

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
 * Crear o editar un comisionista (2026-11-29, con el diseño de las altas de cliente, usuario y deudor): el avatar
 * en una fila compacta (`AvatarField`) y los datos en tres grupos —quién es, contacto y pago de comisiones—.
 * Los obligatorios llevan asterisco; ni las etiquetas ni los grupos repiten «opcional». Teléfono y correo los
 * aceptaba el servidor y el formulario nunca los pedía. Un comisionista nace activo: el estado solo se elige al editar.
 */
export function AgentFormModal({ isOpen, agent, knownAgents, onClose, onSaved, onError }: Props) {
  const { data } = useData();
  const { handleCreateAgent, handleUpdateAgent } = useCommissionsContext();
  const docTypes = data.config.documentTypes || [];
  const [form, setForm] = useState<any>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const abbreviation = docTypeAbbreviation(docTypes.find(dt => String(dt.id) === String(form.docTypeId)));

  // Cada vez que se abre, el formulario parte del comisionista elegido o en blanco (sin avatar elegido).
  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    setForm(agent
      ? { ...agent, avatar: agent.avatar || '', docTypeId: String(agent.docTypeId ?? docTypes.find(dt => docTypeAbbreviation(dt) === agent.docType)?.id ?? '') }
      : { status: 'Activo', type: 'Comisionista', avatar: '', docTypeId: String(docTypes[0]?.id ?? ''), paymentThreshold: DEFAULT_PAYMENT_MINIMUM });
  }, [isOpen, agent]);

  // Las reglas del número son las de las personas (utils/datosPersona), según la abreviatura del tipo.
  const validateDocNumber = (value: string): string => {
    const number = normalizarDocumento(value);
    if (!number) return 'El número de documento es obligatorio';
    const rule = mensajeDocumento(abbreviation, number);
    if (rule) return rule;
    if (knownAgents.some(a => a.docNumber === number && (!agent || a.id !== agent.id))) return 'Este número de documento ya está registrado';
    return '';
  };
  // Teléfono y correo: vacíos valen; escritos, las reglas de las personas (las mismas del servidor).
  const validateContact = (field: 'phone' | 'email', value: string): string => {
    const v = (value || '').trim();
    if (!v) return '';
    return (field === 'phone' ? mensajeTelefono(v) : mensajeEmail(v)) || '';
  };

  const save = async () => {
    const errs: Record<string, string> = {};
    if (!form.name?.trim()) errs.name = 'El nombre es obligatorio';
    if (!form.docTypeId) errs.docTypeId = 'Seleccione un tipo de documento';
    const docErr = validateDocNumber(form.docNumber || '');
    if (docErr) errs.docNumber = docErr;
    for (const field of ['phone', 'email'] as const) {
      const err = validateContact(field, form[field]);
      if (err) errs[field] = err;
    }
    if (Object.keys(errs).length > 0) { setErrors(errs); return; }

    setSaving(true);
    try {
      // Solo los campos del formulario, no la fila entera (id, acumulado, abreviatura...). Un opcional vacío
      // viaja vacío: al editar, el servidor lo borra (teléfono, correo, categoría y datos bancarios).
      const text = (value: unknown) => String(value ?? '').trim();
      const payload: Record<string, unknown> = {
        name: capitalizeName(text(form.name)),
        type: text(form.type),
        docTypeId: Number(form.docTypeId),
        docNumber: normalizarDocumento(form.docNumber || ''),
        phone: text(form.phone),
        email: text(form.email).toLowerCase(),
        paymentThreshold: form.paymentThreshold === '' || form.paymentThreshold == null ? 0 : Number(form.paymentThreshold),
        banco: text(form.banco),
        tipoCuenta: text(form.tipoCuenta),
        numeroCuenta: text(form.numeroCuenta),
        // El estado solo al editar: uno nuevo nace activo (lo pone el servidor).
        ...(agent ? { status: form.status || 'Activo' } : {}),
        // Sin avatar elegido no se envía: el servidor solo acepta una URL del selector.
        ...(form.avatar ? { avatar: form.avatar } : {}),
      };
      if (agent) await handleUpdateAgent(agent.id, payload);
      else await handleCreateAgent(payload);
      onSaved(agent ? 'Comisionista actualizado correctamente' : 'Comisionista registrado correctamente');
      onClose();
    } catch (err: any) {
      // Un error con campo (`error.details`) se pinta junto a su input; el resto, en el aviso.
      const details: Array<{ field: string; message: string }> = err?.response?.data?.error?.details || [];
      const byField: Record<string, string> = {};
      for (const d of details) if (FIELD_ERRORS.includes(d.field)) byField[d.field] = d.message;
      if (Object.keys(byField).length > 0) setErrors(byField);
      else onError(apiMessage(err, 'No se pudo guardar el comisionista. Revisa la conexión e inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  };

  const set = (field: string, value: unknown) => setForm((prev: any) => ({ ...prev, [field]: value }));
  const clearError = (field: string) => { if (errors[field]) setErrors(prev => ({ ...prev, [field]: '' })); };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={agent ? 'Editar comisionista' : 'Nuevo comisionista'}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button onClick={save} disabled={saving}>
            {saving ? 'Guardando...' : agent ? 'Guardar cambios' : 'Registrar comisionista'}
          </Button>
        </>
      }
    >
      <form onSubmit={e => { e.preventDefault(); save(); }} className="space-y-4">
        {/* Mientras guarda, los campos se bloquean: lo escrito ahí no iría en el guardado. */}
        <fieldset disabled={saving} className="min-w-0 space-y-4">
          <AvatarField
            value={form.avatar || ''}
            onChange={avatar => set('avatar', avatar)}
            initial={form.name}
            hint="Lo identifica en el directorio y en los pagos."
            disabled={saving}
          />

          <div className="border-t border-gray-border pt-4">
            <Group title="Quién es">
              <FormField label="Nombre o razón social" error={errors.name} required className="sm:col-span-2">
                <Input value={form.name || ''} placeholder="Juan Asesor o Agencia Viajes Plus" error={errors.name} maxLength={160}
                  onChange={e => { set('name', e.target.value); clearError('name'); }} />
              </FormField>
              <FormField label="Tipo de documento" error={errors.docTypeId} required>
                <Select value={form.docTypeId || ''} error={errors.docTypeId}
                  onChange={e => { setForm((prev: any) => ({ ...prev, docTypeId: e.target.value, docNumber: '' })); clearError('docTypeId'); clearError('docNumber'); }}
                  options={[{ value: '', label: 'Seleccionar...' }, ...docTypes.map(dt => ({ value: String(dt.id), label: dt.name || docTypeAbbreviation(dt) }))]} />
              </FormField>
              <FormField label="Número de documento" error={errors.docNumber} required>
                <Input value={form.docNumber || ''} maxLength={20} error={errors.docNumber}
                  placeholder={abbreviation.toUpperCase() === 'NIT' ? '900123456' : abbreviation.toUpperCase() === 'PA' ? 'AB1234567' : '1234567890'}
                  onChange={e => { set('docNumber', limpiarDocumento(abbreviation, e.target.value)); clearError('docNumber'); }}
                  onBlur={e => { const err = validateDocNumber(e.target.value); if (err) setErrors(prev => ({ ...prev, docNumber: err })); }} />
              </FormField>
              <FormField label="Categoría" error={errors.type} className={agent ? '' : 'sm:col-span-2'}>
                <Select value={form.type || ''} error={errors.type} onChange={e => { set('type', e.target.value); clearError('type'); }}
                  options={[
                    { value: '', label: 'Seleccionar...' },
                    { value: 'Comisionista', label: 'Comisionista independiente' },
                    { value: 'Agencia Externa', label: 'Agencia de viajes externa' },
                    { value: 'Referido', label: 'Referido / Amigo' },
                    { value: 'Otro', label: 'Otro comisionista' },
                  ]} />
              </FormField>
              {/* El estado solo al editar: uno nuevo nace activo, como un cliente o un deudor. */}
              {agent && (
                <FormField label="Estado" error={errors.status}>
                  <Select value={form.status || 'Activo'} error={errors.status} onChange={e => { set('status', e.target.value); clearError('status'); }}
                    options={[{ value: 'Activo', label: 'Activo, recibe comisiones' }, { value: 'Inactivo', label: 'Inactivo, suspendido' }]} />
                </FormField>
              )}
            </Group>

            <Group title="Contacto">
              <FormField label="Teléfono" error={errors.phone}>
                <Input value={form.phone || ''} placeholder="300 555 6677" maxLength={20} inputMode="tel" error={errors.phone}
                  onChange={e => { set('phone', limpiarTelefono(e.target.value)); clearError('phone'); }}
                  onBlur={e => { const err = validateContact('phone', e.target.value); if (err) setErrors(prev => ({ ...prev, phone: err })); }} />
              </FormField>
              <FormField label="Correo" error={errors.email}>
                <Input type="email" value={form.email || ''} placeholder="correo@ejemplo.com" maxLength={180} error={errors.email}
                  onChange={e => { set('email', e.target.value.replace(/\s/g, '').toLowerCase()); clearError('email'); }}
                  onBlur={e => { const err = validateContact('email', e.target.value); if (err) setErrors(prev => ({ ...prev, email: err })); }} />
              </FormField>
            </Group>

            <Group title="Pago de comisiones">
              <div className="sm:col-span-2">
                <FormField label="Mínimo para retirar" error={errors.paymentThreshold} className="mb-1">
                  <Input type="number" min={0} step={1000} placeholder="50000" error={errors.paymentThreshold}
                    value={form.paymentThreshold ?? ''} onChange={e => { set('paymentThreshold', e.target.value === '' ? '' : Number(e.target.value)); clearError('paymentThreshold'); }} />
                </FormField>
                {/* Lo único que el campo no dice por sí mismo: qué significa. */}
                <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">Se le paga cuando lo que acumula llega a este valor.</p>
              </div>
              <div className="grid grid-cols-1 gap-x-4 sm:col-span-2 sm:grid-cols-3">
                <FormField label="Banco" error={errors.banco}>
                  <Input value={form.banco || ''} placeholder="Bancolombia" maxLength={100} error={errors.banco}
                    onChange={e => { set('banco', e.target.value); clearError('banco'); }} />
                </FormField>
                <FormField label="Tipo de cuenta" error={errors.tipoCuenta}>
                  <Select value={form.tipoCuenta || ''} error={errors.tipoCuenta} onChange={e => { set('tipoCuenta', e.target.value); clearError('tipoCuenta'); }}
                    options={[
                      { value: '', label: 'Seleccionar...' },
                      { value: 'Ahorros', label: 'Cuenta de ahorros' },
                      { value: 'Corriente', label: 'Cuenta corriente' },
                      { value: 'Nequi', label: 'Nequi' },
                      { value: 'Daviplata', label: 'Daviplata' },
                      { value: 'Otro', label: 'Otro' },
                    ]} />
                </FormField>
                <FormField label="Número de cuenta" error={errors.numeroCuenta}>
                  <Input value={form.numeroCuenta || ''} placeholder="1234567890" maxLength={20} inputMode="numeric" error={errors.numeroCuenta}
                    onChange={e => { set('numeroCuenta', e.target.value.replace(/\D/g, '')); clearError('numeroCuenta'); }} />
                </FormField>
              </div>
            </Group>
          </div>
        </fieldset>
        {/* Enter en un campo guarda, igual que el botón del pie. */}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}
