import { useEffect, useRef, useState } from 'react';
import { Bell, Building2, FileText, Loader2 } from 'lucide-react';
import { PageHeader } from '../components/ui/PageHeader';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import * as api from '../api';
import type { PerfilEmpresa } from '../api';
import { changedCount, fieldErrorsOf, TAB_OF_FIELD, toChanges, toForm, type ProfileForm } from '../components/companyProfile/profileForm';
import { CompanyDataTab } from '../components/companyProfile/CompanyDataTab';
import { VoucherTab } from '../components/companyProfile/VoucherTab';
import { NoticesTab } from '../components/companyProfile/NoticesTab';
import { SaveBar } from '../components/companyProfile/SaveBar';

/**
 * Mi empresa (spec 011): los datos de la agencia, su voucher y sus avisos, en pestañas
 * por tema. Cualquiera de la agencia ve los datos; solo su admin edita, aquí mismo, con
 * una barra de guardar que aparece con los cambios. Lo que se configura sale en el
 * voucher que recibe el cliente: la pestaña Voucher lo muestra en vivo y genera el PDF
 * real con lo del formulario, sin guardarlo. El logo y las imágenes del voucher se
 * guardan al subirlos.
 */

type TabId = 'data' | 'voucher' | 'notices';
const TABS = [
  { id: 'data', label: 'Datos de la agencia', icon: Building2 },
  { id: 'voucher', label: 'Voucher', icon: FileText },
  { id: 'notices', label: 'Avisos', icon: Bell },
] as const;
type ImageKind = 'header' | 'footer';

