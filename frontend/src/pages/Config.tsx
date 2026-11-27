import { ListToolbar } from "../components/ui/ListToolbar";
import { CreateButton } from "../components/ui/CreateButton";
import { DataTable } from '../components/ui/DataTable';
import { PageHeader } from '../components/ui/PageHeader';
import { useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { SKELETON } from '../components/ui/Skeleton';
import { Pencil, Trash2, PlaneTakeoff, Building2, Eye, TriangleAlert, FileText, ExternalLink } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import { TableRow, TableCell } from '../components/ui/Table';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import ConfigForms from '../components/config/ConfigForms';
import { findDuplicatePaymentMethod } from '../components/config/PaymentMethodForm';
import { describeBaggage } from '../components/config/OwnPackageForm';
import { PackagePriceSummary } from '../components/config/PackagePriceSummary';
import { SectionHeading } from '../components/ui/SectionHeading';

import { getConfigSection, getConfigItem, updateConfigItem, createConfigItem as addConfigItem, deleteConfigItem, getSupplierDocumentUrl } from '../api/config';
import { formatCurrency, formatMealPlan } from '../utils/formatters';
import { Pagination } from "../components/ui/Pagination";

type ConfigSection = 'cards' | 'paymentMethods' | 'documentTypes' | 'airlines' | 'suppliers' | 'airports' | 'baggage' | 'packages';

import { CatalogDetailModal } from '../components/config/CatalogDetailModal';
import { CATALOGS, CATALOGO_POR_ID, PACKAGE_ORIGINS } from '../components/config/catalogs';
import { getLinkIcon } from '../components/layout/navigation';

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

/** Una fila `dt`/`dd` del detalle de un paquete — mismo lenguaje visual que `CatalogDetailModal`. */
function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="text-sm text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="min-w-0 text-sm text-slate-800 dark:text-slate-100 text-right">{value}</dd>
    </div>
  );
}

