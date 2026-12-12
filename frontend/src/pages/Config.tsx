import { ListToolbar } from "../components/ui/ListToolbar";
import { CreateButton } from "../components/ui/CreateButton";
import { DataTable } from '../components/ui/DataTable';
import { PageHeader } from '../components/ui/PageHeader';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { SKELETON } from '../components/ui/Skeleton';
import { 
  Pencil, 
  Trash2,
  Power,
  PowerOff,
  ListTree, 
  Database, 
  Boxes, 
  CreditCard, 
  Coins, 
  IdCard, 
  MapPin, 
  Luggage, 
  Grid, 
  List,
  Compass,
  Eye,
  TriangleAlert } from 'lucide-react';
import { Card, CardBody } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import { FormField, Input, Select } from '../components/ui/Form';
import { TableRow, TableCell } from '../components/ui/Table';
import { useData } from '../context/DataContext';
import { usePermissions } from '../context/PermissionsContext';
import { useAuth } from '../context/AuthContext';
import { ConfigData } from '../types';
import ConfigForms from '../components/config/ConfigForms';
import { findDuplicatePaymentMethod } from '../components/config/PaymentMethodForm';
import { findDuplicateBaggagePlan, baggagePlanName } from '../components/config/BaggageForm';

import { getConfigSection, getConfigItem, updateConfigItem, createConfigItem as addConfigItem, deleteConfigItem, reactivateConfigItem, getSupplierDocumentUrl } from '../api/config';
import { Pagination } from "../components/ui/Pagination";

type ConfigSection = 'cards' | 'paymentMethods' | 'documentTypes' | 'airlines' | 'suppliers' | 'airports' | 'baggage' | 'packages';

import { CatalogDetailModal } from '../components/config/CatalogDetailModal';
import { PaymentSourceDetailPanel } from '../components/config/PaymentSourceDetailPanel';
import { PackageDetail, packageSubtitle } from '../components/config/PackageDetail';
import { PackageClientPrice } from '../components/config/PackageForm';
import { CATALOGS, CATALOGO_POR_ID } from '../components/config/catalogs';
import { getLinkIcon } from '../components/layout/navigation';
import { useDetailPanel } from '../components/layout/useDetailPanel';
import { useToast } from '../context/ToastContext';

/**
 * Los catálogos, su rótulo, su singular y sus columnas viven en
 * `components/config/catalogs.tsx`. Antes estaban repartidos en cuatro listas
 * paralelas aquí mismo —`SECTIONS`, `getHeaders`, `getRow`, `getSingularLabel`—
 * y el desajuste entre dos de ellas es lo que hacía que ninguna de las ocho
 * tablas cuadrara: la cabecera no declaraba la columna de acciones.
 */
type SectionId = string;

const isOptimisticId = (item: any): boolean => {
  if (item === undefined || item === null) return false;
  return item._isOptimistic === true;
};

/**
 * Cada módulo de `/config/:section` es un montaje propio (spec 052): al cambiar
 * de módulo con el submenú o con Atrás, la `key` descarta el estado del
 * anterior. Si no, una eliminación o una edición abiertas sobrevivían al cambio
 * y se confirmaban contra el catálogo nuevo con el id del viejo.
 */
export default function Config() {
  const { section } = useParams();
  return <ConfigCatalog key={section ?? ''} section={section} />;
}

