import { useId, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Eye, Loader2, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import type { Clausula, PerfilEmpresa } from '../../api';
import { Card, CardHeader, CardBody } from '../ui/Card';
import { Button } from '../ui/Button';
import { FormField, Input, Textarea } from '../ui/Form';
import { VoucherPreview } from './VoucherPreview';
import { BrandColorPicker } from '../empresa/BrandColorPicker';
import type { ProfileForm } from './profileForm';

type ImageKind = 'header' | 'footer';

interface Props {
  profile: PerfilEmpresa;
  form: ProfileForm;
  errors: Record<string, string>;
  set: <K extends keyof ProfileForm>(field: K, value: ProfileForm[K]) => void;
  uploading: ImageKind | null;
  removing: ImageKind | null;
  onUpload: (kind: ImageKind, file: File) => void;
  onRemove: (kind: ImageKind) => void;
  /** El PDF real que generó el servidor con lo del formulario, si se pidió. */
  pdfUrl: string | null;
  /** El formulario o las imágenes cambiaron desde que se generó ese PDF. */
  pdfStale: boolean;
  generatingPdf: boolean;
  onGeneratePdf: () => void;
}

const MAX_CLAUSES = 15;

/** El tamaño recomendado de cada imagen, en el botón donde se sube y no en un párrafo aparte. */
const IMAGE_SIZE: Record<ImageKind, string> = { header: '2550 × 450', footer: '2550 × 250' };

function ImageRow({ kind, url, uploading, removing, onUpload, onRemove }: {
  kind: ImageKind; url: string | null; uploading: boolean; removing: boolean; onUpload: (file: File) => void; onRemove: () => void;
}) {
  const label = kind === 'header' ? 'encabezado' : 'pie';
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="w-24 text-sm font-semibold text-gray-700 dark:text-slate-200">{kind === 'header' ? 'Encabezado' : 'Pie'}</span>
      {url && <img src={url} alt={`Imagen de ${label} actual`} className="h-10 w-auto max-w-[180px] rounded border border-gray-border object-contain dark:border-slate-700" />}
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-gray-border px-3 py-1.5 text-sm font-medium hover:bg-gray-50 focus-within:outline focus-within:outline-2 focus-within:outline-highlight dark:border-slate-700 dark:hover:bg-slate-800">
        {uploading ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Upload size={14} aria-hidden="true" />}
        {url ? 'Cambiar' : 'Subir imagen'}
        <span className="sr-only">de {label}</span>
        <span className="text-xs text-slate-600 dark:text-slate-300">· {IMAGE_SIZE[kind]} px</span>
        <input type="file" accept="image/png,image/jpeg" className="sr-only" disabled={uploading}
          onChange={e => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = ''; }} />
      </label>
      {url && (
        <Button variant="outline" size="sm" disabled={removing} onClick={onRemove} aria-label={`Quitar la imagen de ${label}`}>
          {removing ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Quitar
        </Button>
      )}
    </div>
  );
}

/**
 * «Voucher»: los colores, el encabezado y el pie (imágenes propias), los términos y el texto del pie, con la vista
 * rápida al lado que cambia mientras se escribe, y el PDF real a un botón de distancia. Los colores están aquí y no
 * en «Datos» (2026-11-27): solo se ven en el voucher, y aquí se ve el efecto al elegirlos. Las cláusulas se pliegan
 * por título; una nueva se abre sola.
 */