function ConfigCatalog({ section }: { section?: string }) {
  // Antes leía de ConfigContext, una copia del catálogo completamente aparte de
  // la de DataContext —que es la que alimenta los selectores del asistente de
  // venta—. Dar de alta una aerolínea aquí actualizaba esa copia y la del
  // wizard se quedaba con la de antes hasta el siguiente login. Es el mismo bug
  // que ya se corrigió para ventas (ver docs/designs/retirar-rama-sales-datacontext.md),
  // sin aplicar todavía a config.
  const { data, fetchConfig } = useData();
  const config = data.config;
  // El módulo sale de la URL (`/config/:section`): lo elige el submenú de Configuración del sidebar (spec 052).
  const currentSection: SectionId = (CATALOGS.find(catalog => catalog.seccion === section) ?? CATALOGS[0]).id;
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<any>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [formData, setFormData] = useState<any>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [deleteItemId, setDeleteItemId] = useState<number | null>(null);
  const [viewingPackage, setViewingPackage] = useState<any>(null);
  const [openingDocument, setOpeningDocument] = useState(false);
  // El error va dentro del detalle: en la página quedaba detrás de la ventana, sin verse.
  const [documentError, setDocumentError] = useState('');
  const openPackageDocument = async (documentId: number) => {
    setOpeningDocument(true);
    setDocumentError('');
    try {
      const { url } = await getSupplierDocumentUrl(documentId);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch {
      setDocumentError('No se pudo abrir el documento. Inténtalo de nuevo.');
    } finally {
      setOpeningDocument(false);
    }
  };
  const [viendoItem, setViendoItem] = useState<any>(null);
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
  // Los catálogos comunes a todas las agencias solo los escribe el superadministrador (spec 039).
  const soloLectura = !def.propio && user?.role !== 'superadmin';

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

  /**
   * El paquete completo, para verlo o editarlo. El listado es ligero (sin hotel, vuelo, incluidos ni documento)
   * y el servidor rehace las secciones de un paquete con lo que recibe al guardar: editar desde la fila ligera
   * las borraba. `originLocked`: un paquete vendido no cambia de origen (spec 060).
   */
  const [packageError, setPackageError] = useState<string | null>(null);
  const loadFullPackage = async (item: any) => {
    setPackageError(null);
    try {
      const full = await getConfigItem('packages', item.id);
      return {
        ...full, numero: item.numero, fullDetail: true, originLocked: full.unused === false,
      };
    } catch (err: any) {
      setPackageError(err?.response?.data?.error?.message || 'No se pudo cargar el paquete');
      return null;
    }
  };

  const openPackageDetail = async (item: any) => {
    const full = await loadFullPackage(item);
    setDocumentError('');
    if (full) setViewingPackage(full);
  };

  const handleOpenModal = async (item?: any) => {
    setErrors({});
    setAvisoGuardado(null);
    if (item) {
      const full = currentSection === 'packages' && !item.fullDetail ? await loadFullPackage(item) : item;
      if (!full) return;
      setEditingItem(full);
      setFormData({ ...full });
    } else {
      setEditingItem(null);
      setFormData(currentSection === 'cards' ? { status: 'Activo', type: '' } : currentSection === 'packages' ? { origin: 'own' } : {});
    }
    setIsModalOpen(true);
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

  const handleSubmit = async () => {
    if (duplicatePaymentMethod) return;
    setIsSaving(true);
    setErrors({});
    setAvisoGuardado(null);
    try {
      if (editingItem) {
        const updated = await updateConfigItem(currentSection as ConfigSection, editingItem.id, formData);
        setPaginatedData(prev => prev.map(item => item.id === editingItem.id ? updated : item));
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

  const handleDelete = (id: number) => {
    setAvisoBorrado(null);
    setDeleteItemId(id);
  };

  const confirmDelete = async () => {
    if (deleteItemId !== null) {
      setIsDeleting(true);
      try {
        await deleteConfigItem(currentSection as ConfigSection, deleteItemId);
        cargarSeccion();
        fetchConfig();
        setDeleteItemId(null);
      } catch (err: any) {
        console.error(err);
        setAvisoBorrado(mostrarErrorDelServidor(err, "No se pudo eliminar."));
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
          actions={!soloLectura && <CreateButton label={createLabel} onClick={() => handleOpenModal()} />}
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
            {soloLectura && <span className="text-xs text-slate-500 dark:text-slate-400">Catálogo común a todas las agencias. Si falta algo, pídeselo a soporte.</span>}
          </>}
        />

        {packageError && (
          <div className="px-4 pt-4">
            <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <span className="flex items-center gap-2"><TriangleAlert size={16} aria-hidden="true" /> {packageError}</span>
              <button type="button" onClick={() => setPackageError(null)} className="font-bold underline underline-offset-2 hover:opacity-80">Cerrar</button>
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
                    : soloLectura ? 'Este catálogo todavía no tiene registros.' : `Crea el primer registro con "${createLabel}".`}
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
                    <div className="flex shrink-0 gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => setViendoItem(item)}
                        title="Ver detalle"
                        aria-label={`Ver el detalle de ${item.name}`}
                        disabled={isOptimisticId(item)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-white"
                      >
                        <Eye size={14} />
                      </button>
                      {!soloLectura && (<>
                      <button
                        type="button"
                        onClick={() => handleOpenModal(item)}
                        title="Editar"
                        aria-label={`Editar ${item.name}`}
                        disabled={isOptimisticId(item)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-white"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item.id)}
                        title="Eliminar"
                        aria-label={`Eliminar ${item.name}`}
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
              : `Aún no hay ${def.etiqueta.toLowerCase()}.${soloLectura ? '' : ` Crea el primer registro con "${createLabel}".`}`}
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
                  {(def.detalle || def.conDetalle) && (
                    <button
                      type="button"
                      onClick={() => (def.conDetalle ? openPackageDetail(item) : setViendoItem(item))}
                      title="Ver detalle"
                      aria-label={`Ver el detalle de ${item.name}`}
                      disabled={isOptimisticId(item)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-white"
                    >
                      <Eye size={14} />
                    </button>
                  )}
                  {!soloLectura && (<>
                  <button
                    type="button"
                    onClick={() => handleOpenModal(item)}
                    title="Editar"
                    aria-label={`Editar ${item.name || item.airlineName}`}
                    disabled={isOptimisticId(item)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-white"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    title="Eliminar"
                    aria-label={`Eliminar ${item.name || item.airlineName}`}
                    disabled={isOptimisticId(item)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                  >
                    <Trash2 size={14} />
                  </button>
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
        item={viendoItem}
        onClose={() => setViendoItem(null)}
        onEditar={soloLectura ? undefined : handleOpenModal}
      />

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingItem ? `Editar ${def.singular.toLowerCase()}` : createLabel}
        // Formas de cobro: un solo campo con ayuda y sugerencias; 576 px deja el texto en dos líneas
        // y las sugerencias en dos filas (con 384 px se partía en cinco o seis líneas cortas).
        // Medios de pago: el tipo en opciones y tres campos cortos, igual de cómodo a 576 px.
        size={currentSection === 'packages' ? 'xl' : currentSection === 'paymentMethods' || currentSection === 'cards' ? 'form' : 'lg'}
        footer={
          <>
            <Button variant="outline" onClick={() => setIsModalOpen(false)} disabled={isSaving}>Cancelar</Button>
            <Button onClick={handleSubmit} disabled={isSaving || !!duplicatePaymentMethod}>
              {isSaving ? 'Guardando...' : editingItem ? 'Guardar cambios' : `Crear ${def.singular.toLowerCase()}`}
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

      {/* Premium Custom Delete Confirmation Modal */}
      <Modal
        isOpen={deleteItemId !== null}
        onClose={() => setDeleteItemId(null)}
        title="Confirmar Eliminación"
        footer={
          <div className="flex gap-2 w-full justify-end">
            <Button variant="outline" onClick={() => setDeleteItemId(null)} disabled={isDeleting}>
              No, cancelar
            </Button>
            <Button variant="danger" onClick={confirmDelete} disabled={isDeleting} className="bg-red-600 hover:bg-red-700 text-white font-semibold">
              {isDeleting ? 'Eliminando...' : 'Sí, eliminar registro'}
            </Button>
          </div>
        }
      >
        <div className="text-center p-4">
          <div className="w-16 h-16 bg-red-50 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4 animate-bounce">
            <Trash2 size={28} />
          </div>
          <h3 className="text-lg font-bold text-gray-800 mb-2">
            ¿Estás absolutamente seguro?
          </h3>
          <p className="text-sm text-gray-500 mb-4 max-w-sm mx-auto">
            Esta acción es irreversible. Se eliminará de forma permanente el elemento con ID <strong className="text-gray-700 font-mono">#{deleteItemId}</strong> del catálogo de <strong className="text-primary">{def.etiqueta.toLowerCase()}</strong>.
          </p>
          {avisoBorrado && (
            <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {avisoBorrado}
            </p>
          )}
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-left flex items-start gap-3">
            <TriangleAlert size={20} aria-hidden="true" className="text-amber-600" />
            <p className="text-xs text-amber-700 leading-relaxed font-semibold">
              Nota: Asegúrate de que este elemento no esté siendo referenciado por tiquetes o ventas activas del sistema.
            </p>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={viewingPackage !== null}
        onClose={() => setViewingPackage(null)}
        title={viewingPackage?.name || 'Paquete'}
        // El origen y el destino en la cabecera: sin ellos había que deducir el tipo por los campos (spec 065).
        subtitle={viewingPackage ? [
          PACKAGE_ORIGINS.find(o => o.value === (viewingPackage.origin === 'supplier' ? 'supplier' : 'own'))?.label,
          viewingPackage.destination,
        ].filter(Boolean).join(' · ') : undefined}
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setViewingPackage(null)}>Cerrar</Button>
            <Button onClick={() => { const p = viewingPackage; setViewingPackage(null); handleOpenModal(p); }}>
              Editar paquete
            </Button>
          </div>
        }
      >
        {viewingPackage && (viewingPackage.origin === 'supplier' ? (
          // Spec 065: el precio con el mismo desglose del formulario. El IVA se suma sobre la ganancia; antes decía
          // «Incluido», como si ya estuviera dentro.
          <div className="space-y-6 px-1 py-1">
            <section>
              <SectionHeading as="h3" className="!mb-1">Paquete</SectionHeading>
              <dl className="divide-y divide-gray-border">
                <DetailRow label="Destino" value={viewingPackage.destination || '—'} />
                <DetailRow label="Proveedor" value={viewingPackage.supplierName || '—'} />
                <DetailRow
                  label="Documento"
                  value={viewingPackage.document ? (
                    <button
                      type="button"
                      disabled={openingDocument}
                      aria-busy={openingDocument}
                      title={viewingPackage.document.name}
                      onClick={() => openPackageDocument(viewingPackage.document.id)}
                      className="inline-flex max-w-[18rem] items-center gap-1.5 rounded-lg border border-gray-border px-2.5 py-1 text-sm text-[var(--color-text-main)] transition-colors hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60 dark:hover:bg-slate-800"
                    >
                      <FileText size={14} aria-hidden="true" className="shrink-0 text-slate-500 dark:text-slate-400" />
                      <span className="truncate">{viewingPackage.document.name}</span>
                      <ExternalLink size={13} aria-hidden="true" className="shrink-0 text-slate-500 dark:text-slate-400" />
                      <span className="sr-only">(se abre en una pestaña nueva)</span>
                    </button>
                  ) : <span className="text-slate-500 dark:text-slate-400">Sin documento</span>}
                />
              </dl>
              {documentError && <p role="alert" className="mt-1 text-sm text-rose-600 dark:text-rose-400">{documentError}</p>}
            </section>
            <section>
              <SectionHeading as="h3" className="!mb-1">Precio</SectionHeading>
              <PackagePriceSummary
                supplierCost={Number(viewingPackage.rates?.supplierCost) || 0}
                profit={Number(viewingPackage.rates?.ta) || 0}
                withIva={viewingPackage.rates?.incluyeIva !== false}
              />
            </section>
          </div>
        ) : (
          <div className="space-y-6 px-1 py-1">
            <dl className="divide-y divide-slate-200 dark:divide-slate-800">
              <DetailRow label="Destino" value={viewingPackage.destination || '-'} />
              <DetailRow label="Duración" value={`${viewingPackage.nights || 0} noches`} />
            </dl>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  <PlaneTakeoff size={14} className="inline mr-1.5 -mt-0.5" /> Vuelo
                </h3>
                <dl className="divide-y divide-slate-200 dark:divide-slate-800">
                  <DetailRow label="Aerolínea" value={viewingPackage.flight?.airline || '-'} />
                  <DetailRow label="Ruta" value={viewingPackage.flight?.route || '-'} />
                  <DetailRow label="Equipaje" value={describeBaggage(viewingPackage.flight?.baggagePlan, config.baggage || [])} />
                </dl>
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  <Building2 size={14} className="inline mr-1.5 -mt-0.5" /> Alojamiento
                </h3>
                <dl className="divide-y divide-slate-200 dark:divide-slate-800">
                  <DetailRow label="Hotel" value={viewingPackage.accommodation?.hotel || '-'} />
                  <DetailRow label="Tipo" value={viewingPackage.accommodation?.hotelType || '-'} />
                  <DetailRow label="Régimen" value={formatMealPlan(viewingPackage.accommodation?.mealPlan)} />
                </dl>
              </div>
            </div>

            <section>
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">Servicios incluidos</h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">{viewingPackage.includedServices || 'No especificado'}</p>
            </section>
            <section>
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">No incluye</h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">{viewingPackage.notIncluded || 'No especificado'}</p>
            </section>
            <dl className="divide-y divide-slate-200 dark:divide-slate-800">
              <DetailRow label="Tarifa adulto" value={formatCurrency(viewingPackage.rates?.adult || 0)} />
              <DetailRow label="Tarifa menor" value={formatCurrency(viewingPackage.rates?.child || 0)} />
              <DetailRow
                label="Asistencia médica"
                value={viewingPackage.medicalAssistance?.amountUsd
                  ? `${viewingPackage.medicalAssistance.amountUsd} USD / ${viewingPackage.medicalAssistance.coverageDays || 0} días`
                  : 'No especificado'}
              />
            </dl>
          </div>
        ))}
      </Modal>
    </div>
  );
}
