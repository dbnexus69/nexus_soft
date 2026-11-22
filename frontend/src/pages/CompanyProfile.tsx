import { useEffect, useRef, useState } from 'react';
import { Building2, Eye, Plus, Trash2, ArrowUp, ArrowDown, Upload, RotateCcw, Loader2 } from 'lucide-react';
import { Card, CardHeader, CardBody } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { FormField, Input, Textarea } from '../components/ui/Form';
import { SelectorDeColores } from '../components/empresa/SelectorDeColores';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import * as api from '../api';
import type { PerfilEmpresa, CambiosPerfil, Clausula } from '../api';

/**
 * Mi empresa (spec 011): el perfil de la agencia, que ve cualquiera de ella, y su configuración, que solo edita su
 * admin. Lo que se configura aquí es lo que sale en el voucher que recibe el cliente; la vista previa es el PDF real
 * que genera el servidor con lo que hay en el formulario, sin guardarlo.
 */

const COLORES_POR_DEFECTO = { primario: '#1e293b', acento: '#2563eb', realce: '#f59e0b' };
const CAMPOS: Array<[keyof CambiosPerfil, string, string?]> = [
  ['nombreComercial', 'Nombre comercial'],
  ['nit', 'NIT', '900123456'],
  ['direccion', 'Dirección'],
  ['telefono', 'Teléfono', '+57 300 123 4567'],
  ['emailContacto', 'Correo de contacto', 'reservas@agencia.com'],
  ['sitioWeb', 'Sitio web', 'https://agencia.com'],
];

type ProfileForm = Record<'nombreComercial' | 'nit' | 'direccion' | 'telefono' | 'emailContacto' | 'sitioWeb' | 'voucherPie', string> & {
  colores: typeof COLORES_POR_DEFECTO;
  terminos: Clausula[] | null;
  /** Spec 057: la imagen de encabezado ya muestra los datos de la empresa. */
  imageHasCompanyData: boolean;
  /** Spec 058: anticipación de los avisos, como texto mientras se escribe. */
  checkinNoticeHours: string;
  creditNoticeDays: string;
};

const toForm = (p: PerfilEmpresa): ProfileForm => ({
  nombreComercial: p.nombreComercial ?? '', nit: p.nit ?? '', direccion: p.direccion ?? '', telefono: p.telefono ?? '',
  emailContacto: p.emailContacto ?? '', sitioWeb: p.sitioWeb ?? '', voucherPie: p.voucherPie ?? '',
  colores: {
    primario: p.colorPrimario ?? COLORES_POR_DEFECTO.primario,
    acento: p.colorAcento ?? COLORES_POR_DEFECTO.acento,
    realce: p.colorRealce ?? COLORES_POR_DEFECTO.realce,
  },
  terminos: p.voucherTerminos,
  imageHasCompanyData: p.voucherImagenConDatos,
  checkinNoticeHours: String(p.checkinNoticeHours),
  creditNoticeDays: String(p.creditNoticeDays),
});

/** Un campo numérico vacío no se envía (se queda como está); uno escrito va como número y lo valida el servidor. */
const numberOrSkip = (texto: string) => (texto.trim() === '' ? undefined : Number(texto));

const toChanges = (f: ProfileForm): CambiosPerfil => ({
  nombreComercial: f.nombreComercial, nit: f.nit, direccion: f.direccion, telefono: f.telefono,
  emailContacto: f.emailContacto, sitioWeb: f.sitioWeb, voucherPie: f.voucherPie,
  colorPrimario: f.colores.primario, colorAcento: f.colores.acento, colorRealce: f.colores.realce,
  voucherTerminos: f.terminos,
  voucherImagenConDatos: f.imageHasCompanyData,
  checkinNoticeHours: numberOrSkip(f.checkinNoticeHours),
  creditNoticeDays: numberOrSkip(f.creditNoticeDays),
});

