import { useEffect, useRef, useState } from 'react';
import { Link2, Upload } from 'lucide-react';
import { Input, FormField, CurrencyInput } from '../ui/Form';
import { SectionHeading } from '../ui/SectionHeading';
import { BrandColorPicker } from '../empresa/BrandColorPicker';
import * as api from '../../api';
import type { Empresa } from '../../api';
import { CompanyMark, DEFAULT_COLORS } from './companyBrand';

/** Los campos que pintan su propio error de 422; el resto va al aviso general. */
const FIELD_ERRORS = ['nombre', 'limiteUsuarios', 'nombrePlan', 'precioPlan', 'emailRemitente', 'emailNombre'];

function initialValues(company: Empresa) {
  return {
    name: company.nombre,
    colors: {
      primario: company.colorPrimario || DEFAULT_COLORS.primario,
      acento: company.colorAcento || DEFAULT_COLORS.acento,
      realce: company.colorRealce || DEFAULT_COLORS.realce,
    },
    userLimit: company.limiteUsuarios != null ? String(company.limiteUsuarios) : '',
    planName: company.nombrePlan ?? '',
    planPrice: company.precioPlan != null ? String(company.precioPlan) : '',
    senderEmail: company.emailRemitente ?? '',
    senderName: company.emailNombre ?? '',
  };
}

type CompanyValues = ReturnType<typeof initialValues>;

/**
 * El estado y el guardado de la ficha de una agencia (marca, logo, plan y remitente), editada en su panel
 * (`CompanyPanel`, 2026-11-27; antes era `EditCompanyModal`). El identificador no se toca.
 *
 * Igual que `useUserForm`: cada vez que se vuelve a empezar (`resetKey`: entrar o salir de editar) es una edición
 * nueva, y desmontar también la termina. Un guardado o una subida de logo de una edición anterior que acaba después
 * no toca la actual; si falló lo avisa con `onStaleError`.
 * El logo se guarda en el servidor al subirlo, no con «Guardar»: en cuanto termina se avisa con `onServerChange`, para
 * que la lista lo muestre aunque luego se salga por donde sea (también al pulsar otra agencia). Lo mismo con un
 * guardado de una edición anterior que termina bien.
 */
