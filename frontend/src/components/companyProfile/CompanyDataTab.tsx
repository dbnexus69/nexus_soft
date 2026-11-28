import { Globe, Hash, Loader2, Mail, MapPin, Phone, Upload } from 'lucide-react';
import type { PerfilEmpresa } from '../../api';
import { Card, CardBody } from '../ui/Card';
import { SectionHeading } from '../ui/SectionHeading';
import { FormField, Input } from '../ui/Form';
import { CONTACT_FIELDS, type ProfileForm } from './profileForm';

interface Props {
  profile: PerfilEmpresa;
  form: ProfileForm;
  errors: Record<string, string>;
  editable: boolean;
  set: <K extends keyof ProfileForm>(field: K, value: ProfileForm[K]) => void;
  uploadingLogo: boolean;
  onUploadLogo: (file: File) => void;
}

const COLOR_NAMES: Record<keyof ProfileForm['colores'], string> = { primario: 'Principal', acento: 'Acento', realce: 'Realce' };

/** El logo, o la inicial sobre el color principal si aún no hay logo. */
function Logo({ profile, color, size }: { profile: PerfilEmpresa; color: string; size: number }) {
  const name = profile.nombreComercial || profile.nombre;
  return profile.logoUrl ? (
    <img src={profile.logoUrl} alt={`Logo de ${name}`} style={{ height: size }} className="w-auto max-w-[160px] object-contain" />
  ) : (
    <div style={{ width: size, height: size, backgroundColor: color }} className="flex shrink-0 items-center justify-center rounded-xl text-xl font-bold text-white" aria-hidden="true">
      {name.charAt(0).toUpperCase()}
    </div>
  );
}