/** Los errores 422 por campo; los de una cláusula (`voucherTerminos.2.texto`) se juntan en `voucherTerminos`. */
function erroresDe(err: any): Record<string, string> {
  const detalles: Array<{ field: string; message: string }> = err?.response?.data?.error?.details || [];
  const out: Record<string, string> = {};
  for (const d of detalles) {
    const [campo, i, sub] = d.field.split('.');
    out[campo] = out[campo] || (i !== undefined ? `Cláusula ${Number(i) + 1}${sub ? ` (${sub})` : ''}: ${d.message}` : d.message);
  }
  return out;
}

export default function CompanyProfile() {
  const { user, refrescarMarca } = useAuth();
  const toast = useToast();
  const puedeEditar = user?.role === 'admin' || user?.role === 'superadmin';
  const [pestana, setPestana] = useState<'perfil' | 'configuracion'>('perfil');
  const [perfil, setPerfil] = useState<PerfilEmpresa | null>(null);
  const [form, setForm] = useState<ProfileForm | null>(null);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [subiendoEncabezado, setSubiendoEncabezado] = useState(false);
  const [subiendoPie, setSubiendoPie] = useState(false);
  const [quitando, setQuitando] = useState<'encabezado' | 'pie' | null>(null);
  const [previa, setPrevia] = useState<string | null>(null);
  const [generando, setGenerando] = useState(false);
  const urlPrevia = useRef<string | null>(null);

  useEffect(() => {
    api.getCompanyProfile()
      .then(p => { setPerfil(p); setForm(toForm(p)); })
      .catch(() => toast.error('No se pudo cargar el perfil de la empresa'));
    return () => { if (urlPrevia.current) URL.revokeObjectURL(urlPrevia.current); };
  }, []);

  if (!perfil || !form) {
    return <div className="flex justify-center py-20 text-slate-500"><Loader2 className="animate-spin" aria-label="Cargando" /></div>;
  }

  const poner = <K extends keyof ProfileForm>(campo: K, valor: ProfileForm[K]) => {
    setForm(f => (f ? { ...f, [campo]: valor } : f));
    setErrores(e => ({ ...e, [campo === 'terminos' ? 'voucherTerminos' : campo]: '' }));
  };
  const terminos = form.terminos ?? [];
  const ponerClausula = (i: number, cambio: Partial<Clausula>) =>
    poner('terminos', terminos.map((c, j) => (j === i ? { ...c, ...cambio } : c)));
  const mover = (i: number, d: -1 | 1) => {
    const lista = [...terminos];
    [lista[i], lista[i + d]] = [lista[i + d], lista[i]];
    poner('terminos', lista);
  };

  const guardar = async () => {
    setGuardando(true);
    try {
      const p = await api.updateCompanyProfile(toChanges(form));
      setPerfil(p); setForm(toForm(p)); setErrores({});
      await refrescarMarca();
      toast.success('Cambios guardados');
    } catch (err) {
      setErrores(erroresDe(err));
      toast.error((err as any)?.response?.data?.error?.message || 'No se pudieron guardar los cambios');
    } finally {
      setGuardando(false);
    }
  };

  const subirLogo = async (archivo: File) => {
    setSubiendo(true);
    try {
      const p = await api.uploadCompanyProfileLogo(archivo);
      setPerfil(p);
      await refrescarMarca();
      toast.success('Logo actualizado');
    } catch (err) {
      toast.error((err as any)?.response?.data?.error?.message || 'No se pudo subir el logo');
    } finally {
      setSubiendo(false);
    }
  };

  const subirImagenEncabezado = async (archivo: File) => {
    setSubiendoEncabezado(true);
    try {
      setPerfil(await api.uploadVoucherHeaderImage(archivo));
      toast.success('Imagen de encabezado actualizada');
    } catch (err) {
      toast.error((err as any)?.response?.data?.error?.message || 'No se pudo subir la imagen');
    } finally {
      setSubiendoEncabezado(false);
    }
  };

  const subirImagenPie = async (archivo: File) => {
    setSubiendoPie(true);
    try {
      setPerfil(await api.uploadVoucherFooterImage(archivo));
      toast.success('Imagen de pie actualizada');
    } catch (err) {
      toast.error((err as any)?.response?.data?.error?.message || 'No se pudo subir la imagen');
    } finally {
      setSubiendoPie(false);
    }
  };

  const quitarImagen = async (cual: 'encabezado' | 'pie') => {
    setQuitando(cual);
    try {
      if (cual === 'encabezado') await api.deleteVoucherHeaderImage();
      else await api.deleteVoucherFooterImage();
      setPerfil(p => p && ({ ...p, ...(cual === 'encabezado' ? { voucherEncabezadoImagenUrl: null } : { voucherPieImagenUrl: null }) }));
      toast.success(cual === 'encabezado' ? 'Imagen de encabezado quitada' : 'Imagen de pie quitada');
    } catch (err) {
      toast.error((err as any)?.response?.data?.error?.message || 'No se pudo quitar la imagen');
    } finally {
      setQuitando(null);
    }
  };

  const verPrevia = async () => {
    setGenerando(true);
    try {
      const pdf = await api.previewVoucher(toChanges(form));
      if (urlPrevia.current) URL.revokeObjectURL(urlPrevia.current);
      urlPrevia.current = URL.createObjectURL(pdf);
      setPrevia(urlPrevia.current);
      setErrores({});
    } catch (err) {
      // El error de un blob viene como blob: se lee para pintar cada campo.
      const cuerpo = (err as any)?.response?.data;
      const json = cuerpo instanceof Blob ? JSON.parse(await cuerpo.text()) : cuerpo;
      setErrores(erroresDe({ response: { data: json } }));
      toast.error(json?.error?.message || 'No se pudo generar la vista previa');
    } finally {
      setGenerando(false);
    }
  };

  const datos: Array<[string, string | null]> = [
    ['NIT', perfil.nit], ['Dirección', perfil.direccion], ['Teléfono', perfil.telefono],
    ['Correo de contacto', perfil.emailContacto], ['Sitio web', perfil.sitioWeb],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-primary dark:text-white"><Building2 size={24} /> Mi empresa</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Los datos de la agencia y cómo se ve el voucher que recibe el cliente.</p>
        </div>
        {puedeEditar && (
          <div role="tablist" className="flex w-fit gap-1 rounded-xl border border-gray-border bg-white p-1 dark:border-slate-700 dark:bg-slate-800">
            {(['perfil', 'configuracion'] as const).map(p => (
              <button key={p} role="tab" aria-selected={pestana === p} onClick={() => setPestana(p)}
                className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${pestana === p ? 'bg-primary text-white' : 'text-slate-500 hover:bg-gray-50 dark:hover:bg-slate-700'}`}>
                {p === 'perfil' ? 'Perfil' : 'Configuración'}
              </button>
            ))}
          </div>
        )}
      </div>

      {pestana === 'perfil' || !puedeEditar ? (
        <Card>
          <CardBody className="space-y-6">
            <div className="flex items-center gap-4">
              {perfil.logoUrl
                ? <img src={perfil.logoUrl} alt={`Logo de ${perfil.nombreComercial || perfil.nombre}`} className="h-16 w-auto max-w-[160px] object-contain" />
                : <div className="flex h-16 w-16 items-center justify-center rounded-xl text-xl font-bold text-white" style={{ backgroundColor: form.colores.primario }} aria-hidden>{(perfil.nombreComercial || perfil.nombre).charAt(0)}</div>}
              <div>
                <p className="text-lg font-bold text-primary dark:text-white">{perfil.nombreComercial || perfil.nombre}</p>
                {perfil.nombreComercial && <p className="text-sm text-slate-500">{perfil.nombre}</p>}
              </div>
            </div>
            <dl className="grid gap-4 sm:grid-cols-2">
              {datos.map(([etiqueta, valor]) => (
                <div key={etiqueta}>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{etiqueta}</dt>
                  <dd className="text-sm text-slate-800 dark:text-slate-200">{valor || <span className="text-slate-500">Sin registrar</span>}</dd>
                </div>
              ))}
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Colores de la marca</dt>
                <dd className="mt-1 flex gap-2">
                  {Object.entries(form.colores).map(([k, c]) => <span key={k} title={c} className="h-6 w-6 rounded-full ring-1 ring-slate-200" style={{ backgroundColor: c }} />)}
                </dd>
              </div>
            </dl>
          </CardBody>
        </Card>
      ) : (
        <div className="grid gap-6 xl:grid-cols-2">
          <div className="space-y-6">
            <Card>
              <CardHeader>Datos de la empresa</CardHeader>
              <CardBody className="grid gap-x-4 sm:grid-cols-2">
                {CAMPOS.map(([campo, etiqueta, ejemplo]) => (
                  <FormField key={campo} label={etiqueta} error={errores[campo]}>
                    <Input value={form[campo as keyof ProfileForm] as string} placeholder={ejemplo}
                      onChange={e => poner(campo as keyof ProfileForm, e.target.value as never)} />
                  </FormField>
                ))}
              </CardBody>
            </Card>

            <Card>
              <CardHeader>Avisos</CardHeader>
              <CardBody className="grid gap-x-4 sm:grid-cols-2">
                <p className="text-sm text-slate-500 dark:text-slate-400 sm:col-span-2 mb-4">
                  Con cuánta anticipación avisa la campana. Las horas del check-in son también la ventana de «crítico» en Itinerarios y en el Dashboard.
                </p>
                <FormField label="Check-in pendiente (horas antes del vuelo)" error={errores.checkinNoticeHours}>
                  <Input type="number" inputMode="numeric" min={1} max={168} step={1} value={form.checkinNoticeHours}
                    onChange={e => poner('checkinNoticeHours', e.target.value)} />
                </FormField>
                <FormField label="Crédito por vencer (días antes)" error={errores.creditNoticeDays}>
                  <Input type="number" inputMode="numeric" min={0} max={60} step={1} value={form.creditNoticeDays}
                    onChange={e => poner('creditNoticeDays', e.target.value)} />
                </FormField>
              </CardBody>
            </Card>

            <Card>
              <CardHeader>Logo y colores</CardHeader>
              <CardBody className="space-y-5">
                <div className="flex items-center gap-4">
                  {perfil.logoUrl && <img src={perfil.logoUrl} alt="Logo actual" className="h-12 w-auto max-w-[140px] object-contain" />}
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-gray-border px-3 py-2 text-sm font-medium hover:bg-gray-50 dark:border-slate-700 dark:hover:bg-slate-800">
                    {subiendo ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
                    {perfil.logoUrl ? 'Cambiar logo' : 'Subir logo'}
                    <input type="file" accept="image/png,image/jpeg" className="sr-only" disabled={subiendo}
                      onChange={e => { const f = e.target.files?.[0]; if (f) subirLogo(f); e.target.value = ''; }} />
                  </label>
                  <span className="text-xs text-slate-500">PNG o JPG, hasta 2 MB.</span>
                </div>
                <SelectorDeColores colores={form.colores} onChange={(clave, valor) => poner('colores', { ...form.colores, [clave]: valor })} />
                {(errores.colorPrimario || errores.colorAcento || errores.colorRealce) && (
                  <p className="text-xs text-red-600" role="alert">{errores.colorPrimario || errores.colorAcento || errores.colorRealce}</p>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader>Encabezado y pie del voucher</CardHeader>
              <CardBody className="space-y-5">
                <p className="text-xs text-slate-500">
                  Si ya tenés tu propio diseño, subí tus imágenes acá en vez de usar el logo y los colores. La de
                  encabezado reemplaza la banda de arriba; la de pie se agrega debajo del texto de abajo.
                </p>
                <div className="flex items-center gap-4">
                  {perfil.voucherEncabezadoImagenUrl && (
                    <img src={perfil.voucherEncabezadoImagenUrl} alt="Encabezado actual" className="h-12 w-auto max-w-[220px] rounded border border-gray-border object-contain dark:border-slate-700" />
                  )}
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-gray-border px-3 py-2 text-sm font-medium hover:bg-gray-50 dark:border-slate-700 dark:hover:bg-slate-800">
                    {subiendoEncabezado ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
                    {perfil.voucherEncabezadoImagenUrl ? 'Cambiar encabezado' : 'Subir encabezado'}
                    <input type="file" accept="image/png,image/jpeg" className="sr-only" disabled={subiendoEncabezado}
                      onChange={e => { const f = e.target.files?.[0]; if (f) subirImagenEncabezado(f); e.target.value = ''; }} />
                  </label>
                  {perfil.voucherEncabezadoImagenUrl && (
                    <Button variant="outline" size="sm" disabled={quitando !== null} onClick={() => quitarImagen('encabezado')}>
                      {quitando === 'encabezado' ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Quitar
                    </Button>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  {perfil.voucherPieImagenUrl && (
                    <img src={perfil.voucherPieImagenUrl} alt="Pie actual" className="h-12 w-auto max-w-[220px] rounded border border-gray-border object-contain dark:border-slate-700" />
                  )}
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-gray-border px-3 py-2 text-sm font-medium hover:bg-gray-50 dark:border-slate-700 dark:hover:bg-slate-800">
                    {subiendoPie ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
                    {perfil.voucherPieImagenUrl ? 'Cambiar pie' : 'Subir pie'}
                    <input type="file" accept="image/png,image/jpeg" className="sr-only" disabled={subiendoPie}
                      onChange={e => { const f = e.target.files?.[0]; if (f) subirImagenPie(f); e.target.value = ''; }} />
                  </label>
                  {perfil.voucherPieImagenUrl && (
                    <Button variant="outline" size="sm" disabled={quitando !== null} onClick={() => quitarImagen('pie')}>
                      {quitando === 'pie' ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Quitar
                    </Button>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  PNG o JPG, hasta 2 MB cada una. Tamaño recomendado: encabezado de 2550 × 450 px y pie de 2550 × 250 px
                  (el ancho de una hoja carta). Se ven en la vista previa de al lado.
                </p>
                {/* Spec 057: con imagen de encabezado la banda de color no se pinta; los datos van al pie del voucher. */}
                {perfil.voucherEncabezadoImagenUrl && (
                  <fieldset className="space-y-2">
                    <legend className="mb-1 text-sm font-medium text-slate-700 dark:text-slate-200">Datos de la empresa con tu encabezado</legend>
                    {([
                      [false, 'Mostrar mis datos en el pie del voucher', 'El nombre, NIT, dirección y contacto van al pie de cada página, junto al número de página.'],
                      [true, 'Mi imagen ya incluye mis datos', 'El voucher solo muestra tu imagen, sin repetir los datos.'],
                    ] as const).map(([value, title, hint]) => (
                      <label key={String(value)} htmlFor={`company-data-${value}`}
                        className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${form.imageHasCompanyData === value ? 'border-primary ring-1 ring-primary' : 'border-gray-border dark:border-slate-700'}`}>
                        <input type="radio" id={`company-data-${value}`} name="company-data" className="mt-1"
                          checked={form.imageHasCompanyData === value} onChange={() => poner('imageHasCompanyData', value)} />
                        <span>
                          <span className="block text-sm font-medium">{title}</span>
                          <span className="block text-xs text-slate-500">{hint}</span>
                        </span>
                      </label>
                    ))}
                  </fieldset>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader actions={form.terminos !== null && (
                <Button variant="outline" size="sm" onClick={() => poner('terminos', null)}><RotateCcw size={14} /> Usar los de por defecto</Button>
              )}>Términos y condiciones</CardHeader>
              <CardBody className="space-y-4">
                {form.terminos === null ? (
                  <div className="space-y-3">
                    <p className="text-sm text-slate-500">El voucher lleva los términos por defecto de la aplicación (presentación, documentación, check-in, responsabilidad).</p>
                    <Button variant="outline" size="sm" onClick={() => poner('terminos', [{ titulo: '', texto: '' }])}><Plus size={14} /> Escribir los míos</Button>
                  </div>
                ) : (
                  <>
                    {terminos.map((c, i) => (
                      <fieldset key={i} className="space-y-2 rounded-xl border border-gray-border p-3 dark:border-slate-700">
                        <legend className="px-1 text-xs font-semibold text-slate-500">Cláusula {i + 1}</legend>
                        <FormField label="Título">
                          <Input value={c.titulo} maxLength={80} onChange={e => ponerClausula(i, { titulo: e.target.value })} />
                        </FormField>
                        <FormField label="Texto">
                          <Textarea value={c.texto} maxLength={1000} rows={4} onChange={e => ponerClausula(i, { texto: e.target.value })} />
                        </FormField>
                        <div className="flex justify-end gap-1">
                          <Button variant="outline" size="sm" aria-label={`Subir la cláusula ${i + 1}`} disabled={i === 0} onClick={() => mover(i, -1)}><ArrowUp size={14} /></Button>
                          <Button variant="outline" size="sm" aria-label={`Bajar la cláusula ${i + 1}`} disabled={i === terminos.length - 1} onClick={() => mover(i, 1)}><ArrowDown size={14} /></Button>
                          <Button variant="outline" size="sm" aria-label={`Quitar la cláusula ${i + 1}`} onClick={() => poner('terminos', terminos.filter((_, j) => j !== i))}><Trash2 size={14} /></Button>
                        </div>
                      </fieldset>
                    ))}
                    {terminos.length < 15 && (
                      <Button variant="outline" size="sm" onClick={() => poner('terminos', [...terminos, { titulo: '', texto: '' }])}><Plus size={14} /> Añadir cláusula</Button>
                    )}
                  </>
                )}
                {errores.voucherTerminos && <p className="text-xs text-red-600" role="alert">{errores.voucherTerminos}</p>}
                <FormField label="Pie del voucher" error={errores.voucherPie}>
                  <Input value={form.voucherPie} maxLength={300} placeholder="Gracias por viajar con nosotros" onChange={e => poner('voucherPie', e.target.value)} />
                </FormField>
              </CardBody>
            </Card>

            <div className="flex justify-end">
              <Button onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar cambios'}</Button>
            </div>
          </div>

          <Card className="xl:sticky xl:top-4 xl:self-start">
            {/* El botón vive junto a la vista previa: abajo del formulario largo quedaba fuera de la pantalla. */}
            <CardHeader actions={
              <Button size="sm" variant="outline" onClick={verPrevia} disabled={generando}>
                {generando ? <Loader2 size={14} className="animate-spin" /> : <Eye size={14} />} {previa ? 'Actualizar' : 'Ver vista previa'}
              </Button>
            }>Vista previa del voucher</CardHeader>
            <CardBody>
              {previa
                ? <iframe title="Vista previa del voucher" src={previa} className="h-[75vh] w-full rounded-lg border border-gray-border dark:border-slate-700" />
                : (
                  <div className="flex flex-col items-center gap-3 py-16 text-center text-sm text-slate-500">
                    <p>Mira cómo queda el voucher con los cambios, antes de guardarlos.</p>
                    <Button onClick={verPrevia} disabled={generando}>
                      {generando ? <Loader2 size={16} className="animate-spin" /> : <Eye size={16} />} Ver vista previa
                    </Button>
                  </div>
                )}
            </CardBody>
          </Card>
        </div>
      )}
    </div>
  );
}