function ConfigCatalog({ section }: { section?: string }) {
  // Antes leía de ConfigContext, una copia del catálogo completamente aparte de
  // la de DataContext —que es la que alimenta los selectores del asistente de
  // venta—. Dar de alta una aerolínea aquí actualizaba esa copia y la del
  // wizard se quedaba con la de antes hasta el siguiente login. Es el mismo bug
  // que ya se corrigió para ventas (ver docs/designs/retirar-rama-sales-datacontext.md),
  // sin aplicar todavía a config.
  const { data, addConfigItem: addContextItem, updateConfigItem: updateContextItem, deleteConfigItem: deleteContextItem, fetchConfig } = useData();
  const config = data.config;
  // El módulo sale de la URL (`/config/:section`): lo elige el submenú de Configuración del sidebar (spec 052).
  const currentSection: SectionId = (CATALOGS.find(catalog => catalog.seccion === section) ?? CATALOGS[0]).id;
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<any>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [formData, setFormData] = useState<any>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  // El elemento entero, no solo su id: la confirmación lo nombra (spec 067).
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string } | null>(null);
  const [viewingPackage, setViewingPackage] = useState<any>(null);
  const [loadingPackageDetail, setLoadingPackageDetail] = useState(false);
  // Un fallo con un paquete (ver, editar, abrir su documento) no es un fallo del catálogo: va en su
  // propio aviso, no en `sectionError`, que reemplaza la tabla entera.
  const [packageNotice, setPackageNotice] = useState<string | null>(null);
  // Cada petición de un paquete lleva su turno: la respuesta que llega cuando ya se cerró el modal o se
  // pidió otro paquete se descarta. Antes reabría el modal cerrado o mostraba el paquete anterior.
  const packageRequest = useRef(0);
  // La fila de la lista no trae vuelo, alojamiento, documento ni el IVA (`listTransform` del backend
  // solo manda lo que se ve en la tabla): ver y editar un paquete piden siempre el item completo.
  const openPackageDetail = async (item: any) => {
    const turn = ++packageRequest.current;
    setPackageNotice(null);
    setViewingPackage(item);
    setLoadingPackageDetail(true);
    try {
      const detail = await getConfigItem('packages', item.id);
      if (turn === packageRequest.current) setViewingPackage(detail);
    } catch {
      if (turn !== packageRequest.current) return;
      setViewingPackage(null);
      setPackageNotice('No se pudo cargar el detalle del paquete. Inténtalo de nuevo.');
    } finally {
      if (turn === packageRequest.current) setLoadingPackageDetail(false);
    }
  };
  const closePackageDetail = () => {
    packageRequest.current++;
    setViewingPackage(null);
    setLoadingPackageDetail(false);
  };
  const [openingDocument, setOpeningDocument] = useState(false);
  // Grande a propósito (igual que en Ventas): el documento trae toda la info del paquete, una
  // miniatura chica no se puede leer.
  const [documentImageUrl, setDocumentImageUrl] = useState<string | null>(null);
  useEffect(() => {
    const packageDocument = viewingPackage?.document;
    if (!packageDocument?.mimeType?.startsWith('image/')) { setDocumentImageUrl(null); return; }
    let alive = true;
    getSupplierDocumentUrl(packageDocument.id)
      .then(({ url }) => { if (alive) setDocumentImageUrl(url); })
      .catch(() => { if (alive) setDocumentImageUrl(null); });
    return () => { alive = false; };
  }, [viewingPackage?.document?.id, viewingPackage?.document?.mimeType]);
  const openPackageDocument = async (documentId: number) => {
    setOpeningDocument(true);
    try {
      const { url } = await getSupplierDocumentUrl(documentId);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch {
      setPackageNotice('No se pudo abrir el documento del paquete. Inténtalo de nuevo.');
    } finally {
      setOpeningDocument(false);
    }
  };
  const [viewingItem, setViewingItem] = useState<any>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [avisoBorrado, setAvisoBorrado] = useState<string | null>(null);
  const [paginatedData, setPaginatedData] = useState<any[]>([]);
  const [paginationMeta, setPaginationMeta] = useState<any>(null);
  const [isSectionLoading, setIsSectionLoading] = useState(false);
  // Un fallo al cargar no es un catálogo vacío: se dice y se deja reintentar.
  const [sectionError, setSectionError] = useState<string | null>(null);

  const { user } = useAuth();
  const def = CATALOGO_POR_ID[currentSection];
  const createLabel = def.createLabel;
  // Los catálogos comunes a todas las agencias: cualquiera con permiso los amplía, pero editar o borrar
  // lo que usan las demás agencias sigue siendo del superadministrador (spec 039).
  const soloLectura = !def.propio && user?.role !== 'superadmin';

  // Los medios de pago se ven y se editan en el panel derecho, como un usuario: el ojo lo abre y el
  // lápiz lo abre ya editando. Se recuerda la fila de cada uno que se abrió por si deja de estar en la
  // página; mientras esté, manda la de la lista, que refleja lo que se acaba de guardar.
  const usesSourcePanel = currentSection === 'cards';
  // Editar en el panel exige el permiso de editar Configuración, además de que el catálogo no sea de solo lectura.
  const { canEdit } = usePermissions();
  const canEditSources = canEdit('config') && !soloLectura;
  const sourcePanel = useDetailPanel(canEditSources);
  const openedSources = useRef<Record<number, any>>({});
  const openSource = (item: any, edit = false) => {
    openedSources.current[item.id] = item;
    sourcePanel.open(item, edit);
  };
  const { error: toastError } = useToast();
  const openDetail = (item: any) => {
    if (def.conDetalle) openPackageDetail(item);
    else if (usesSourcePanel) openSource(item);
    else setViewingItem(item);
  };
  const sourceId = sourcePanel.selectedId;
  const sourceRow = sourceId == null
    ? null
    : paginatedData.find(row => row.id === sourceId) ?? openedSources.current[sourceId] ?? null;
  const saveSource = async (changes: any) => {
    if (sourceId == null) return;
    // Se relanza el error original: el formulario del panel lee `error.details` para pintar cada campo.
    const updated = await updateConfigItem('cards', sourceId, changes);
    openedSources.current[sourceId] = { ...openedSources.current[sourceId], ...changes, ...updated };
    setPaginatedData(prev => prev.map(row => row.id === sourceId ? { ...row, ...changes, ...updated } : row));
    fetchConfig();
  };

  // Orden: sin elegir manda el del servidor, que cada catálogo declara.
  const [orden, setOrden] = useState<{ por: string | null; sentido: 'asc' | 'desc' }>(
    { por: null, sentido: 'asc' },
  );
  const [page, setPage] = useState(1);
  // El valor del filtro que declara el catálogo (`def.filtro`); vacío es «todos».
  const [filtro, setFiltro] = useState('');
  const peticion = useRef(0);
  // `opciones` puede ser una función cuando sale de otro catálogo ya cargado (proveedores en Paquetes, spec 060).
  const opcionesDeFiltro = def.filtro ? (typeof def.filtro.opciones === 'function' ? def.filtro.opciones(config) : def.filtro.opciones) : [];
  // La etiqueta del filtro elegido («Efectivo»), para que la lista vacía no diga que no hay ninguno.
  const filtroActivo = (def.filtro && filtro && opcionesDeFiltro.find(o => o.value === filtro)?.label?.toLowerCase()) || '';

  useEffect(() => { setPage(1); }, [currentSection, searchTerm, orden, filtro]);

  // Al cambiar de catálogo se vacían las filas.
  //
  // Sin esto el esqueleto no aparecía nunca al cambiar de pestaña: la condición
  // es `cargando && filas.length === 0` y las filas seguían siendo las del
  // catálogo anterior. Y no era solo que faltara el efecto — esas filas se
  // pintaban un instante con las columnas del catálogo NUEVO, así que se veían
  // aeropuertos bajo las cabeceras de aerolíneas, con las celdas vacías.
  //
  // La búsqueda y el orden NO vacían: ahí conservar las filas mientras se
  // teclea evita un parpadeo en cada letra, y las columnas son las mismas.
  useEffect(() => {
    setPaginatedData([]);
    setPaginationMeta(null);
    setFiltro('');
  }, [currentSection]);

  // Antes había además `currentData` y `filteredData`: un orden por id y una
  // CUARTA copia de las reglas de búsqueda, esta en el navegador, sobre el
  // catálogo completo que trae `/config/all`. Eran código muerto —
  // `isPaginatedSection` era siempre verdadero porque su lista contenía las
  // ocho secciones— y ahora buscar, ordenar y paginar lo hace el servidor.
  const cargarSeccion = useCallback(async () => {
    const mia = ++peticion.current;
    setIsSectionLoading(true);
    setSectionError(null);
    try {
      const res = await getConfigSection(currentSection, {
        page, perPage: 12,
        search: searchTerm.trim() || undefined,
        sortBy: orden.por || undefined,
        sortOrder: orden.por ? orden.sentido : undefined,
        ...(def.filtro && filtro ? { [def.filtro.clave]: filtro } : {}),
      });
      if (mia !== peticion.current) return;
      setPaginatedData(res?.data || []);
      setPaginationMeta(res?.meta || null);
    } catch (err) {
      if (mia === peticion.current) {
        console.error('[CONFIG_SECTION_LOAD_FAILED]', (err as any)?.message);
        setPaginatedData([]);
        setPaginationMeta(null);
        setSectionError((err as any)?.response?.data?.error?.message || 'No se pudo cargar el catálogo.');
      }
    } finally {
      if (mia === peticion.current) setIsSectionLoading(false);
    }
  }, [currentSection, page, searchTerm, orden, def.filtro, filtro]);

  useEffect(() => {
    const t = setTimeout(cargarSeccion, searchTerm ? 300 : 0);
    return () => clearTimeout(t);
  }, [cargarSeccion, searchTerm]);

  // Primer clic: ascendente. Segundo: descendente. Tercero: vuelta al orden
  // por defecto del catálogo, para poder deshacer sin recargar.
  const ordenarPor = useCallback((clave: string) => {
    setOrden(actual => {
      if (actual.por !== clave) return { por: clave, sentido: 'asc' };
      if (actual.sentido === 'asc') return { por: clave, sentido: 'desc' };
      return { por: null, sentido: 'asc' };
    });
  }, []);

  const handleOpenModal = (item?: any) => {
    // Lo que abre el formulario manda: un paquete que se estaba pidiendo para editar ya no llega tarde encima.
    packageRequest.current++;
    setPackageNotice(null);
    setErrors({});
    setAvisoGuardado(null);
    if (item) {
      setEditingItem(item);
      setFormData({ ...item });
    } else {
      setEditingItem(null);
      setFormData(currentSection === 'cards' ? { status: 'Activo', type: '' } : {});
    }
    setIsModalOpen(true);
  };

  /**
   * Editar un paquete parte del item completo, no de la fila de la lista: al guardar, el servidor
   * borra el vuelo, el hotel, la asistencia y las tarifas y los vuelve a crear con lo que llega, así
   * que editar desde la fila los perdía (y volvía a poner IVA en un paquete sin IVA).
   */
  const openEditModal = async (item: any) => {
    if (currentSection !== 'packages') { handleOpenModal(item); return; }
    const turn = ++packageRequest.current;
    setPackageNotice(null);
    try {
      const detail = await getConfigItem('packages', item.id);
      if (turn === packageRequest.current) handleOpenModal(detail);
    } catch {
      if (turn === packageRequest.current) setPackageNotice('No se pudo cargar el paquete para editarlo. Inténtalo de nuevo.');
    }
  };

  /**
   * Los errores del servidor, puestos en su campo.
   *
   * Antes había aquí un `validate()` de 65 líneas con un switch por sección:
   * una quinta copia de las reglas, y con condiciones MÁS estrictas que la
   * base —exigía web en las aerolíneas y los tres pesos del equipaje, todos
   * nullable— así que el formulario prohibía lo que la base permite. Ahora las
   * reglas viven en `schemas/config.schema.js`, una sola vez, y el 422 trae
   * `details: [{field, message}]` para pintarlas junto a su input.
   *
   * Antes tampoco llegaban: se leía `err.response.data.message` cuando la API
   * devuelve `error.message`, así que el aviso siempre decía "Error
   * desconocido" y el motivo real no se veía nunca.
   */
  const mostrarErrorDelServidor = (err: any, porDefecto: string): string => {
    const payload = err?.response?.data?.error;
    if (Array.isArray(payload?.details) && payload.details.length > 0) {
      setErrors(Object.fromEntries(payload.details.map((d: any) => [d.field, d.message])));
      return payload.details.map((d: any) => d.message).join('. ');
    }
    // El 409 de un único repetido no trae `details`; el del documento de un proveedor (spec 037) va a su campo.
    if (payload?.code === 'DUPLICATE' && /documento/.test(payload?.message || '')) {
      const mensaje = 'Ya existe un proveedor con ese documento';
      setErrors({ docNumber: mensaje });
      return mensaje;
    }
    return payload?.message || err?.message || porDefecto;
  };

  const [avisoGuardado, setAvisoGuardado] = useState<string | null>(null);

  // Una forma de cobro repetida (sin mayúsculas ni tildes) no se envía: el formulario ya lo avisa.
  const duplicatePaymentMethod = currentSection === 'paymentMethods'
    ? findDuplicatePaymentMethod(formData?.name || '', config?.paymentMethods || [], formData?.id ?? null)
    : null;
  // Lo mismo con un plan de equipaje repetido (misma aerolínea y tarifa, spec 067).
  const duplicateBaggagePlan = currentSection === 'baggage'
    ? findDuplicateBaggagePlan(formData || {}, config?.baggage || [], formData?.id ?? null)
    : null;
  const blockedByDuplicate = !!(duplicatePaymentMethod || duplicateBaggagePlan);

  const handleSubmit = async () => {
    if (blockedByDuplicate) return;
    setIsSaving(true);
    setErrors({});
    setAvisoGuardado(null);
    try {
      if (editingItem) {
        const updated = await updateConfigItem(currentSection as ConfigSection, editingItem.id, formData);
        // La respuesta es mínima (spec 034): se combina con la fila, no la reemplaza. Reemplazarla
        // borraba lo que la respuesta no trae, como el número visible o el proveedor del paquete.
        setPaginatedData(prev => prev.map(item => item.id === editingItem.id ? { ...item, ...updated } : item));
        // El proveedor de la fila de un paquete sale de su documento, que pudo cambiar: se relee la página.
        if (currentSection === 'packages') cargarSeccion();
      } else {
        await addConfigItem(currentSection as ConfigSection, formData);
      }
      
      // Al crear se vuelve a la primera página, que es donde el orden por
      // defecto del catálogo pone lo nuevo.
      if (!editingItem) { setPage(1); cargarSeccion(); }
      fetchConfig();
      setIsModalOpen(false);
    } catch (err: any) {
      console.error(err);
      setAvisoGuardado(mostrarErrorDelServidor(err, "No se pudo guardar."));
    } finally {
      setIsSaving(false);
    }
  };

  // Cómo se nombra un elemento en botones y confirmaciones. Un plan de equipaje no tiene nombre: es
  // «Aerolínea - Tarifa», también para distinguir dos planes de la misma aerolínea con el lector de pantalla.
  const itemName = (item: any): string => item.name || baggagePlanName(item.airlineName, item.fareType) || def.singular;

  // Un medio de pago no se borra: el servidor lo desactiva (`DELETE` en `cards`). Reactivarlo es editarlo.
  const deactivates = currentSection === 'cards';
  const [reactivatingId, setReactivatingId] = useState<number | null>(null);
  // Mientras un medio se edita en el panel, su estado lo decide ese formulario: cambiarlo desde la fila
  // lo desharía el guardado del panel, que manda el estado con el que se abrió.
  const editingInPanel = (item: any) => sourceId === item.id && sourcePanel.panelProps.editing;
  const reactivate = async (item: any) => {
    setReactivatingId(item.id);
    try {
      // Solo el estado: reenviar la fila de la lista pisaría lo que otro editó después de cargarla.
      const updated = await reactivateConfigItem('cards', item.id);
      if (openedSources.current[item.id]) openedSources.current[item.id] = { ...openedSources.current[item.id], ...updated };
      setPaginatedData(prev => prev.map(row => row.id === item.id ? { ...row, ...updated } : row));
      fetchConfig();
    } catch (err: any) {
      console.error('[PAYMENT_SOURCE_REACTIVATE_FAILED]', err?.message);
      toastError(err?.response?.data?.error?.message || `No se pudo reactivar «${item.name}».`);
    } finally {
      setReactivatingId(null);
    }
  };

  const handleDelete = (item: any) => {
    setAvisoBorrado(null);
    setDeleteTarget({ id: item.id, name: itemName(item) });
  };

  const confirmDelete = async () => {
    if (deleteTarget !== null) {
      setIsDeleting(true);
      try {
        await deleteConfigItem(currentSection as ConfigSection, deleteTarget.id);
        if (deactivates) {
          // Sigue en la lista, ahora inactivo; el panel abierto lo refleja sin cerrarse.
          const id = deleteTarget.id;
          if (openedSources.current[id]) openedSources.current[id] = { ...openedSources.current[id], status: 'Inactivo' };
          setPaginatedData(prev => prev.map(row => row.id === id ? { ...row, status: 'Inactivo' } : row));
        } else {
          if (sourceId === deleteTarget.id) sourcePanel.close();
          cargarSeccion();
        }
        fetchConfig();
        setDeleteTarget(null);
      } catch (err: any) {
        console.error(err);
        setAvisoBorrado(mostrarErrorDelServidor(err, deactivates ? 'No se pudo desactivar.' : 'No se pudo eliminar.'));
      } finally {
        setIsDeleting(false);
      }
    }
  };





  // Sin retorno temprano: la tabla y la vista de fichas traen su esqueleto.

  return (
    <div className="animate-fade-in space-y-5">
      <PageHeader
        id="config-header"
        title="Configuración"
        description={def.desc}
        icon={getLinkIcon('/config')}
      />

      <section aria-label={def.etiqueta}>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <ListToolbar
          title={def.etiqueta}
          search={{ value: searchTerm, onChange: setSearchTerm, placeholder: `Buscar en ${def.etiqueta.toLowerCase()}` }}
          actions={<CreateButton label={createLabel} onClick={() => handleOpenModal()} />}
          filters={(def.vista === 'fichas' || soloLectura || def.filtro) && <>
            {def.filtro && (
              <select
                aria-label={def.filtro.etiqueta}
                value={filtro}
                onChange={e => setFiltro(e.target.value)}
                // Fondo, borde, radio y foco los pone `.list-toolbar-filters select` (index.css).
                className="px-3 text-sm text-gray-600 focus:outline-none dark:text-slate-300"
              >
                <option value="">{def.filtro.todos}</option>
                {opcionesDeFiltro.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            )}
            {def.vista === 'fichas' && (
            <div className="flex gap-1 text-xs">
              {([
                { por: 'name', etiqueta: 'A–Z', sentido: 'asc' as const },
                { por: 'id', etiqueta: 'Recientes', sentido: 'desc' as const },
              ]).map(o => {
                const activo = orden.por === o.por;
                return (
                  <button
                    key={o.por}
                    onClick={() => setOrden({ por: o.por, sentido: o.sentido })}
                    aria-pressed={activo}
                    className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                      activo
                        ? 'bg-highlight text-white'
                        : 'text-accent hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {o.etiqueta}
                  </button>
                );
              })}
            </div>
          )}
            {soloLectura && <span className="text-xs text-slate-500 dark:text-slate-400">Catálogo común a todas las agencias: lo que crees lo verán todas. Para corregir o borrar un registro, pídeselo a soporte.</span>}
          </>}
        />

        {packageNotice && !viewingPackage && (
          <div className="px-4 pt-4">
            <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <span className="flex items-center gap-2"><TriangleAlert size={16} aria-hidden="true" /> {packageNotice}</span>
              <button type="button" onClick={() => setPackageNotice(null)} className="font-bold underline underline-offset-2 hover:opacity-80">Cerrar aviso</button>
            </div>
          </div>
        )}

        {sectionError ? (
          <div className="p-4">
            <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <span className="flex items-center gap-2"><TriangleAlert size={16} aria-hidden="true" /> {sectionError}</span>
              <button type="button" onClick={cargarSeccion} className="font-bold underline underline-offset-2 hover:opacity-80">Reintentar</button>
            </div>
          </div>
        ) : def.vista === 'fichas' ? (
          <div className="p-4">
            {isSectionLoading && paginatedData.length === 0 ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {Array.from({ length: 6 }, (_, i) => (
                  <div
                    key={i}
                    className={`${SKELETON} h-16 rounded-xl`}
                  />
                ))}
              </div>
            ) : paginatedData.length === 0 ? (
              <div className="py-10 text-center">
                <p className="font-semibold text-slate-700 dark:text-slate-200">
                  {searchTerm.trim()
                    ? `Nada coincide con "${searchTerm.trim()}"`
                    : `Aún no hay ${def.etiqueta.toLowerCase()}`}
                </p>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  {searchTerm.trim()
                    ? 'Prueba con otro término.'
                    : `Crea el primer registro con "${createLabel}".`}
                </p>
              </div>
            ) : (
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {paginatedData.map((item: any) => (
                  <li
                    key={item.id}
                    className={`group flex items-start justify-between gap-2 rounded-xl border border-gray-border px-3 py-2.5 transition-colors hover:border-highlight/60 ${
                      isOptimisticId(item) ? 'opacity-50' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-900 dark:text-white">
                        {item.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2">
                        {/* Solo los catálogos de la agencia llevan número. Los
                            del sistema son los mismos para todas, así que su id
                            no dice nada que le sirva a nadie. */}
                        {def.propio && (
                          <span className="text-xs tabular-nums text-slate-500 dark:text-slate-500">
                            #{item.numero ?? item.id}
                          </span>
                        )}
                        {def.fichaApoyo?.(item)}
                      </div>
                    </div>
                    {/* Las acciones aparecen al pasar por encima o al enfocar
                        con el teclado: con seis fichas, dieciocho botones
                        siempre visibles pesan más que las propias fichas. */}
                    {/* Sin puntero (tablet, móvil) no hay «pasar por encima»: ahí se ven siempre. */}
                    <div className="flex shrink-0 gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                      <button
                        type="button"
                        onClick={() => setViewingItem(item)}
                        title="Ver detalle"
                        aria-label={`Ver el detalle de ${itemName(item)}`}
                        disabled={isOptimisticId(item)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-white"
                      >
                        <Eye size={14} />
                      </button>
                      {!soloLectura && (<>
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        title="Editar"
                        aria-label={`Editar ${itemName(item)}`}
                        disabled={isOptimisticId(item)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-white"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        title="Eliminar"
                        aria-label={`Eliminar ${itemName(item)}`}
                        disabled={isOptimisticId(item)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                      >
                        <Trash2 size={14} />
                      </button>
                      </>)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
        <DataTable
          label={def.etiqueta}
          columns={[
            ...def.columnas.map(column => ({ key: column.clave, label: column.rotulo, sortKey: column.orden, align: column.derecha ? 'right' as const : 'left' as const })),
            { key: 'actions', label: 'Acciones', align: 'right' },
          ]}
          loading={isSectionLoading}
          sort={{ key: orden.por || '', direction: orden.sentido, onChange: ordenarPor }}
          pagination={{ currentPage: paginationMeta?.page || 1, totalPages: paginationMeta?.totalPages || 0, total: paginationMeta?.total || 0, perPage: 12, onPageChange: setPage }}
          emptyMessage={searchTerm.trim()
            ? `Nada coincide con "${searchTerm.trim()}"${filtroActivo ? ` entre los de ${filtroActivo}` : ''}. Prueba con otro término.`
            : filtroActivo
              ? `No hay ${def.etiqueta.toLowerCase()} de ${filtroActivo}. Elige otro tipo o «${def.filtro?.todos}».`
              : `Aún no hay ${def.etiqueta.toLowerCase()}. Crea el primer registro con "${createLabel}".`}
        >
          {paginatedData.map((item: any) => (
            <TableRow
              key={item.id}
              className={`border-t border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40 ${
                isOptimisticId(item) ? 'opacity-50' : ''
              }`}
            >
              {def.columnas.map(col => (
                <TableCell
                  key={col.clave}
                  className={`${col.derecha ? 'text-right' : ''} ${
                    col.clave === 'name' || col.clave === 'airlineName' ? '' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {col.render(item)}
                </TableCell>
              ))}
              <TableCell>
                <div className="flex justify-end gap-1">
                  {(def.detalle || def.conDetalle || usesSourcePanel) && (
                    <button
                      type="button"
                      onClick={() => openDetail(item)}
                      title="Ver detalle"
                      aria-label={`Ver el detalle de ${itemName(item)}`}
                      disabled={isOptimisticId(item)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-white"
                    >
                      <Eye size={14} />
                    </button>
                  )}
                  {!soloLectura && (<>
                  <button
                    type="button"
                    onClick={() => (usesSourcePanel ? openSource(item, true) : openEditModal(item))}
                    title="Editar"
                    aria-label={`Editar ${itemName(item)}`}
                    disabled={isOptimisticId(item)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-white"
                  >
                    <Pencil size={14} />
                  </button>
                  {!deactivates ? (
                  <button
                    type="button"
                    onClick={() => handleDelete(item)}
                    title="Eliminar"
                    aria-label={`Eliminar ${itemName(item)}`}
                    disabled={isOptimisticId(item)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                  >
                    <Trash2 size={14} />
                  </button>
                  ) : item.status === 'Inactivo' ? (
                  <button
                    type="button"
                    onClick={() => reactivate(item)}
                    title={editingInPanel(item) ? 'Termina de editarlo en el panel para reactivarlo' : 'Reactivar'}
                    aria-label={`Reactivar ${itemName(item)}`}
                    disabled={isOptimisticId(item) || reactivatingId === item.id || editingInPanel(item)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-40 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-400"
                  >
                    <Power size={14} />
                  </button>
                  ) : (
                  <button
                    type="button"
                    onClick={() => handleDelete(item)}
                    title={editingInPanel(item) ? 'Termina de editarlo en el panel para desactivarlo' : 'Desactivar'}
                    aria-label={`Desactivar ${itemName(item)}`}
                    disabled={isOptimisticId(item) || editingInPanel(item)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-amber-50 hover:text-amber-700 disabled:opacity-40 dark:hover:bg-amber-950/40 dark:hover:text-amber-400"
                  >
                    <PowerOff size={14} />
                  </button>
                  )}
                  </>)}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </DataTable>
        )}

        {/* Con `total` y `perPage`: sin ellos el paginador no podía decir
            cuántos registros hay, y se ocultaba del todo con una sola página. */}
        {def.vista === 'fichas' && (
        <Pagination
          currentPage={paginationMeta?.page || 1}
          totalPages={paginationMeta?.totalPages || 0}
          total={paginationMeta?.total || 0}
          perPage={12}
          loading={isSectionLoading}
          onPageChange={setPage}
          className="border-t border-slate-200 px-4 py-3 dark:border-slate-800"
        />
        )}
      </div>

      </section>

      <CatalogDetailModal
        def={def}
        item={viewingItem}
        onClose={() => setViewingItem(null)}
        onEditar={soloLectura ? undefined : handleOpenModal}
      />

      {/* `key`: otro medio de pago es otro panel, sin nada del anterior. */}
      <PaymentSourceDetailPanel
        key={sourceId ?? 'none'}
        isOpen={sourceRow != null}
        onClose={sourcePanel.close}
        item={sourceRow}
        onSave={canEditSources ? saveSource : undefined}
        onBackgroundSaveError={toastError}
        {...sourcePanel.panelProps}
      />

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingItem ? `Editar ${def.singular.toLowerCase()}` : createLabel}
        // Formas de cobro: un solo campo con ayuda y sugerencias; 576 px deja el texto en dos líneas
        // y las sugerencias en dos filas (con 384 px se partía en cinco o seis líneas cortas).
        // Medios de pago: el tipo en opciones y tres campos cortos, igual de cómodo a 576 px.
        size={currentSection === 'packages' ? 'xl' : ['paymentMethods', 'cards'].includes(currentSection) ? 'form' : 'lg'}
        footer={
          <>
            {currentSection === 'packages' && <PackageClientPrice rates={formData.rates} />}
            <Button variant="outline" onClick={() => setIsModalOpen(false)} disabled={isSaving}>Cancelar</Button>
            <Button onClick={handleSubmit} disabled={isSaving || blockedByDuplicate}>
              {isSaving ? 'Guardando...' : editingItem ? 'Guardar cambios' : 'Crear'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {avisoGuardado && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {avisoGuardado}
            </p>
          )}
          <ConfigForms 
            section={currentSection} 
            formData={formData} 
            setFormData={setFormData} 
            errors={errors} 
            setErrors={setErrors} 
            data={{ config }} 
          />
        </div>
      </Modal>

      <Modal
        isOpen={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title={`${deactivates ? 'Desactivar' : 'Eliminar'} ${def.singular.toLowerCase()}`}
        footer={
          <>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={isDeleting}>Cancelar</Button>
            {deactivates ? (
              <Button onClick={confirmDelete} disabled={isDeleting}>
                {isDeleting ? 'Desactivando…' : 'Desactivar'}
              </Button>
            ) : (
              <Button variant="danger" onClick={confirmDelete} disabled={isDeleting}>
                {isDeleting ? 'Eliminando…' : 'Eliminar'}
              </Button>
            )}
          </>
        }
      >
        {/* Por su nombre, no por su id: en los catálogos comunes el id no le dice nada a nadie. Si algo lo usa,
            el servidor responde 409 y el motivo sale en `avisoBorrado`. */}
        {deactivates ? (
          <p className="text-sm text-slate-700 dark:text-slate-200">
            <strong className="font-semibold text-slate-900 dark:text-white">«{deleteTarget?.name}»</strong> dejará de
            ofrecerse al registrar pagos a proveedores y comisionistas. Lo ya pagado con él se conserva, y puedes
            reactivarlo cuando quieras.
          </p>
        ) : (
          <p className="text-sm text-slate-700 dark:text-slate-200">
            Se eliminará <strong className="font-semibold text-slate-900 dark:text-white">«{deleteTarget?.name}»</strong> del
            catálogo de {def.etiqueta.toLowerCase()}. No se puede deshacer.
          </p>
        )}
        {avisoBorrado && (
          <p role="alert" className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {avisoBorrado}
          </p>
        )}
      </Modal>

      <Modal
        isOpen={viewingPackage !== null}
        onClose={closePackageDetail}
        title={viewingPackage?.name || 'Paquete'}
        subtitle={packageSubtitle(viewingPackage)}
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={closePackageDetail}
              className="rounded-lg px-3 py-1.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cerrar
            </button>
            {!soloLectura && (
              <button
                type="button"
                // Mientras carga, `viewingPackage` es la fila de la lista: editarla perdería el detalle.
                disabled={loadingPackageDetail}
                onClick={() => { const p = viewingPackage; closePackageDetail(); handleOpenModal(p); }}
                className="rounded-lg bg-highlight px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Editar
              </button>
            )}
          </div>
        }
      >
        {viewingPackage && packageNotice && (
          <p role="alert" className="mb-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            <TriangleAlert size={16} aria-hidden="true" className="shrink-0" /> {packageNotice}
          </p>
        )}
        {viewingPackage && (
          <PackageDetail
            pkg={viewingPackage}
            loading={loadingPackageDetail}
            documentImageUrl={documentImageUrl}
            openingDocument={openingDocument}
            onOpenDocument={openPackageDocument}
          />
        )}
      </Modal>
    </div>
  );
}