/** Una sección de ajustes: su título y para qué sirve a la izquierda (arriba en pantallas estrechas) y los campos a la derecha. */
function SettingsRow({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-x-10 gap-y-4 lg:grid-cols-[minmax(12rem,18rem)_minmax(0,1fr)]">
      <div>
        <SectionHeading as="h3" description={description} className="!mb-0">{title}</SectionHeading>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/**
 * «Datos de la agencia»: identidad (logo y nombre comercial) y contacto. Quien puede editar edita aquí mismo; quien
 * no, ve la ficha en solo lectura, que sí muestra los colores de la marca. Los colores se editan en la pestaña Voucher.
 */
export function CompanyDataTab({ profile, form, errors, editable, set, uploadingLogo, onUploadLogo }: Props) {
  if (!editable) {
    const contact = [
      { Icon: Hash, label: 'NIT', value: profile.nit },
      { Icon: MapPin, label: 'Dirección', value: profile.direccion },
      { Icon: Phone, label: 'Teléfono', value: profile.telefono },
      { Icon: Mail, label: 'Correo de contacto', value: profile.emailContacto },
      { Icon: Globe, label: 'Sitio web', value: profile.sitioWeb },
    ];
    return (
      <Card className="overflow-hidden">
        {/* La franja con los tres colores de la marca. */}
        <div className="flex h-2" aria-hidden="true">
          {(Object.keys(form.colores) as Array<keyof ProfileForm['colores']>).map(k => <span key={k} className="flex-1" style={{ backgroundColor: form.colores[k] }} />)}
        </div>
        <CardBody className="space-y-6">
          <div className="flex items-center gap-4">
            <Logo profile={profile} color={form.colores.primario} size={64} />
            <div className="min-w-0">
              <p className="truncate text-xl font-bold text-primary dark:text-white">{profile.nombreComercial || profile.nombre}</p>
              {profile.nombreComercial && profile.nombreComercial !== profile.nombre && <p className="text-sm text-gray-500 dark:text-slate-400">{profile.nombre}</p>}
            </div>
          </div>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {contact.map(({ Icon, label, value }) => (
              <div key={label} className="flex items-start gap-3">
                <Icon size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-gray-500 dark:text-slate-400" />
                <div className="min-w-0">
                  <dt className="text-xs text-gray-500 dark:text-slate-400">{label}</dt>
                  <dd className="break-words text-sm text-gray-800 dark:text-slate-100">{value || <span className="text-gray-500 dark:text-slate-400">Sin registrar</span>}</dd>
                </div>
              </div>
            ))}
            <div>
              <dt className="text-xs text-gray-500 dark:text-slate-400">Colores de la marca</dt>
              <dd className="mt-1 flex flex-wrap gap-3">
                {(Object.keys(form.colores) as Array<keyof ProfileForm['colores']>).map(k => (
                  <span key={k} className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-slate-300">
                    <span className="h-4 w-4 rounded-full ring-1 ring-slate-300 dark:ring-slate-600" style={{ backgroundColor: form.colores[k] }} aria-hidden="true" />
                    {COLOR_NAMES[k]} <span className="font-mono text-gray-500 dark:text-slate-400">{form.colores[k]}</span>
                  </span>
                ))}
              </dd>
            </div>
          </dl>
        </CardBody>
      </Card>
    );
  }

  // Un solo panel a todo el ancho (2026-11-27), como una página de ajustes: cada sección en una fila, con su título y
  // para qué sirve a la izquierda y los campos a la derecha. Antes iba en `max-w-4xl` y dejaba media pantalla vacía.
  // Los colores están en la pestaña Voucher, junto a su vista previa: solo se ven en el voucher.
  return (
    <Card>
      <CardBody className="divide-y divide-gray-border dark:divide-slate-800 [&>*]:py-6 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
        <SettingsRow title="Identidad" description="El logo y el nombre comercial con los que se presenta la agencia en el voucher que recibe el cliente.">
          <div className="mb-5 flex flex-wrap items-center gap-4">
            <Logo profile={profile} color={form.colores.primario} size={64} />
            <div className="min-w-0">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-gray-border px-3 py-2 text-sm font-medium hover:bg-gray-50 focus-within:outline focus-within:outline-2 focus-within:outline-highlight dark:border-slate-700 dark:hover:bg-slate-800">
                {uploadingLogo ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Upload size={16} aria-hidden="true" />}
                {profile.logoUrl ? 'Cambiar logo' : 'Subir logo'}
                <input type="file" accept="image/png,image/jpeg" className="sr-only" disabled={uploadingLogo}
                  onChange={e => { const f = e.target.files?.[0]; if (f) onUploadLogo(f); e.target.value = ''; }} />
              </label>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">PNG o JPG, hasta 2 MB. Se guarda al subirlo y se ve en la aplicación y en el voucher.</p>
            </div>
          </div>
          <div className="grid gap-x-6 sm:grid-cols-2">
            <FormField label="Nombre comercial" error={errors.nombreComercial}>
              <Input value={form.nombreComercial} onChange={e => set('nombreComercial', e.target.value)} />
            </FormField>
            {/* El nombre de la agencia es solo del superadministrador (`app_empresa_solo_perfil`): se muestra, no se edita. */}
            <div className="mb-4">
              <p className="mb-1 text-sm font-medium text-gray-700 dark:text-slate-200">Nombre de la agencia</p>
              <p className="py-2 text-sm text-[var(--color-text-main)]">{profile.nombre}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300">Lo cambia el superadministrador.</p>
            </div>
          </div>
        </SettingsRow>

        <SettingsRow title="Contacto" description="Sale en la banda del voucher, o en su pie si usas una imagen de encabezado propia.">
          {/* Tres columnas en pantallas anchas; la dirección, la más larga, ocupa dos. */}
          <div className="grid gap-x-6 sm:grid-cols-2 xl:grid-cols-3">
            {CONTACT_FIELDS.filter(([field]) => field !== 'nombreComercial').map(([field, label, example]) => (
              <FormField key={field} label={label} error={errors[field]} className={field === 'direccion' ? 'xl:col-span-2' : ''}>
                <Input value={form[field] as string} placeholder={example} onChange={e => set(field, e.target.value as never)} />
              </FormField>
            ))}
          </div>
        </SettingsRow>
      </CardBody>
    </Card>
  );
}
