import { useState } from 'react';
import { Link2, UserPlus } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Input, FormField } from '../ui/Form';
import { BrandColorPicker } from '../empresa/BrandColorPicker';
import * as api from '../../api';
import { AYUDA_CONTRASENA, mensajeContrasena } from '../../utils/contrasena';
import { CompanyMark, DEFAULT_COLORS, toSlug } from './companyBrand';

/** El alta: la agencia y quien va a entrar en ella, de una vez. */
export function CreateCompanyModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [colors, setColors] = useState(DEFAULT_COLORS);
  const [admin, setAdmin] = useState({ firstName: '', lastName: '', email: '', password: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const effectiveSlug = slugTouched ? slug : toSlug(name);

  // Mismos mínimos que el servidor (companies.schema.js), para no habilitar un botón que va a fallar.
  const complete =
    name.trim().length >= 2 && effectiveSlug.length >= 3 &&
    admin.firstName.trim().length >= 2 && admin.lastName.trim().length >= 2 &&
    Boolean(admin.email.trim()) && Boolean(admin.password) && !mensajeContrasena(admin.password);

  const save = async () => {
    setSaving(true); setError('');
    try {
      await api.createCompany({
        nombre: name.trim(),
        slug: effectiveSlug,
        colorPrimario: colors.primario,
        colorAcento: colors.acento,
        colorRealce: colors.realce,
        admin,
      });
      onCreated();
    } catch (e: any) {
      setError(e.response?.data?.error?.message || e.message || 'No se pudo dar de alta la agencia');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Nueva agencia"
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button onClick={save} disabled={saving || !complete}>{saving ? 'Creando…' : 'Crear la agencia'}</Button>
        </>
      }
    >
      <div className="space-y-6">
        {/* Vista previa en vivo: la fila que esta agencia va a tener en la lista. */}
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 p-3 dark:border-slate-700" style={{ backgroundColor: `${colors.primario}0d` }}>
          <CompanyMark company={{ nombre: name || 'Nueva agencia', logoUrl: null, colorPrimario: colors.primario }} size={48} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-heading font-semibold text-primary dark:text-white">{name || 'Nombre de la agencia'}</p>
            <p className="truncate text-xs text-accent">/{effectiveSlug || 'direccion-web'}</p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Nombre de la agencia">
            <Input value={name} onChange={e => setName(e.target.value)} placeholder="Viajes Sol" />
          </FormField>
          <FormField label={<span className="flex items-center gap-1.5"><Link2 size={13} aria-hidden="true" /> Dirección web</span>}>
            {/* Se propone desde el nombre, que es lo que casi siempre se quiere, y se puede corregir. */}
            <div className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 dark:border-slate-700">
              <span className="text-sm text-accent">/</span>
              <input
                value={effectiveSlug}
                aria-label="Dirección web"
                onChange={e => { setSlugTouched(true); setSlug(toSlug(e.target.value)); }}
                placeholder="viajes-sol"
                className="w-full rounded bg-transparent py-2 text-sm text-primary outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-white"
              />
            </div>
          </FormField>
        </div>

        <BrandColorPicker colors={colors} onChange={(key, value) => setColors(c => ({ ...c, [key]: value }))} preview={{ name: name || 'Nueva agencia' }} />

        <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-700 dark:bg-slate-800/40">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-primary dark:text-white">
            <UserPlus size={15} aria-hidden="true" /> Quién va a entrar
          </h3>
          <p className="mt-0.5 text-xs text-accent">Se crea como administradora de la agencia. Podrá dar de alta al resto del equipo.</p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <FormField label="Nombre" className="mb-0">
              <Input value={admin.firstName} onChange={e => setAdmin(a => ({ ...a, firstName: e.target.value }))} />
            </FormField>
            <FormField label="Apellidos" className="mb-0">
              <Input value={admin.lastName} onChange={e => setAdmin(a => ({ ...a, lastName: e.target.value }))} />
            </FormField>
            <FormField label="Correo" className="mb-0">
              <Input type="email" value={admin.email} onChange={e => setAdmin(a => ({ ...a, email: e.target.value }))} />
            </FormField>
            <FormField label="Contraseña" className="mb-0">
              <Input type="password" value={admin.password} onChange={e => setAdmin(a => ({ ...a, password: e.target.value }))} />
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{AYUDA_CONTRASENA}</p>
            </FormField>
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-600 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">{error}</p>
        )}
      </div>
    </Modal>
  );
}
