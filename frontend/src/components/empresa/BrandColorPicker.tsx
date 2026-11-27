import { useEffect, useId, useState } from 'react';

/** Las claves son las del API (`colorPrimario`, `colorAcento`, `colorRealce`): no se renombran. */
export type BrandColors = { primario: string; acento: string; realce: string };
type ColorKey = keyof BrandColors;

/** Dónde pinta cada color en el voucher (`backend/src/services/voucher/template.js` y `sections.js`). */
const COLORS: { key: ColorKey; label: string; usage: string }[] = [
  { key: 'primario', label: 'Principal', usage: 'banda del encabezado, nombre y títulos' },
  { key: 'acento', label: 'Acento', usage: 'número de la venta y vuelos' },
  { key: 'realce', label: 'Realce', usage: 'estado de la venta' },
];
const HEX = /^#[0-9a-fA-F]{6}$/;
/** Acepta el código con o sin `#`, como se copia de un manual de marca. */
const normalize = (text: string) => {
  const t = text.trim();
  return t.startsWith('#') ? t : `#${t}`;
};

/**
 * Un color de marca: la muestra abre el selector del sistema y el código se puede escribir o pegar. Un código a
 * medias no se aplica; al salir del campo vuelve al último válido y lo dice (como `DatePicker`).
 */
function ColorRow({ label, usage, value, onChange }: { label: string; usage: string; value: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(value);
  const [reverted, setReverted] = useState(false);
  useEffect(() => { setText(value); }, [value]);
  const usageId = useId();
  const errorId = useId();
  const invalid = !HEX.test(normalize(text));

  return (
    <div className="grid grid-cols-[2rem_7.5rem_minmax(0,1fr)] items-center gap-3 py-1.5">
      <label className="relative block h-8 w-8 cursor-pointer rounded-md border border-slate-300 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-highlight dark:border-slate-600" style={{ backgroundColor: value }}>
        <span className="sr-only">Elegir el color {label.toLowerCase()}</span>
        <input type="color" value={value} onChange={e => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </label>
      <input
        type="text"
        value={text}
        spellCheck={false}
        aria-label={`Código del color ${label.toLowerCase()}`}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid || reverted ? errorId : usageId}
        onChange={e => {
          setText(e.target.value);
          setReverted(false);
          const next = normalize(e.target.value);
          if (HEX.test(next)) onChange(next);
        }}
        onBlur={() => { if (invalid) { setText(value); setReverted(true); } }}
        className={`w-full rounded-lg border px-2.5 py-1.5 font-mono text-sm uppercase text-[var(--color-text-main)] focus:outline-none focus:ring-2 focus:ring-highlight/40 dark:bg-transparent ${invalid ? 'border-red-500' : 'border-gray-border dark:border-slate-700'}`}
      />
      <div className="min-w-0 text-xs text-slate-600 dark:text-slate-300">
        <p id={usageId}><span className="font-semibold text-slate-700 dark:text-slate-200">{label}</span> · {usage}</p>
        {(invalid || reverted) && (
          <p id={errorId} role="alert" className="text-red-600 dark:text-red-400">
            {invalid ? 'Escribe un color como #1A2B3C.' : `No era un color válido: se dejó ${value}.`}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Un pedazo del voucher con los colores elegidos: la banda (principal), el número (acento), el estado (realce) y un
 * título de sección. Es papel blanco en los dos temas, como el PDF; una aproximación, el PDF lo genera el servidor.
 */
function VoucherSample({ colors, name, logoUrl }: { colors: BrandColors; name: string; logoUrl?: string | null }) {
  const agency = name.trim() || 'Tu agencia';
  return (
    <figure aria-label="Muestra del voucher con estos colores" className="overflow-hidden rounded-lg border border-gray-border text-[11px] leading-snug dark:border-slate-700" style={{ backgroundColor: '#ffffff', color: '#334155' }}>
      <div className="flex items-center gap-2 px-3 py-2.5" style={{ backgroundColor: colors.primario }}>
        {logoUrl
          ? <img src={logoUrl} alt="" className="h-6 w-auto max-w-[72px] rounded object-contain p-0.5" style={{ backgroundColor: '#ffffff' }} />
          : <span className="flex h-6 w-6 items-center justify-center rounded text-xs font-bold" style={{ backgroundColor: '#ffffff', color: colors.primario }}>{agency.charAt(0).toUpperCase()}</span>}
        <span className="truncate text-xs font-bold" style={{ color: '#ffffff' }}>{agency}</span>
      </div>
      <div className="px-3 py-2.5">
        <p>
          <span className="font-bold" style={{ color: colors.acento }}>#0015</span>{' '}
          <span className="text-[9px] font-bold" style={{ color: colors.realce }}>PAGADO</span>
        </p>
        <p className="mt-2 border-b-[1.5px] pb-0.5 text-[9px] font-bold tracking-wider" style={{ color: colors.primario, borderColor: colors.primario }}>VUELOS</p>
        <p className="mt-1">BOG → CUN · <span className="font-bold" style={{ color: colors.acento }}>AV93</span></p>
      </div>
    </figure>
  );
}

/**
 * Los tres colores de marca de una agencia, compartido por Agencias (alta y ficha) y Mi empresa (2026-11-27; antes
 * `SelectorDeColores`, tres círculos sin código). Cada color dice dónde se ve en el voucher y su código se puede
 * escribir o pegar; con `preview`, una muestra del voucher cambia en vivo.
 */
export function BrandColorPicker({ colors, onChange, preview }: {
  colors: BrandColors;
  onChange: (key: ColorKey, value: string) => void;
  /** El nombre y el logo con los que se pinta la muestra del voucher. */
  preview?: { name: string; logoUrl?: string | null };
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="text-sm font-semibold text-[var(--color-text-main)]">Colores del voucher</legend>
      {/* Dice dónde se ven, que es lo que hay que saber al elegirlos: si no, quien los elige espera que cambien la
          aplicación entera. */}
      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
        Solo se ven en el voucher que recibe el cliente; la aplicación conserva sus colores. Puedes pegar el código del manual de marca.
      </p>
      {preview && <div className="mt-3"><VoucherSample colors={colors} name={preview.name} logoUrl={preview.logoUrl} /></div>}
      <div className="mt-2">
        {COLORS.map(c => (
          <ColorRow key={c.key} label={c.label} usage={c.usage} value={colors[c.key]} onChange={value => onChange(c.key, value)} />
        ))}
      </div>
    </fieldset>
  );
}
