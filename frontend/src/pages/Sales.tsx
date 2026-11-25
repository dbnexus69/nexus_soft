import { ListToolbar } from "../components/ui/ListToolbar";
import { CreateButton } from "../components/ui/CreateButton";
import { useState, useMemo, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import * as api from "../api";
import {
  ShoppingBag,
  Receipt,
  TrendingUp,
  CheckCircle2,
  CreditCard,
  FileText,
  Loader2,
  X,
} from "lucide-react";
import { Card } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";
import { Button } from "../components/ui/Button";
import { Modal } from "../components/ui/Modal";
import { useData } from "../context/DataContext";
import { useSalesContext } from "../context/SalesContext";
import { useClientsContext } from "../context/ClientsContext";
import { useAuth } from "../context/AuthContext";
import { usePermissions } from "../context/PermissionsContext";
import { formatSaleId, formatCurrency, formatDate, formatId, todayInBogota } from "../utils/formatters";
import { Sale } from "../types";
import { DatePicker } from "../components/sales/forms/TicketForm";
import NewSaleWizard from "../components/sales/NewSaleWizard";
import SaleDetailModal from "../components/sales/SaleDetailModal";
import SalePaymentsModal from "../components/sales/SalePaymentsModal";
import SalesTable from "../components/sales/SalesTable";
import StatCard from "../components/ui/StatCard";
import CreditDashboard from "../components/sales/CreditDashboard";
import { getLinkIcon } from '../components/layout/navigation';

export default function Sales() {
  const { data } = useData(); // para airports, config, etc.
  const {
    sales,
    meta,
    loading: salesLoading,
    error: salesError,
    fetchSales,
    searchTerm,
    setSearchTerm,
    statusFilter,
    setStatusFilter,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    page,
    setPage,
    handleUpdateSale: updateSale,
    handleVoidSale: voidSale,
    handleRegisterPayment: registerCreditPayment,
    handleDeletePayment: deleteSalePayment,
    handleToggleReviewStatus: updateReviewStatus
  } = useSalesContext();
  const { fetchClients } = useClientsContext();
  const { user, isAdmin, marca } = useAuth();
  const { canCreate, scopeOf } = usePermissions();
  // Editar (cobrar) y anular según su alcance (spec 020): todas, o solo las que atendió.
  const puedeSobre = (accion: "edit" | "delete", sale: Sale) => {
    const alcance = scopeOf("sales", accion);
    return alcance === "all" || (alcance === "own" && sale.asesorId === user?.id);
  };
  const [isPaymentsOpen, setIsPaymentsOpen] = useState(false);
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  // Al convertir una cotización en venta (spec 007): Quotes.tsx ya dejó el borrador en
  // localStorage y navegó aquí con `?fromQuote=<id>`. Se abre el asistente una sola vez y
  // se limpia el parámetro, para que recargar la página no lo vuelva a abrir.
  const [fromQuoteId, setFromQuoteId] = useState<number | undefined>(undefined);
  const [paymentsSale, setPaymentsSale] = useState<Sale | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [salesDetails, setSalesDetails] = useState<Record<number, Sale>>({});
  const [showSuccess, setShowSuccess] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  // La pestaña viaja en la URL: así se puede enlazar directamente a la cartera
  // —lo hace el desglose del panel— y el botón de atrás del navegador funciona.
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: 'list' | 'credit' = searchParams.get('tab') === 'credit' ? 'credit' : 'list';
  const setActiveTab = (tab: 'list' | 'credit') => {
    const siguiente = new URLSearchParams(searchParams);
    if (tab === 'credit') siguiente.set('tab', 'credit');
    else siguiente.delete('tab');
    setSearchParams(siguiente, { replace: true });
  };
  const [voidConfirm, setVoidConfirm] = useState<Sale | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [isVoiding, setIsVoiding] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);
  const [voucherSale, setVoucherSale] = useState<Sale | null>(null);
  const [isPdfGenerating, setIsPdfGenerating] = useState(false);
  const [isSendingVoucher, setIsSendingVoucher] = useState(false);
  // Lo que puede ir aparte del PDF de la venta, cada cosa con su casilla desmarcada por defecto: el documento del
  // catálogo que quien lo subió marcó como enviable (spec 060) y los vouchers de la reserva (spec 062). Solo PDF e
  // imágenes; un Word queda interno.
  const [sendableDocuments, setSendableDocuments] = useState(0);
  const [sendableVouchers, setSendableVouchers] = useState(0);
  const [includeSupplierDocuments, setIncludeSupplierDocuments] = useState(false);
  const [includeReservationVouchers, setIncludeReservationVouchers] = useState(false);
  type SignedFile = { name: string; fileName: string; url: string };
  const [extraLinks, setExtraLinks] = useState<{ documents: SignedFile[]; vouchers: SignedFile[] } | null>(null);

  useEffect(() => {
    setIncludeSupplierDocuments(false);
    setIncludeReservationVouchers(false);
    setExtraLinks(null);
    setSendableDocuments(0);
    setSendableVouchers(0);
    if (!voucherSale) return;
    let alive = true;
    // Sin las listas, el diálogo sigue como antes: voucher solo.
    api.getSaleSupplierDocuments(voucherSale.id)
      .then(docs => { if (alive) setSendableDocuments(docs.filter(d => d.sendable).length); })
      .catch(err => console.warn('[SUPPLIER_DOCUMENTS_LOAD_FAILED]', err?.message));
    api.listProductVouchers(voucherSale.id)
      .then(list => { if (alive) setSendableVouchers(list.filter(v => SENDABLE_TYPES.includes(v.mimeType)).length); })
      .catch(err => console.warn('[PRODUCT_VOUCHERS_LOAD_FAILED]', err?.message));
    return () => { alive = false; };
  }, [voucherSale]);
  const voucherExtras = { includeSupplierDocuments, includeReservationVouchers };

  // Búsqueda, estado, fechas, orden y alcance por rol los resuelve el servidor.
  // La tabla pinta la página que recibe, sin volver a filtrarla.
  const filteredSales = sales;

  // La búsqueda se escribe aquí y viaja al servidor cuando se deja de teclear: antes cada tecla lanzaba
  // una petición. Sin espacios a los lados; el tope (100) es el mismo que valida el backend.
  const [busqueda, setBusqueda] = useState(searchTerm);
  useEffect(() => {
    const espera = setTimeout(() => {
      const limpia = busqueda.trim();
      if (limpia !== searchTerm) setSearchTerm(limpia);
    }, 350);
    return () => clearTimeout(espera);
  }, [busqueda]);

  // Fechas: "Desde" no pasa de "Hasta" ni de hoy, y "Hasta" no baja de "Desde" ni pasa de hoy: el calendario no
  // ofrece esos días y una fecha escrita incompleta, inexistente o fuera de rango se avisa debajo del campo y no
  // se aplica (`DatePicker`). "Hoy" es el día de Bogotá, el mismo con que filtra el servidor.
  const hoy = todayInBogota();
  const [errorFechas, setErrorFechas] = useState<string | null>(null);
  const rangoAlReves = !!startDate && !!endDate && startDate > endDate;
  const mensajeFechas = errorFechas || (rangoAlReves ? 'La fecha "Hasta" no puede ser anterior a "Desde".' : null);

  useEffect(() => {
    fetchSales();
  }, [fetchSales]);

  useEffect(() => {
    fetchClients();
  }, [fetchClients]);



  // Eliminamos el prefetch silencioso para evitar peticiones "fantasma" que colapsan la red y el backend.
  // La carga detallada se hará estrictamente "On Demand" (bajo demanda) cuando el usuario pase el mouse o haga click.

  // Sin prefetch: la tabla no pide detalle. El modal carga la cabecera al abrirse
  // y cada categoría de producto cuando el usuario la despliega.

  const canManagePayments = (sale: Sale): boolean => {
    // El permiso se llama `sales.edit` porque así está guardado en
    // `permisos_rol`, y es el que el backend exige para cobrar; lo que se
    // gestiona aquí son abonos, y solo si queda algo por cobrar.
    if (!puedeSobre("edit", sale)) return false;
    return sale.status !== "pagado" && sale.status !== "anulado";
  };

  const handleOpenNewSale = () => {
    setIsWizardOpen(true);
  };

  useEffect(() => {
    const q = searchParams.get('fromQuote');
    if (!q) return;
    setFromQuoteId(Number(q));
    setIsWizardOpen(true);
    const siguiente = new URLSearchParams(searchParams);
    siguiente.delete('fromQuote');
    setSearchParams(siguiente, { replace: true });
    // Solo al montar: el efecto limpia el parámetro que lo disparó.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleOpenPayments = (sale: Sale) => {
    if (!canManagePayments(sale)) return;
    setPaymentsSale(sale);
    setIsPaymentsOpen(true);
  };

  const handleViewDetail = (sale: Sale) => {
    setSelectedSale(sale);
    setIsDetailOpen(true);
  };

  const handleDownloadVoucher = (sale: Sale) => setVoucherSale(sale);

  // El voucher lo genera y lo guarda el servidor (spec 011): descargar es abrir una URL firmada y enviar no lleva cuerpo.
  const executeDownloadPDF = async () => {
    if (!voucherSale) return;
    setIsPdfGenerating(true);
    try {
      const { url, supplierDocuments = [], reservationVouchers = [] } = await api.getVoucherUrl(voucherSale.id, voucherExtras);
      // Navegar a la URL y no `window.open`: tras el `await` ya no cuenta como clic del usuario y el bloqueador
      // de ventanas emergentes lo frenaba en silencio. La URL responde como adjunto, así que la página no se va.
      window.location.assign(url);
      // Los demás archivos se bajan uno a uno desde el diálogo: abrir varias descargas a la vez también lo
      // frenaría el navegador.
      if (supplierDocuments.length || reservationVouchers.length) setExtraLinks({ documents: supplierDocuments, vouchers: reservationVouchers });
      else setVoucherSale(null);
    } catch (err: any) {
      setSuccessMessage(err?.response?.data?.error?.message || 'No se pudo generar el voucher');
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 4000);
    } finally {
      setIsPdfGenerating(false);
    }
  };

  const executeSendVoucher = async () => {
    if (!voucherSale) return;
    setIsSendingVoucher(true);
    try {
      const { enviadoA } = await api.sendVoucher(voucherSale.id, voucherExtras);
      setSuccessMessage(`Voucher enviado a ${enviadoA}`);
      setVoucherSale(null);
    } catch (err: any) {
      setSuccessMessage(err?.response?.data?.error?.message || 'Error al enviar el voucher');
    } finally {
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 4000);
      setIsSendingVoucher(false);
    }
  };

  const handleVoidSale = async () => {
    if (!voidConfirm || !voidReason.trim() || isVoiding) return;
    setIsVoiding(true);
    try {
      await voidSale(voidConfirm.id, voidReason);
      setSuccessMessage(`Venta #${formatSaleId(voidConfirm.numero ?? voidConfirm.id)} anulada correctamente`);
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 3000);
      setVoidConfirm(null);
      setVoidReason("");
    } catch {
      setSuccessMessage(`Error al anular la venta #${formatSaleId(voidConfirm.numero ?? voidConfirm.id)}`);
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 3000);
    } finally {
      setIsVoiding(false);
    }
  };

  // Sin retorno temprano: la tabla trae su esqueleto y el alto no salta.

  return (
    <div className="space-y-6 relative">
      {showConfetti && (
        <div className="fixed inset-0 pointer-events-none z-[200] flex justify-center">
          {[...Array(20)].map((_, i) => (
            <div
              key={i}
              className="animate-confetti absolute top-0 text-2xl"
              style={{
                left: `${Math.random() * 100}%`,
                animationDelay: `${Math.random() * 2}s`,
                color: ["#FFD700", "#FF4500", "#00BFFF", "#32CD32", "#FF69B4"][
                  Math.floor(Math.random() * 5)
                ],
              }}
            >
              ★
            </div>
          ))}
        </div>
      )}

      {showSuccess && (
        <div className="fixed top-20 right-6 z-[200] bg-green-50 border border-green-200 text-green-700 px-6 py-4 rounded-xl shadow-xl flex items-center gap-3 animate-slide-in-right">
          <div className="bg-green-500 text-white rounded-full p-1">
            <CheckCircle2 size={18} />
          </div>
          <div>
            <p className="font-bold text-sm">Operación Exitosa</p>
            <p className="text-xs opacity-90">{successMessage}</p>
          </div>
        </div>
      )}

      <PageHeader
        id="sales-header"
        title="Gestión de ventas"
        description="Consulta tus ventas y gestiona los pagos de tus clientes."
        icon={getLinkIcon('/sales')}
        activeTab={activeTab}
        tabs={[
          { id: 'list', label: 'Ventas', icon: FileText, onSelect: () => setActiveTab('list') },
          { id: 'credit', label: 'Cobros', icon: CreditCard, onSelect: () => setActiveTab('credit') },
        ]}
      />

      <section id="sales-header-panel" role="tabpanel" aria-labelledby={`sales-header-tab-${activeTab}`} tabIndex={0} className="rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-highlight">
      {activeTab === 'list' ? (
        <>
          <Card className="animate-fade-in !rounded-[28px] overflow-hidden border-slate-200/50 dark:border-slate-800/70 bg-slate-100/60 dark:bg-[#151722]">
            <ListToolbar
              title={scopeOf('sales', 'view') === 'own' ? 'Mis ventas' : 'Todas las ventas'}
              search={{ value: busqueda, onChange: setBusqueda, onClear: () => { setBusqueda(''); setSearchTerm(''); }, placeholder: 'Buscar por cliente, asesor, comisionista o número', label: 'Buscar ventas por cliente, asesor, comisionista o número', maxLength: 100 }}
              actions={canCreate('sales') && <CreateButton label="Nueva venta" onClick={handleOpenNewSale} />}
              filters={<>
                <select
                    aria-label="Filtrar por estado"
                    value={statusFilter || "all"}
                    onChange={e => setStatusFilter(e.target.value)}
                    className="text-sm border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 bg-slate-50 dark:bg-[#1c1d26] text-slate-600 dark:text-slate-300 focus:outline-none focus:ring-2 focus:ring-[#8D99AE]/25 w-full lg:w-auto cursor-pointer"
                  >
                    <option value="all">Todos los estados</option>
                    <option value="pagado">Finalizado</option>
                    <option value="abonado">Abonado</option>
                    <option value="credito">En Crédito</option>
                    <option value="anulado">Anulado</option>
                  </select>
                  <div className="flex flex-col gap-1 w-full lg:w-auto">
                  <div
                    className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full lg:w-auto"
                    role="group"
                    aria-label="Rango de fechas"
                    aria-describedby={mensajeFechas ? "error-rango-fechas" : undefined}
                  >
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      <label htmlFor="sales-date-from" className="text-xs font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">Desde:</label>
                      <div className="w-full sm:w-36">
                        <DatePicker
                          id="sales-date-from"
                          value={startDate}
                          onChange={(v) => { setErrorFechas(null); setStartDate(v); }}
                          max={endDate && endDate < hoy ? endDate : hoy}
                          triggerError={setErrorFechas}
                          fieldName="Fecha Inicial"
                          popoverDirection="down"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      <label htmlFor="sales-date-to" className="text-xs font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">Hasta:</label>
                      <div className="w-full sm:w-36">
                        <DatePicker
                          id="sales-date-to"
                          value={endDate}
                          onChange={(v) => { setErrorFechas(null); setEndDate(v); }}
                          min={startDate || undefined}
                          max={hoy}
                          triggerError={setErrorFechas}
                          fieldName="Fecha Final"
                          popoverDirection="down"
                        />
                      </div>
                    </div>
                    {(startDate || endDate) && (
                      <button 
                        aria-label="Limpiar fechas"
                        onClick={() => { setErrorFechas(null); setStartDate(""); setEndDate(""); }}
                        className="text-red-500 dark:text-red-300 hover:text-red-600 p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/50 flex items-center justify-center h-[38px] w-[38px] shrink-0 border border-red-100 dark:border-red-900/40 transition-colors shadow-sm"
                        title="Limpiar fechas"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                  {mensajeFechas && (
                    <p id="error-rango-fechas" role="alert" className="text-xs font-medium text-red-600 dark:text-red-300">
                      {mensajeFechas}
                    </p>
                  )}
                  </div>
              </>}
            />
            {salesError && (
              <p role="alert" className="mx-4 mb-3 rounded-xl bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-sm text-red-700 dark:text-red-300">
                {salesError}
              </p>
            )}

              <SalesTable
                loading={salesLoading}
                pagination={{ currentPage: meta.page, totalPages: meta.totalPages, total: meta.total, perPage: meta.perPage, onPageChange: setPage }}
                sales={filteredSales}
                onViewDetail={handleViewDetail}
                onDownloadVoucher={handleDownloadVoucher}
                onManagePayments={handleOpenPayments}
                onDelete={(sale) => setVoidConfirm(sale)}
                canManagePayments={canManagePayments}
                canVoid={(sale) => puedeSobre("delete", sale)}
                isAdmin={isAdmin}
                onReviewStatusChange={scopeOf("sales", "edit") !== "all" ? undefined : (saleId, isReviewed) => {
                  // Revisar es solo de quien edita ventas en 'all' (spec 025, H1): sin ese alcance no se ofrece el control.
                  updateReviewStatus(saleId, isReviewed)
                    .then(() => {
                      setSuccessMessage("Estado de revisión actualizado");
                      setShowSuccess(true);
                      setTimeout(() => setShowSuccess(false), 3000);
                    })
                    .catch((err: any) => {
                      const msg = err.response?.data?.error?.message || "Error al actualizar estado";
                      setSuccessMessage(msg);
                      setShowSuccess(true);
                      setTimeout(() => setShowSuccess(false), 4000);
                    });
                }}
              />
          </Card>
        </>
      ) : (
        <CreditDashboard />
      )}

      </section>

      {/* ===== WIZARD MODAL (Nueva Venta) ===== */}
      <Modal
        isOpen={isWizardOpen}
        onClose={() => setIsWizardOpen(false)}
        title="Nueva Venta"
        size="panel"
      >
        <NewSaleWizard
          fromQuoteId={fromQuoteId}
          onClose={() => { setIsWizardOpen(false); setFromQuoteId(undefined); }}
          onSuccess={(msg) => {
            setFromQuoteId(undefined);
            setSuccessMessage(msg);
            setShowSuccess(true);
            setShowConfetti(true);
            setTimeout(() => setShowConfetti(false), 3000);
            setTimeout(() => setShowSuccess(false), 3000);
          }}
        />
      </Modal>

      {/* ===== ABONOS ===== */}
      <SalePaymentsModal
        isOpen={isPaymentsOpen}
        onClose={() => setIsPaymentsOpen(false)}
        sale={paymentsSale}
        puedeBorrarAbonos={scopeOf("sales", "edit") === "all"}
        onUpdateSale={updateSale}
        onRegisterPayment={(saleId, amount, method, reference) => registerCreditPayment(Number(saleId), { amount, method, reference })}
        onDeletePayment={(saleId, paymentId) => deleteSalePayment(saleId, paymentId)}
        onDownloadVoucher={handleDownloadVoucher}
      />

      {/* ===== DETAIL MODAL (Ver Detalle) ===== */}
      {/* El detalle de cada servicio se despliega dentro de este modal: ya no
          hay un segundo modal por categoría. */}
      <SaleDetailModal
        isOpen={isDetailOpen}
        onClose={() => setIsDetailOpen(false)}
        selectedSale={salesDetails[selectedSale?.id || 0] || selectedSale}
      />

      {/* ===== CONFIRMAR ANULACIÓN ===== */}
      <Modal
        isOpen={!!voidConfirm}
        onClose={() => setVoidConfirm(null)}
        title="Anular Venta"
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              className="border-none"
              onClick={() => setVoidConfirm(null)}
              disabled={isVoiding}
            >
              Cancelar
            </Button>
            <Button
              className="bg-red-600 hover:bg-red-700 text-white flex items-center gap-2"
              onClick={handleVoidSale}
              disabled={!voidReason.trim() || isVoiding}
            >
              {isVoiding && <Loader2 size={16} className="animate-spin" />}
              {isVoiding ? "Anulando..." : "Anular Venta"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-gray-600 text-sm">
            ¿Estás seguro de que deseas anular la venta <strong>#{voidConfirm && formatSaleId(voidConfirm.numero ?? voidConfirm.id)}</strong>?
            El registro se conservará pero su estado pasará a "Anulado".
          </p>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Motivo de anulación <span className="text-red-500">*</span>
            </label>
            <textarea
              className="w-full text-sm border border-gray-border rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-primary/20 min-h-[100px]"
              placeholder="Escribe la razón detallada para anular esta venta..."
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      {/* ===== VOUCHER MODAL (Opciones de Voucher) ===== */}
      <Modal
        isOpen={!!voucherSale}
        onClose={() => { if (!isPdfGenerating && !isSendingVoucher) { setVoucherSale(null); } }}
        title="Opciones de Voucher"
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-gray-600 text-sm text-center">
            ¿Qué deseas hacer con el voucher de la venta <strong>#{voucherSale && formatSaleId(voucherSale.numero ?? voucherSale.id)}</strong>?
          </p>
          {!extraLinks && sendableVouchers > 0 && (
            <VoucherExtraOption
              checked={includeReservationVouchers}
              onChange={setIncludeReservationVouchers}
              disabled={isSendingVoucher || isPdfGenerating}
              title={sendableVouchers === 1 ? 'Incluir el voucher de la reserva' : `Incluir los ${sendableVouchers} vouchers de la reserva`}
              hint="Los que se adjuntaron a los servicios de esta venta (PDF e imágenes), como archivos aparte."
            />
          )}
          {!extraLinks && sendableDocuments > 0 && (
            <VoucherExtraOption
              checked={includeSupplierDocuments}
              onChange={setIncludeSupplierDocuments}
              disabled={isSendingVoucher || isPdfGenerating}
              title={sendableDocuments === 1 ? 'Incluir el documento del proveedor (catálogo)' : `Incluir los ${sendableDocuments} documentos del proveedor (catálogo)`}
              hint="El que se adjuntó al paquete en Configuración y se marcó como enviable al cliente, como archivo aparte."
            />
          )}
          {extraLinks && (
            <div className="space-y-3 rounded-xl border border-gray-200 p-3 text-sm dark:border-slate-700">
              <p className="font-medium text-gray-800 dark:text-slate-100">El voucher se está descargando. Los demás archivos:</p>
              {[{ title: 'Vouchers de la reserva', files: extraLinks.vouchers }, { title: 'Documento del proveedor (catálogo)', files: extraLinks.documents }]
                .filter(group => group.files.length > 0)
                .map(group => (
                  <div key={group.title}>
                    <p className="text-xs font-medium text-gray-600 dark:text-slate-300">{group.title}</p>
                    <ul className="mt-1 space-y-1">
                      {group.files.map(d => (
                        <li key={d.url}>
                          <a href={d.url} className="text-primary underline underline-offset-2 hover:opacity-80 dark:text-accent">{d.name}</a>
                          {d.fileName !== d.name ? <span className="text-xs text-gray-500 dark:text-slate-400"> · {d.fileName}</span> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              <p className="text-xs text-gray-500 dark:text-slate-400">Los enlaces vencen en 5 minutos.</p>
            </div>
          )}
          <div className="flex flex-col gap-3 mt-4">
            <Button
              className="w-full bg-primary hover:bg-primary/90 text-white flex justify-center items-center gap-2"
              onClick={executeSendVoucher}
              disabled={isSendingVoucher || isPdfGenerating}
            >
              {isSendingVoucher ? (
                <><Loader2 size={16} className="animate-spin" /> Enviando...</>
              ) : (
                <>Enviar al Cliente</>
              )}
            </Button>
            <Button
              variant="outline"
              className="w-full flex justify-center items-center gap-2"
              onClick={executeDownloadPDF}
              disabled={isPdfGenerating || isSendingVoucher}
            >
              {isPdfGenerating ? (
                <><Loader2 size={16} className="animate-spin" /> Generando PDF...</>
              ) : (
                <>&#8595; Descargar Voucher</>
              )}
            </Button>
            <Button
              variant="outline"
              className="w-full text-gray-500 mt-2 border-none"
              onClick={() => { setVoucherSale(null); }}
              disabled={isSendingVoucher || isPdfGenerating}
            >
              {extraLinks ? 'Cerrar' : 'Cancelar'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* COMPONENTE OCULTO PARA GENERAR PDF - usa la venta completa cargada del API */}
    </div>
  );
}

// Los tipos que se pueden enviar al cliente, los mismos del servidor (`utils/supplierDocument.js::isSendable`).
const SENDABLE_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

/** Una casilla del diálogo del voucher para incluir archivos aparte del PDF de la venta (specs 060 y 062). */
function VoucherExtraOption({ checked, onChange, disabled, title, hint }: {
  checked: boolean; onChange: (v: boolean) => void; disabled: boolean; title: string; hint: string;
}) {
  return (
    <label className="flex items-start gap-3 rounded-xl border border-gray-200 p-3 text-sm dark:border-slate-700">
      <input
        type="checkbox"
        checked={checked}
        onChange={e => onChange(e.target.checked)}
        disabled={disabled}
        className="mt-0.5 h-4 w-4 accent-primary"
      />
      <span>
        <span className="block font-medium text-gray-800 dark:text-slate-100">{title}</span>
        <span className="block text-xs text-gray-500 dark:text-slate-400">{hint}</span>
      </span>
    </label>
  );
}
