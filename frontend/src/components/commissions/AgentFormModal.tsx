import { useEffect, useState } from 'react';
import { User, CreditCard } from 'lucide-react';
import type { CommissionAgent } from '../../types';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { FormField, Input, Select } from '../ui/Form';
import AvatarPicker, { AVATARS } from '../ui/AvatarPicker';
import { useData } from '../../context/DataContext';
import { useCommissionsContext } from '../../context/CommissionsContext';
import { limpiarDocumento, mensajeDocumento, normalizarDocumento } from '../../utils/datosPersona';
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
const FIELD_ERRORS = ['name', 'docTypeId', 'docNumber', 'phone', 'email', 'paymentThreshold'];
const FIELD_CLASS = 'h-12 rounded-xl bg-white dark:bg-slate-900 focus:bg-gray-50 dark:focus:bg-slate-800 transition-colors';

/** Crear o editar un comisionista: datos, documento, mínimo para retirar y datos bancarios. */
export function AgentFormModal({ isOpen, agent, knownAgents, onClose, onSaved, onError }: Props) {
  const { data } = useData();
  const { handleCreateAgent, handleUpdateAgent } = useCommissionsContext();
  const docTypes = data.config.documentTypes || [];
  const [form, setForm] = useState<any>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const abbreviation = docTypeAbbreviation(docTypes.find(dt => String(dt.id) === String(form.docTypeId)));

  // Cada vez que se abre, el formulario parte del comisionista elegido o en blanco.
  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    setForm(agent
      ? { ...agent, docTypeId: String(agent.docTypeId ?? docTypes.find(dt => docTypeAbbreviation(dt) === agent.docType)?.id ?? '') }
      : { status: 'Activo', type: 'Comisionista', avatar: AVATARS[0], docTypeId: String(docTypes[0]?.id ?? ''), paymentThreshold: DEFAULT_PAYMENT_MINIMUM });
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

  const save = async () => {
    const errs: Record<string, string> = {};
    if (!form.name) errs.name = 'El nombre es obligatorio';
    if (!form.docTypeId) errs.docTypeId = 'Seleccione un tipo de documento';
    const docErr = validateDocNumber(form.docNumber || '');
    if (docErr) errs.docNumber = docErr;
    if (Object.keys(errs).length > 0) { setErrors(errs); return; }

    setSaving(true);
    try {
      const { docTypeId, ...rest } = form;
      const payload = { ...rest, name: capitalizeName(form.name), docTypeId: Number(docTypeId), docNumber: normalizarDocumento(form.docNumber || '') };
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
    <Modal isOpen={isOpen} onClose={onClose} title={agent ? 'Editar comisionista' : 'Nuevo comisionista'} size="xl">
      <div className="flex min-h-[500px] flex-col md:flex-row">
        <div className="w-full border-b border-gray-100 bg-gray-50/50 p-6 md:w-1/3 md:border-b-0 md:border-r md:p-8 dark:border-slate-700/50 dark:bg-slate-800/30">
          <AvatarPicker value={form.avatar || AVATARS[0]} onChange={avatar => set('avatar', avatar)} />
          <p className="mt-6 rounded-xl border border-gray-100 bg-[#ffffff] p-4 text-center text-sm text-gray-500 dark:border-slate-700/50 dark:bg-slate-800">
            El avatar identifica al comisionista en el directorio y en los pagos.
          </p>
        </div>

        <div className="flex w-full flex-col p-6 md:w-2/3 md:p-8">
          <div className="flex-1 space-y-6">
            <div className="flex items-center gap-4 rounded-2xl border border-primary/10 bg-primary/5 p-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-white"><User size={24} aria-hidden="true" /></div>
              <div>
                <h4 className="font-bold text-primary">Información general</h4>
                <p className="text-xs text-gray-500 dark:text-slate-400">Completa los datos básicos para el seguimiento de comisiones.</p>
              </div>
            </div>

            <FormField label="Nombre completo / Razón social" error={errors.name}>
              <Input className={FIELD_CLASS} value={form.name || ''} placeholder="Ej. Juan Asesor o Agencia Viajes Plus" error={errors.name}
                onChange={e => { set('name', e.target.value); clearError('name'); }} />
            </FormField>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <FormField label="Categoría de comisionista">
                <Select className={FIELD_CLASS} value={form.type || ''} onChange={e => set('type', e.target.value)}
                  options={[
                    { value: '', label: 'Seleccione un tipo' },
                    { value: 'Comisionista', label: 'Comisionista independiente' },
                    { value: 'Agencia Externa', label: 'Agencia de viajes externa' },
                    { value: 'Referido', label: 'Referido / Amigo' },
                    { value: 'Otro', label: 'Otro comisionista' },
                  ]} />
              </FormField>
              <FormField label="Mínimo para retirar" error={errors.paymentThreshold}>
                <Input className={FIELD_CLASS} type="number" min={0} step={1000} placeholder="50000" error={errors.paymentThreshold}
                  value={form.paymentThreshold ?? ''} onChange={e => set('paymentThreshold', e.target.value === '' ? '' : Number(e.target.value))} />
              </FormField>
              <FormField label="Estado de la cuenta">
                <Select className={FIELD_CLASS} value={form.status || 'Activo'} onChange={e => set('status', e.target.value)}
                  options={[{ value: 'Activo', label: 'Activo - Recibe comisiones' }, { value: 'Inactivo', label: 'Inactivo - Suspendido' }]} />
              </FormField>
            </div>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <FormField label="Tipo de documento" error={errors.docTypeId}>
                <Select className={FIELD_CLASS} value={form.docTypeId || ''} error={errors.docTypeId}
                  onChange={e => { setForm((prev: any) => ({ ...prev, docTypeId: e.target.value, docNumber: '' })); clearError('docTypeId'); clearError('docNumber'); }}
                  options={[{ value: '', label: 'Seleccione' }, ...docTypes.map(dt => ({ value: String(dt.id), label: dt.name || docTypeAbbreviation(dt) }))]} />
              </FormField>
              <FormField label="Número de identificación" error={errors.docNumber}>
                <Input className={FIELD_CLASS} value={form.docNumber || ''} maxLength={20} error={errors.docNumber}
                  placeholder={abbreviation.toUpperCase() === 'NIT' ? 'Ej. 900123456' : abbreviation.toUpperCase() === 'PA' ? 'Ej. AB1234567' : 'Ej. 1234567890'}
                  onChange={e => { set('docNumber', limpiarDocumento(abbreviation, e.target.value)); clearError('docNumber'); }}
                  onBlur={e => { const err = validateDocNumber(e.target.value); if (err) setErrors(prev => ({ ...prev, docNumber: err })); }} />
              </FormField>
            </div>

            <div className="flex items-center gap-4 rounded-2xl border border-emerald-500/10 bg-emerald-500/5 p-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-600 text-white"><CreditCard size={24} aria-hidden="true" /></div>
              <div>
                <h4 className="font-bold text-emerald-700 dark:text-emerald-400">Datos bancarios</h4>
                <p className="text-xs text-gray-500 dark:text-slate-400">Información de cuenta para pagos de comisiones.</p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              <FormField label="Banco">
                <Input className={FIELD_CLASS} value={form.banco || ''} placeholder="Ej. Bancolombia" onChange={e => set('banco', e.target.value)} />
              </FormField>
              <FormField label="Tipo de cuenta">
                <Select className={FIELD_CLASS} value={form.tipoCuenta || ''} onChange={e => set('tipoCuenta', e.target.value)}
                  options={[
                    { value: '', label: 'Seleccione' },
                    { value: 'Ahorros', label: 'Cuenta de ahorros' },
                    { value: 'Corriente', label: 'Cuenta corriente' },
                    { value: 'Nequi', label: 'Nequi' },
                    { value: 'Daviplata', label: 'Daviplata' },
                    { value: 'Otro', label: 'Otro' },
                  ]} />
              </FormField>
              <FormField label="Número de cuenta">
                <Input className={FIELD_CLASS} value={form.numeroCuenta || ''} placeholder="Ej. 1234567890" maxLength={20}
                  onChange={e => set('numeroCuenta', e.target.value.replace(/\D/g, ''))} />
              </FormField>
            </div>
          </div>

          <div className="mt-4 flex justify-end gap-4 border-t border-gray-100 pt-8 dark:border-slate-800">
            <Button variant="outline" onClick={onClose} disabled={saving} className="h-12 rounded-xl px-8 font-bold">Cancelar</Button>
            <Button onClick={save} disabled={saving} className="h-12 rounded-xl px-10 font-bold">
              {saving ? 'Guardando...' : agent ? 'Guardar cambios' : 'Registrar comisionista'}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
