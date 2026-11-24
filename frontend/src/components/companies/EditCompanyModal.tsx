import { useState } from 'react';
import { CreditCard, Link2, Mail, Upload } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Input, FormField } from '../ui/Form';
import { SelectorDeColores } from '../empresa/SelectorDeColores';
import * as api from '../../api';
import type { Empresa } from '../../api';
import { CompanyMark, DEFAULT_COLORS } from './companyBrand';

/** Los campos que pintan su propio error de 422; el resto va al aviso general. */
const FIELD_ERRORS = ['nombre', 'limiteUsuarios', 'nombrePlan', 'precioPlan', 'emailRemitente', 'emailNombre'];

/**
 * Editar la ficha de una agencia: marca, logo, plan y remitente. El identificador
 * no se toca. Suspender, reactivar y entrar como la agencia viven en su panel.
 * `company` es la ficha completa (con `uso`), para avisar de un límite por debajo
 * de los usuarios activos.
 */
export function EditCompanyModal({ company, onClose, onSaved }: { company: Empresa; onClose: (changed: boolean) => void; onSaved: () => void }) {
  const [name, setName] = useState(company.nombre);
  const [colors, setColors] = useState({
    primario: company.colorPrimario || DEFAULT_COLORS.primario,
    acento: company.colorAcento || DEFAULT_COLORS.acento,
    realce: company.colorRealce || DEFAULT_COLORS.realce,
  });
  const [userLimit, setUserLimit] = useState(company.limiteUsuarios != null ? String(company.limiteUsuarios) : '');
  const [planName, setPlanName] = useState(company.nombrePlan ?? '');
  const [planPrice, setPlanPrice] = useState(company.precioPlan != null ? String(company.precioPlan) : '');
  const [senderEmail, setSenderEmail] = useState(company.emailRemitente ?? '');
  const [senderName, setSenderName] = useState(company.emailNombre ?? '');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [logo, setLogo] = useState(company.logoUrl);
  // El logo se guarda en el servidor al subirlo: al cerrar sin guardar, la lista y el panel se releen igual.
  const [logoChanged, setLogoChanged] = useState(false);
  const close = () => onClose(logoChanged);
  const [error, setError] = useState('');
  // Los 422 de guardar, por campo (spec 033): `error.details` del servidor, junto a cada input.
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  // Un límite por debajo de los activos no los saca, pero frena altas y reactivaciones (spec 033): se avisa, no se impide.
  const limitBelowActive = userLimit.trim() !== '' && company.uso != null && Number(userLimit) < company.uso.usuariosActivos;

  const uploadLogo = async (file: File) => {
    setUploading(true); setError('');
    try {
      const updated = await api.uploadCompanyLogo(company.id, file);
      setLogo(updated.logoUrl);
      setLogoChanged(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo subir el logo');
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    setSaving(true); setError(''); setFieldErrors({});
    try {
      await api.updateCompany(company.id, {
        nombre: name.trim(),
        colorPrimario: colors.primario,
        colorAcento: colors.acento,
        colorRealce: colors.realce,
        limiteUsuarios: userLimit.trim() === '' ? null : Number(userLimit),
        nombrePlan: planName.trim() === '' ? null : planName.trim(),
        precioPlan: planPrice.trim() === '' ? null : Number(planPrice),
        emailRemitente: senderEmail.trim() === '' ? null : senderEmail.trim(),
        emailNombre: senderName.trim() === '' ? null : senderName.trim(),
      });
      onSaved();
    } catch (e: any) {
      const reply = e.response?.data?.error;
      const details: Array<{ field: string; message: string }> = Array.isArray(reply?.details) ? reply.details : [];
      setFieldErrors(Object.fromEntries(details.filter(d => FIELD_ERRORS.includes(d.field)).map(d => [d.field, d.message])));
      const loose = details.filter(d => !FIELD_ERRORS.includes(d.field)).map(d => d.message);
      setError(details.length ? loose.join('. ') : reply?.message || e.message || 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={close}
      title={`Editar ${company.nombre}`}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={close} disabled={saving}>Cancelar</Button>
          <Button onClick={save} disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</Button>
        </>
      }
    >
      <div className="space-y-6">
        <div className="flex items-center gap-4 rounded-2xl border border-slate-200 p-4 dark:border-slate-700" style={{ backgroundColor: `${colors.primario}0d` }}>
          <CompanyMark company={{ nombre: name, logoUrl: logo, colorPrimario: colors.primario }} size={64} />
          <div className="min-w-0 flex-1">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 hover:border-slate-300 focus-within:outline focus-within:outline-2 focus-within:outline-highlight dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
              <Upload size={15} aria-hidden="true" />
              {uploading ? 'Subiendo…' : logo ? 'Cambiar el logo' : 'Subir un logo'}
              <input type="file" accept=".png,.jpg,.jpeg" className="sr-only" onChange={e => { const f = e.target.files?.[0]; if (f) uploadLogo(f); e.target.value = ''; }} />
            </label>
            <p className="mt-1 text-xs text-accent">PNG o JPG, hasta 2 MB.</p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Nombre de la agencia" error={fieldErrors.nombre} className="mb-0">
            <Input value={name} onChange={e => setName(e.target.value)} />
          </FormField>
          {/* Se muestra y no se edita: es por donde entra la agencia; cambiarlo rompería sus enlaces. */}
          <FormField label={<span className="flex items-center gap-1.5"><Link2 size={13} aria-hidden="true" /> Dirección web</span>} className="mb-0">
            <div className="flex h-full items-center rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-sm font-medium text-primary dark:border-slate-700 dark:bg-slate-800/40 dark:text-white">/{company.slug}</div>
          </FormField>
        </div>

        <SelectorDeColores colores={colors} onChange={(key, value) => setColors(c => ({ ...c, [key]: value }))} />

        {/* Libre, sin catálogo: cada agencia puede tener un trato propio. Vacío en el límite es sin tope. */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-700 dark:bg-slate-800/40">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-accent"><CreditCard size={13} aria-hidden="true" /> Plan y licenciamiento</h3>
          <div className="mt-3 grid gap-4 sm:grid-cols-3">
            <FormField label="Límite de usuarios" error={fieldErrors.limiteUsuarios} className="mb-0">
              <Input type="number" min={1} value={userLimit} onChange={e => setUserLimit(e.target.value)} placeholder="Sin límite" />
            </FormField>
            <FormField label="Nombre del plan" error={fieldErrors.nombrePlan} className="mb-0">
              <Input value={planName} onChange={e => setPlanName(e.target.value)} placeholder="Plan Base" />
            </FormField>
            <FormField label="Precio" error={fieldErrors.precioPlan} className="mb-0">
              <Input type="number" min={0} value={planPrice} onChange={e => setPlanPrice(e.target.value)} placeholder="300000" />
            </FormField>
          </div>
          {limitBelowActive && (
            <p className="mt-3 text-xs font-medium text-amber-700 dark:text-amber-400">
              La agencia tiene {company.uso?.usuariosActivos} usuarios activos: con este límite no podrá crear ni reactivar usuarios hasta
              que tenga menos de {userLimit} activos. Los que ya están siguen funcionando.
            </p>
          )}
        </div>

        {/* El dominio hay que verificarlo aparte en Resend; esto solo guarda el remitente. */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-700 dark:bg-slate-800/40">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-accent"><Mail size={13} aria-hidden="true" /> Correo con el que le escribe a sus clientes</h3>
          <p className="mt-0.5 text-xs text-accent">
            El dominio de este correo debe estar verificado en Resend antes de guardarlo aquí, o los correos de la agencia saldrán sin
            autenticar. Vacío usa el remitente genérico del sistema.
          </p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <FormField label="Correo remitente" error={fieldErrors.emailRemitente} className="mb-0">
              <Input type="email" value={senderEmail} onChange={e => setSenderEmail(e.target.value)} placeholder="reservas@viajessol.com" />
            </FormField>
            <FormField label="Nombre del remitente" error={fieldErrors.emailNombre} className="mb-0">
              <Input value={senderName} onChange={e => setSenderName(e.target.value)} placeholder={name || 'Viajes Sol'} />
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