export default function CompanyProfile() {
  const { user, refrescarMarca } = useAuth();
  const toast = useToast();
  const canEdit = user?.role === 'admin' || user?.role === 'superadmin';
  const [tab, setTab] = useState<TabId>('data');
  const [profile, setProfile] = useState<PerfilEmpresa | null>(null);
  const [form, setForm] = useState<ProfileForm | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingImage, setUploadingImage] = useState<ImageKind | null>(null);
  const [removingImage, setRemovingImage] = useState<ImageKind | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const pdfUrlRef = useRef<string | null>(null);
  // Con qué se generó el PDF: si el formulario o las imágenes cambian después, el PDF se marca como viejo.
  const [pdfSignature, setPdfSignature] = useState<string | null>(null);

  useEffect(() => {
    api.getCompanyProfile()
      .then(p => { setProfile(p); setForm(toForm(p)); })
      .catch(() => toast.error('No se pudo cargar el perfil de la empresa'));
    return () => { if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current); };
  }, []);

  // Con cambios sin guardar, cerrar o recargar la pestaña del navegador pide confirmación. Cambiar de
  // pantalla dentro de la aplicación no se puede frenar: el router es un BrowserRouter, sin `useBlocker`.
  useEffect(() => {
    if (!profile || !form || changedCount(form, toForm(profile)) === 0) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [profile, form]);

  if (!profile || !form) {
    return <div className="flex justify-center py-20 text-slate-500"><Loader2 className="animate-spin" aria-label="Cargando" /></div>;
  }

  const set = <K extends keyof ProfileForm>(field: K, value: ProfileForm[K]) => {
    setForm(f => (f ? { ...f, [field]: value } : f));
    // El servidor devuelve los errores de color por campo (colorPrimario…), no como `colores`.
    const cleared = field === 'terminos' ? ['voucherTerminos'] : field === 'colores' ? ['colorPrimario', 'colorAcento', 'colorRealce'] : [field as string];
    setErrors(e => ({ ...e, ...Object.fromEntries(cleared.map(k => [k, ''])) }));
  };

  // Las URLs de las imágenes son firmadas y el servidor las firma de nuevo en cada respuesta: se compara
  // solo la ruta (lleva un hash del contenido), así guardar sin cambiar una imagen no marca el PDF como viejo.
  const imagePath = (url: string | null | undefined) => url?.split('?')[0] ?? null;
  const signature = JSON.stringify([toChanges(form), imagePath(profile.logoUrl), imagePath(profile.voucherEncabezadoImagenUrl), imagePath(profile.voucherPieImagenUrl)]);
  const changes = changedCount(form, toForm(profile));

  // Con un error de otra pestaña, se va a la primera que tenga uno: si no, el aviso no se ve.
  const showErrors = (found: Record<string, string>) => {
    setErrors(found);
    const tabWithError = Object.keys(found).map(f => TAB_OF_FIELD[f]).find(Boolean);
    if (tabWithError && !Object.keys(found).some(f => TAB_OF_FIELD[f] === tab)) setTab(tabWithError);
  };

  const save = async () => {
    setSaving(true);
    try {
      const p = await api.updateCompanyProfile(toChanges(form));
      setProfile(p); setForm(toForm(p)); setErrors({});
      await refrescarMarca();
      toast.success('Cambios guardados');
    } catch (err) {
      showErrors(fieldErrorsOf(err));
      toast.error((err as any)?.response?.data?.error?.message || 'No se pudieron guardar los cambios');
    } finally {
      setSaving(false);
    }
  };

  const discard = () => { setForm(toForm(profile)); setErrors({}); };

  const uploadLogo = async (file: File) => {
    setUploadingLogo(true);
    try {
      setProfile(await api.uploadCompanyProfileLogo(file));
      await refrescarMarca();
      toast.success('Logo actualizado');
    } catch (err) {
      toast.error((err as any)?.response?.data?.error?.message || 'No se pudo subir el logo');
    } finally {
      setUploadingLogo(false);
    }
  };

  const uploadImage = async (kind: ImageKind, file: File) => {
    setUploadingImage(kind);
    try {
      setProfile(kind === 'header' ? await api.uploadVoucherHeaderImage(file) : await api.uploadVoucherFooterImage(file));
      toast.success(kind === 'header' ? 'Imagen de encabezado actualizada' : 'Imagen de pie actualizada');
    } catch (err) {
      toast.error((err as any)?.response?.data?.error?.message || 'No se pudo subir la imagen');
    } finally {
      setUploadingImage(null);
    }
  };

  const removeImage = async (kind: ImageKind) => {
    setRemovingImage(kind);
    try {
      if (kind === 'header') await api.deleteVoucherHeaderImage();
      else await api.deleteVoucherFooterImage();
      setProfile(p => p && ({ ...p, ...(kind === 'header' ? { voucherEncabezadoImagenUrl: null } : { voucherPieImagenUrl: null }) }));
      toast.success(kind === 'header' ? 'Imagen de encabezado quitada' : 'Imagen de pie quitada');
    } catch (err) {
      toast.error((err as any)?.response?.data?.error?.message || 'No se pudo quitar la imagen');
    } finally {
      setRemovingImage(null);
    }
  };

  const generatePdf = async () => {
    setGeneratingPdf(true);
    try {
      const pdf = await api.previewVoucher(toChanges(form));
      if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current);
      pdfUrlRef.current = URL.createObjectURL(pdf);
      setPdfUrl(pdfUrlRef.current);
      setPdfSignature(signature);
      setErrors({});
    } catch (err) {
      // El error de un blob viene como blob: se lee para pintar cada campo.
      const body = (err as any)?.response?.data;
      const json = body instanceof Blob ? JSON.parse(await body.text()) : body;
      showErrors(fieldErrorsOf({ response: { data: json } }));
      setPdfUrl(null);
      toast.error(json?.error?.message || 'No se pudo generar la vista previa');
    } finally {
      setGeneratingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        id="company-profile-header"
        title="Mi empresa"
        description="Los datos de la agencia y cómo se ve el voucher que recibe el cliente."
        // `/empresa` no está en la barra lateral (se entra desde el menú de perfil): getLinkIcon fallaría.
        icon={Building2}
        // Quien no edita solo ve los datos: sin pestañas.
        {...(canEdit ? { tabs: TABS.map(t => ({ ...t, onSelect: () => setTab(t.id) })), activeTab: tab } : {})}
      />

      {!canEdit ? (
        <CompanyDataTab profile={profile} form={form} errors={errors} editable={false} set={set} uploadingLogo={false} onUploadLogo={() => {}} />
      ) : (
        <section
          id="company-profile-header-panel"
          role="tabpanel"
          aria-labelledby={`company-profile-header-tab-${tab}`}
          tabIndex={0}
          className="space-y-6 rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-highlight"
        >
          {tab === 'data' && (
            <CompanyDataTab profile={profile} form={form} errors={errors} editable set={set} uploadingLogo={uploadingLogo} onUploadLogo={uploadLogo} />
          )}
          {tab === 'voucher' && (
            <VoucherTab
              profile={profile}
              form={form}
              errors={errors}
              set={set}
              uploading={uploadingImage}
              removing={removingImage}
              onUpload={uploadImage}
              onRemove={removeImage}
              pdfUrl={pdfUrl}
              pdfStale={pdfSignature !== null && pdfSignature !== signature}
              generatingPdf={generatingPdf}
              onGeneratePdf={generatePdf}
            />
          )}
          {tab === 'notices' && <NoticesTab form={form} errors={errors} set={set} />}

          <SaveBar changes={changes} saving={saving} onSave={save} onDiscard={discard} />
        </section>
      )}
    </div>
  );
}