export function VoucherTab({ profile, form, errors, set, uploading, removing, onUpload, onRemove, pdfUrl, pdfStale, generatingPdf, onGeneratePdf }: Props) {
  const [showPdf, setShowPdf] = useState(false);
  const [openClause, setOpenClause] = useState<number | null>(null);
  const clauseIdBase = useId();
  const clauses = form.terminos ?? [];
  const setClause = (i: number, change: Partial<Clausula>) => set('terminos', clauses.map((c, j) => (j === i ? { ...c, ...change } : c)));
  const move = (i: number, d: -1 | 1) => {
    const list = [...clauses];
    [list[i], list[i + d]] = [list[i + d], list[i]];
    set('terminos', list);
    // La cláusula abierta sigue abierta en su nuevo lugar.
    if (openClause === i) setOpenClause(i + d);
    else if (openClause === i + d) setOpenClause(i);
    // Las filas van por posición: el botón pulsado se queda en la fila de antes, ahora cerrada, y el foco caía al
    // `body`. Vuelve al mismo botón en el nuevo lugar, o al otro si ese quedó desactivado en un extremo.
    const to = i + d;
    requestAnimationFrame(() => {
      const panel = document.getElementById(`${clauseIdBase}-${to}`);
      const same = panel?.querySelector<HTMLButtonElement>(`button[aria-label="${d < 0 ? 'Subir' : 'Bajar'} la cláusula ${to + 1}"]`);
      (same && !same.disabled ? same : panel?.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus();
    });
  };
  // Quitar solo se ofrece dentro de la cláusula abierta: al quitarla no queda ninguna abierta.
  const remove = (i: number) => {
    set('terminos', clauses.filter((_, j) => j !== i));
    setOpenClause(null);
  };
  const add = () => {
    set('terminos', [...clauses, { titulo: '', texto: '' }]);
    setOpenClause(clauses.length);
  };
  const generate = () => { setShowPdf(true); onGeneratePdf(); };

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
      <div className="space-y-6">
        <Card>
          <CardBody>
            <BrandColorPicker colors={form.colores} onChange={(key, value) => set('colores', { ...form.colores, [key]: value })} />
            {(errors.colorPrimario || errors.colorAcento || errors.colorRealce) && (
              <p className="mt-2 text-xs text-red-600 dark:text-red-400" role="alert">{errors.colorPrimario || errors.colorAcento || errors.colorRealce}</p>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader>Encabezado y pie</CardHeader>
          <CardBody className="space-y-4">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Si ya tienes tu propio diseño, sube tus imágenes: el encabezado reemplaza la banda de color y el pie va debajo del
              texto del pie. PNG o JPG, hasta 2 MB; se guardan al subirlas.
            </p>
            <ImageRow kind="header" url={profile.voucherEncabezadoImagenUrl} uploading={uploading === 'header'} removing={removing === 'header'}
              onUpload={f => onUpload('header', f)} onRemove={() => onRemove('header')} />
            <ImageRow kind="footer" url={profile.voucherPieImagenUrl} uploading={uploading === 'footer'} removing={removing === 'footer'}
              onUpload={f => onUpload('footer', f)} onRemove={() => onRemove('footer')} />
            {/* Spec 057: con imagen de encabezado la banda de color no se pinta; los datos van al pie del voucher. */}
            {profile.voucherEncabezadoImagenUrl && (
              <fieldset className="space-y-2 pt-1">
                <legend className="mb-1 text-sm font-medium text-gray-700 dark:text-slate-200">Datos de la empresa con tu encabezado</legend>
                {([
                  [false, 'Mostrar mis datos en el pie del voucher', 'El nombre, NIT, dirección y contacto van al pie de cada página, junto al número de página.'],
                  [true, 'Mi imagen ya incluye mis datos', 'El voucher solo muestra tu imagen, sin repetir los datos.'],
                ] as const).map(([value, title, hint]) => (
                  <label key={String(value)} className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${form.imageHasCompanyData === value ? 'border-highlight ring-1 ring-highlight' : 'border-gray-border dark:border-slate-700'}`}>
                    <input type="radio" name="company-data" className="mt-1" checked={form.imageHasCompanyData === value} onChange={() => set('imageHasCompanyData', value)} />
                    <span>
                      <span className="block text-sm font-medium">{title}</span>
                      <span className="block text-xs text-gray-500 dark:text-slate-400">{hint}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            <FormField label="Texto del pie" error={errors.voucherPie} className="mb-0">
              <Input value={form.voucherPie} maxLength={300} placeholder="Gracias por viajar con nosotros" onChange={e => set('voucherPie', e.target.value)} />
            </FormField>
          </CardBody>
        </Card>

        <Card>
          <CardHeader actions={form.terminos !== null && (
            <Button variant="outline" size="sm" onClick={() => set('terminos', null)}><RotateCcw size={14} /> Usar los de por defecto</Button>
          )}>Términos y condiciones</CardHeader>
          <CardBody className="space-y-4">
            {form.terminos === null ? (
              <div className="space-y-3">
                <p className="text-sm text-gray-500 dark:text-slate-400">
                  El voucher lleva los términos por defecto de la aplicación
                  {profile.defaultTermTitles?.length ? ` (${profile.defaultTermTitles.join(', ').toLowerCase()})` : ''}.
                </p>
                <Button variant="outline" size="sm" onClick={() => { set('terminos', [{ titulo: '', texto: '' }]); setOpenClause(0); }}><Plus size={14} /> Escribir los míos</Button>
              </div>
            ) : (
              <>
                <ul className="divide-y divide-gray-border border-y border-gray-border dark:divide-slate-800 dark:border-slate-800">
                  {clauses.map((c, i) => {
                    const open = openClause === i;
                    const incomplete = !c.titulo.trim() || !c.texto.trim();
                    const panelId = `${clauseIdBase}-${i}`;
                    return (
                      <li key={i}>
                        <button
                          type="button"
                          aria-expanded={open}
                          aria-controls={panelId}
                          onClick={() => setOpenClause(open ? null : i)}
                          className="flex w-full items-center gap-2 py-2.5 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-highlight"
                        >
                          <span className="w-5 shrink-0 tabular-nums text-slate-500 dark:text-slate-400">{i + 1}.</span>
                          <span className={`min-w-0 flex-1 truncate ${c.titulo.trim() ? 'text-[var(--color-text-main)]' : 'italic text-slate-500 dark:text-slate-400'}`}>
                            {c.titulo.trim() || 'Sin título'}
                          </span>
                          {incomplete && <span className="shrink-0 text-xs text-amber-700 dark:text-amber-400">Incompleta</span>}
                          <ChevronDown size={16} aria-hidden="true" className={`shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
                        </button>
                        {open && (
                          <div id={panelId} className="space-y-2 pb-3">
                            <FormField label="Título">
                              <Input value={c.titulo} maxLength={80} onChange={e => setClause(i, { titulo: e.target.value })} />
                            </FormField>
                            <FormField label="Texto">
                              <Textarea value={c.texto} maxLength={1000} rows={4} onChange={e => setClause(i, { texto: e.target.value })} />
                            </FormField>
                            <div className="flex justify-end gap-1">
                              <Button variant="outline" size="sm" aria-label={`Subir la cláusula ${i + 1}`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={14} /></Button>
                              <Button variant="outline" size="sm" aria-label={`Bajar la cláusula ${i + 1}`} disabled={i === clauses.length - 1} onClick={() => move(i, 1)}><ArrowDown size={14} /></Button>
                              <Button variant="outline" size="sm" aria-label={`Quitar la cláusula ${i + 1}`} onClick={() => remove(i)}><Trash2 size={14} /></Button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <div className="flex items-center justify-between gap-3">
                  {clauses.length < MAX_CLAUSES
                    ? <Button variant="outline" size="sm" onClick={add}><Plus size={14} /> Añadir cláusula</Button>
                    : <span />}
                  <span className="text-xs tabular-nums text-slate-600 dark:text-slate-300">{clauses.length} de {MAX_CLAUSES}</span>
                </div>
              </>
            )}
            {errors.voucherTerminos && <p className="text-xs text-red-600" role="alert">{errors.voucherTerminos}</p>}
          </CardBody>
        </Card>
      </div>

      <Card className="xl:sticky xl:top-4 xl:self-start">
        <CardHeader actions={
          <div role="group" aria-label="Vista previa" className="flex gap-3 text-sm">
            <button type="button" aria-pressed={!showPdf} onClick={() => setShowPdf(false)}
              className={`border-b-2 py-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight ${!showPdf ? 'border-highlight font-semibold text-primary dark:text-white' : 'border-transparent text-gray-500 dark:text-slate-400'}`}>
              Rápida
            </button>
            <button type="button" aria-pressed={showPdf} onClick={generate}
              className={`flex items-center gap-1 border-b-2 py-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight ${showPdf ? 'border-highlight font-semibold text-primary dark:text-white' : 'border-transparent text-gray-500 dark:text-slate-400'}`}>
              {generatingPdf ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
              {pdfUrl && showPdf ? 'Actualizar PDF' : 'PDF real'}
            </button>
          </div>
        }>Vista previa</CardHeader>
        <CardBody>
          {showPdf && pdfUrl ? (
            <>
            {pdfStale && !generatingPdf && (
              <div role="status" className="mb-3 flex items-center justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                El formulario cambió desde que se generó este PDF.
                <button type="button" onClick={generate} className="font-bold underline underline-offset-2">Actualizar</button>
              </div>
            )}
            <iframe title="Vista previa del voucher en PDF" src={pdfUrl} className="h-[70vh] w-full rounded-lg border border-gray-border dark:border-slate-700" />
            </>
          ) : showPdf && generatingPdf ? (
            <div className="flex flex-col items-center gap-2 py-16 text-sm text-gray-500 dark:text-slate-400">
              <Loader2 className="animate-spin" aria-hidden="true" /> Generando el PDF con lo del formulario…
            </div>
          ) : showPdf ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center text-sm text-gray-500 dark:text-slate-400">
              No se pudo generar el PDF. Revisa los campos marcados e inténtalo de nuevo.
              <Button variant="outline" size="sm" onClick={generate}>Reintentar</Button>
            </div>
          ) : (
            <>
              <VoucherPreview profile={profile} form={form} />
              <p className="mt-3 text-xs text-gray-500 dark:text-slate-400">Cambia mientras escribes. Para ver el voucher tal como sale, pulsa «PDF real»: se genera con lo del formulario, sin guardarlo.</p>
            </>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
