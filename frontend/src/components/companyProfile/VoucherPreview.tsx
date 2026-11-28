import type { PerfilEmpresa } from '../../api';
import type { ProfileForm } from './profileForm';

/**
 * Una vista rápida del voucher, en vivo mientras se escribe: el encabezado (la imagen
 * propia, o la banda de color con el logo y los datos), las secciones, los títulos de
 * las cláusulas y el pie. Es una aproximación; el PDF real lo genera el servidor.
 *
 * Sigue el tema que eligió quien la mira: hoja clara con texto oscuro en modo claro, y
 * hoja oscura con texto claro en modo oscuro. Los fondos van como valores literales con su
 * variante `dark:` porque `index.css` reescribe `.dark .bg-white` y `.dark .bg-slate-100`.
 * Los títulos usan el color de acento de la marca; en oscuro se aclaran mezclándolo con
 * blanco, o un acento oscuro (el azul por defecto) apenas se leería sobre el fondo.
 */
/** El acento de la marca para los títulos; en oscuro, aclarado para que contraste. */
const ACCENT_TEXT = 'font-semibold text-[color:var(--voucher-accent)] dark:text-[color:color-mix(in_srgb,var(--voucher-accent)_55%,white)]';
/** El realce de la marca, con el que el PDF pinta el estado de la venta (`voucher/template.js`); en oscuro, aclarado igual. */
const HIGHLIGHT_TEXT = 'font-bold text-[color:var(--voucher-highlight)] dark:text-[color:color-mix(in_srgb,var(--voucher-highlight)_55%,white)]';

export function VoucherPreview({ profile, form }: { profile: PerfilEmpresa; form: ProfileForm }) {
  const name = form.nombreComercial || profile.nombre;
  const headerImage = profile.voucherEncabezadoImagenUrl;
  const footerImage = profile.voucherPieImagenUrl;
  // Spec 057: con imagen de encabezado, los datos van al pie salvo que la imagen ya los traiga.
  const dataInFooter = !!headerImage && !form.imageHasCompanyData;
  // Los mismos datos que la banda y el pie del PDF (voucher/template.js), sitio web incluido.
  const contact = [form.nit && `NIT ${form.nit}`, form.direccion, form.telefono, form.emailContacto, form.sitioWeb].filter(Boolean).join(' · ');
  const terms = form.terminos === null ? (profile.defaultTermTitles ?? []) : form.terminos.map(t => t.titulo || 'Sin título');

  return (
    // Una figura, no `role="img"`: así el lector de pantalla también lee lo que hay dentro.
    <figure aria-label="Vista rápida del voucher (aproximación)" className="overflow-hidden rounded-lg border border-gray-border bg-[#ffffff] text-[11px] leading-snug text-slate-700 shadow-sm dark:border-slate-700 dark:bg-[#0b0d17] dark:text-slate-300"
      style={{ ['--voucher-accent' as string]: form.colores.acento, ['--voucher-highlight' as string]: form.colores.realce }}>
      {headerImage ? (
        <img src={headerImage} alt="" className="block w-full object-cover" />
      ) : (
        <div className="flex items-center gap-2 px-3 py-3 text-white" style={{ backgroundColor: form.colores.primario }}>
          {profile.logoUrl
            ? <img src={profile.logoUrl} alt="" className="h-7 w-auto max-w-[80px] rounded bg-[#ffffff] object-contain p-0.5" />
            : <span className="flex h-7 w-7 items-center justify-center rounded bg-[#ffffff] font-bold" style={{ color: form.colores.primario }}>{name.charAt(0).toUpperCase()}</span>}
          <div className="min-w-0">
            <p className="truncate text-xs font-bold">{name}</p>
            {contact && <p className="truncate opacity-80">{contact}</p>}
          </div>
        </div>
      )}

      <div className="space-y-2 px-3 py-3">
        <div className="flex justify-between">
          {/* Como el PDF: el número de la venta en el acento y su estado en el realce. Sin el estado, el realce no se
              veía en ninguna parte de la vista previa y cambiarlo no tenía efecto visible. */}
          <span>
            <span className={ACCENT_TEXT}>#0001</span>{' '}
            <span className={`text-[10px] ${HIGHLIGHT_TEXT}`}>PAGADO</span>
          </span>
          <span className="text-slate-500 dark:text-slate-400">Cliente de ejemplo</span>
        </div>
        {['Itinerario', 'Alojamiento'].map(section => (
          <div key={section}>
            <p className={ACCENT_TEXT}>{section}</p>
            <div className="mt-1 h-1.5 w-full rounded bg-[#f1f5f9] dark:bg-[#1e2235]" />
            <div className="mt-1 h-1.5 w-2/3 rounded bg-[#f1f5f9] dark:bg-[#1e2235]" />
          </div>
        ))}
        <div>
          <p className={ACCENT_TEXT}>Términos y condiciones</p>
          <p className="mt-0.5 text-slate-500 dark:text-slate-400">{terms.slice(0, 5).join(' · ')}{terms.length > 5 ? ` · +${terms.length - 5}` : ''}</p>
        </div>
      </div>

      <div className="border-t border-slate-200 px-3 py-2 text-slate-500 dark:border-slate-700 dark:text-slate-400">
        {form.voucherPie && <p className="truncate">{form.voucherPie}</p>}
        {dataInFooter && <p className="truncate">{[name, contact].filter(Boolean).join(' · ')}</p>}
        {!form.voucherPie && !dataInFooter && !footerImage && <p className="italic">Sin texto de pie</p>}
      </div>
      {footerImage && <img src={footerImage} alt="" className="block w-full object-cover" />}
    </figure>
  );
}