export function useCompanyForm({ company, resetKey, onStaleError, onServerChange }: {
  company: Empresa;
  resetKey: unknown;
  onStaleError?: (message: string) => void;
  onServerChange?: () => void;
}) {
  const [values, setValues] = useState<CompanyValues>(() => initialValues(company));
  const initial = useRef(values);
  const [logo, setLogo] = useState(company.logoUrl);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  // Los 422 de guardar, por campo (spec 033): `error.details` del servidor, junto a cada input.
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const session = useRef(0);

  useEffect(() => {
    const data = initialValues(company);
    session.current += 1;
    initial.current = data;
    setValues(data);
    setLogo(company.logoUrl);
    setSaving(false);
    setUploading(false);
    setError('');
    setFieldErrors({});
    // La ficha se relee tras guardar: por su id, para no borrar lo que se está escribiendo.
  }, [company.id, resetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // La ficha de la agencia cambió (terminó un guardado de una edición ya dejada) y aquí no se ha tocado nada: se parte de ella.
  // Si no, la edición nueva enseñaría los datos viejos y al guardarla pisaría lo que se acaba de guardar.
  const sourceKey = JSON.stringify(initialValues(company));
  const untouched = JSON.stringify(values) === JSON.stringify(initial.current);
  useEffect(() => {
    if (!untouched || sourceKey === JSON.stringify(initial.current)) return;
    const data = initialValues(company);
    initial.current = data;
    setValues(data);
  }, [sourceKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { session.current += 1; }, []);

  const set = <K extends keyof CompanyValues>(key: K, value: CompanyValues[K]) => setValues(v => ({ ...v, [key]: value }));
  const isDirty = JSON.stringify(values) !== JSON.stringify(initial.current);
  const busy = saving || uploading;

  const uploadLogo = async (file: File) => {
    const mySession = session.current;
    setUploading(true); setError('');
    try {
      const updated = await api.uploadCompanyLogo(company.id, file);
      onServerChange?.();
      if (mySession !== session.current) return;
      setLogo(updated.logoUrl);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'No se pudo subir el logo';
      if (mySession !== session.current) { onStaleError?.(message); return; }
      setError(message);
    } finally {
      if (mySession === session.current) setUploading(false);
    }
  };

  /** Guarda. Devuelve `true` si se guardó en esta misma edición. */
  const submit = async (): Promise<boolean> => {
    const mySession = session.current;
    setSaving(true); setError(''); setFieldErrors({});
    try {
      await api.updateCompany(company.id, {
        nombre: values.name.trim(),
        colorPrimario: values.colors.primario,
        colorAcento: values.colors.acento,
        colorRealce: values.colors.realce,
        limiteUsuarios: values.userLimit.trim() === '' ? null : Number(values.userLimit),
        nombrePlan: values.planName.trim() === '' ? null : values.planName.trim(),
        precioPlan: values.planPrice.trim() === '' ? null : Number(values.planPrice),
        emailRemitente: values.senderEmail.trim() === '' ? null : values.senderEmail.trim(),
        emailNombre: values.senderName.trim() === '' ? null : values.senderName.trim(),
      });
      if (mySession !== session.current) { onServerChange?.(); return false; }
      return true;
    } catch (e: any) {
      const reply = e.response?.data?.error;
      const details: Array<{ field: string; message: string }> = Array.isArray(reply?.details) ? reply.details : [];
      if (mySession !== session.current) {
        onStaleError?.(details.length ? details.map(d => d.message).join('. ') : reply?.message || e.message || 'No se pudo guardar');
        return false;
      }
      setFieldErrors(Object.fromEntries(details.filter(d => FIELD_ERRORS.includes(d.field)).map(d => [d.field, d.message])));
      const loose = details.filter(d => !FIELD_ERRORS.includes(d.field)).map(d => d.message);
      setError(details.length ? loose.join('. ') : reply?.message || e.message || 'No se pudo guardar');
      return false;
    } finally {
      if (mySession === session.current) setSaving(false);
    }
  };

  return { values, set, logo, saving, uploading, busy, error, fieldErrors, isDirty, uploadLogo, submit };
}

export type CompanyFormState = ReturnType<typeof useCompanyForm>;

/** Los campos de la ficha de una agencia, en el panel. `company` es la ficha completa (con `uso`). */
export function CompanyFields({ form, company }: { form: CompanyFormState; company: Empresa }) {
  const { values, set, logo, uploading, busy, error, fieldErrors } = form;
  // Un límite por debajo de los activos no los saca, pero frena altas y reactivaciones (spec 033): se avisa, no se impide.
  const limitBelowActive = values.userLimit.trim() !== '' && company.uso != null && Number(values.userLimit) < company.uso.usuariosActivos;

  return (
    // Bloqueado mientras guarda o sube el logo: lo que se escribiera ahí no iría en ese guardado.
    <fieldset disabled={busy} className="min-w-0 divide-y divide-gray-border dark:divide-slate-800 [&>*]:py-5 [&>*:first-child]:pt-0">
      {/* Lo que identifica a la agencia junto: logo, nombre, dirección y colores (2026-11-27). */}
      <section>
        <SectionHeading as="h4">Identidad</SectionHeading>
        <div className="mb-4 flex items-center gap-3">
          <CompanyMark company={{ nombre: values.name, logoUrl: logo, colorPrimario: values.colors.primario }} size={48} />
          <div className="min-w-0">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-gray-border px-3 py-1.5 text-sm font-semibold text-gray-700 hover:bg-gray-100 focus-within:outline focus-within:outline-2 focus-within:outline-highlight dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
              <Upload size={14} aria-hidden="true" />
              {uploading ? 'Subiendo…' : logo ? 'Cambiar el logo' : 'Subir un logo'}
              <input type="file" accept=".png,.jpg,.jpeg" className="sr-only" onChange={e => { const f = e.target.files?.[0]; if (f) form.uploadLogo(f); e.target.value = ''; }} />
            </label>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">PNG o JPG, hasta 2 MB. Se guarda al subirlo.</p>
          </div>
        </div>
        <FormField label="Nombre de la agencia" error={fieldErrors.nombre} className="mb-2">
          <Input value={values.name} onChange={e => set('name', e.target.value)} />
        </FormField>
        {/* Se muestra y no se edita: es por donde entra la agencia; cambiarlo rompería sus enlaces. Texto, no un campo
            desactivado: no hay nada que escribir. */}
        <p className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
          <Link2 size={13} aria-hidden="true" />
          <span>Dirección web <span className="font-semibold text-[var(--color-text-main)]">/{company.slug}</span> · no se cambia: rompería sus enlaces</span>
        </p>
      </section>

      <BrandColorPicker
        colors={values.colors}
        onChange={(key, value) => set('colors', { ...values.colors, [key]: value })}
        preview={{ name: values.name, logoUrl: logo }}
      />

      {/* Libre, sin catálogo: cada agencia puede tener un trato propio. Vacío en el límite es sin tope. */}
      <section>
        <SectionHeading as="h4">Plan y licenciamiento</SectionHeading>
        <FormField label="Nombre del plan" error={fieldErrors.nombrePlan}>
          <Input value={values.planName} onChange={e => set('planName', e.target.value)} placeholder="Plan Base" />
        </FormField>
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          <div>
            <FormField label="Límite de usuarios" error={fieldErrors.limiteUsuarios} className="mb-1">
              <Input type="number" min={1} value={values.userLimit} onChange={e => set('userLimit', e.target.value)} placeholder="Sin límite" />
            </FormField>
            {/* El uso se oculta al editar: aquí se ve lo que hace falta para elegir el límite. */}
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {company.uso ? `${company.uso.usuariosActivos} ${company.uso.usuariosActivos === 1 ? 'activo' : 'activos'} hoy · ` : ''}vacío, sin límite
            </p>
          </div>
          <FormField label="Precio" error={fieldErrors.precioPlan} className="mb-0">
            <CurrencyInput value={values.planPrice} onChange={value => set('planPrice', value)} placeholder="$ 300.000" />
          </FormField>
        </div>
        {limitBelowActive && (
          <p className="mt-3 text-xs font-medium text-amber-700 dark:text-amber-400">
            La agencia tiene {company.uso?.usuariosActivos} usuarios activos: con este límite no podrá crear ni reactivar usuarios hasta
            que tenga menos de {values.userLimit} activos. Los que ya están siguen funcionando.
          </p>
        )}
      </section>

      {/* El dominio hay que verificarlo aparte en Resend; esto solo guarda el remitente. */}
      <section>
        <SectionHeading
          as="h4"
          description="Vacío usa el remitente del sistema. El dominio debe estar verificado en Resend antes de guardarlo, o los correos saldrán sin autenticar."
        >
          Correo a sus clientes
        </SectionHeading>
        <FormField label="Correo remitente" error={fieldErrors.emailRemitente}>
          <Input type="email" value={values.senderEmail} onChange={e => set('senderEmail', e.target.value)} placeholder="reservas@viajessol.com" />
        </FormField>
        <FormField label="Nombre del remitente" error={fieldErrors.emailNombre} className="mb-0">
          <Input value={values.senderName} onChange={e => set('senderName', e.target.value)} placeholder={values.name || 'Viajes Sol'} />
        </FormField>
      </section>

      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">{error}</p>
      )}
    </fieldset>
  );
}
