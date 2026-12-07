import { ChevronDown, ChevronUp, Link2, Pencil, Plus, Trash2 } from "lucide-react";
import { SectionHeading } from "../../ui/SectionHeading";
import * as LuIcons from "react-icons/lu";
import { SALE_PRODUCTS, SaleProductId, AppData } from "../../../types";
import type { WizardFormData, SetField } from "../wizardData";
import { paymentsWithoutLine } from "../wizard/allocationLines";
import { useOptionalToast } from "../../../context/ToastContext";
import { 
  INITIAL_TICKET, 
  INITIAL_HOTEL, 
  INITIAL_INSURANCE, 
  INITIAL_PLAN, 
  INITIAL_CHECKIN, 
  INITIAL_MIGRATION, 
  INITIAL_SIMCARD, 
  INITIAL_CAR_RENTAL, 
  INITIAL_FINCA, 
  INITIAL_TOUR,
  INITIAL_CRUISE,
  INITIAL_CONVENTION,
  INITIAL_RESTAURANT, 
  INITIAL_VISA, 
  INITIAL_PASSPORT, 
  INITIAL_PET_SERVICE 
} from "../wizardData";

function ProductIcon({ name, size = 20, className = "" }: { name: string; size?: number; className?: string }) {
  const IconComponent = (LuIcons as any)[name];
  if (!IconComponent) return null;
  return <IconComponent size={size} className={className} />;
}

// Las listas del formulario se eligen por categoría en tiempo de ejecución: la clave y el valor ya no se ligan en el tipo.
type FijarGenerico = (clave: keyof WizardFormData, valor: unknown) => void;

interface Props {
  form: WizardFormData;
  set: SetField;
  data: AppData;
  errors: Record<string, string>;
  toggleProduct: (id: SaleProductId) => void;
  actions: {
    showOtherProducts: boolean;
    setShowOtherProducts: (v: boolean) => void;
    activeForm: SaleProductId | null;
    activeIdx: number | null;
    openForm: (type: SaleProductId | null, idx: number | null) => void;
  };
}

export function Step2Products({ form, set, data, errors, toggleProduct, actions }: Props) {
  const toast = useOptionalToast();
  const {
    showOtherProducts, setShowOtherProducts,
    activeForm, activeIdx,
    openForm
  } = actions;

  const client = form.clientData;

  const mainProducts = SALE_PRODUCTS.filter((p) =>
    ["ticket", "hotel", "insurance", "plan"].includes(p.id)
  );
  const otherProducts = SALE_PRODUCTS.filter(
    (p) => !["ticket", "hotel", "insurance", "plan"].includes(p.id)
  );

  const handleAddAnotherProduct = (productId: SaleProductId, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    let targetKey: keyof WizardFormData | null = null;
    let initialFn: any = null;

    switch (productId) {
      case "ticket": targetKey = "tickets"; initialFn = INITIAL_TICKET; break;
      case "hotel": targetKey = "hotels"; initialFn = INITIAL_HOTEL; break;
      case "insurance": targetKey = "insurances"; initialFn = INITIAL_INSURANCE; break;
      case "plan": targetKey = "plans"; initialFn = INITIAL_PLAN; break;
      case "checkin": targetKey = "checkIns"; initialFn = INITIAL_CHECKIN; break;
      case "migration": targetKey = "migrations"; initialFn = INITIAL_MIGRATION; break;
      case "simcard": targetKey = "simCards"; initialFn = INITIAL_SIMCARD; break;
      case "car": targetKey = "carRentals"; initialFn = INITIAL_CAR_RENTAL; break;
      case "finca": targetKey = "fincas"; initialFn = INITIAL_FINCA; break;
      case "tour": targetKey = "tours"; initialFn = INITIAL_TOUR; break;
      case "cruise": targetKey = "cruises"; initialFn = INITIAL_CRUISE; break;
      case "convention": targetKey = "conventions"; initialFn = INITIAL_CONVENTION; break;
      case "restaurant": targetKey = "restaurants"; initialFn = INITIAL_RESTAURANT; break;
      case "visa": targetKey = "visas"; initialFn = INITIAL_VISA; break;
      case "passport": targetKey = "passports"; initialFn = INITIAL_PASSPORT; break;
      case "pet": targetKey = "petServices"; initialFn = INITIAL_PET_SERVICE; break;
    }

    if (targetKey && initialFn) {
      if (!form.selectedProducts.includes(productId)) {
        toggleProduct(productId);
      }
      const currentItems = [...((form[targetKey] as unknown[] | undefined) || [])];
      const newItem = initialFn(client);
      const newIdx = currentItems.length;
      currentItems.push(newItem);
      (set as FijarGenerico)(targetKey, currentItems);
      openForm(productId, newIdx);
    }
  };

  const handleProductClick = (productId: SaleProductId) => {
    const isSelected = form.selectedProducts.includes(productId);
    
    if (!isSelected) {
      toggleProduct(productId);
    }

    let targetKey: keyof WizardFormData | null = null;
    let initialFn: any = null;

    switch (productId) {
      case "ticket": targetKey = "tickets"; initialFn = INITIAL_TICKET; break;
      case "hotel": targetKey = "hotels"; initialFn = INITIAL_HOTEL; break;
      case "insurance": targetKey = "insurances"; initialFn = INITIAL_INSURANCE; break;
      case "plan": targetKey = "plans"; initialFn = INITIAL_PLAN; break;
      case "checkin": targetKey = "checkIns"; initialFn = INITIAL_CHECKIN; break;
      case "migration": targetKey = "migrations"; initialFn = INITIAL_MIGRATION; break;
      case "simcard": targetKey = "simCards"; initialFn = INITIAL_SIMCARD; break;
      case "car": targetKey = "carRentals"; initialFn = INITIAL_CAR_RENTAL; break;
      case "finca": targetKey = "fincas"; initialFn = INITIAL_FINCA; break;
      case "tour": targetKey = "tours"; initialFn = INITIAL_TOUR; break;
      case "cruise": targetKey = "cruises"; initialFn = INITIAL_CRUISE; break;
      case "convention": targetKey = "conventions"; initialFn = INITIAL_CONVENTION; break;
      case "restaurant": targetKey = "restaurants"; initialFn = INITIAL_RESTAURANT; break;
      case "visa": targetKey = "visas"; initialFn = INITIAL_VISA; break;
      case "passport": targetKey = "passports"; initialFn = INITIAL_PASSPORT; break;
      case "pet": targetKey = "petServices"; initialFn = INITIAL_PET_SERVICE; break;
    }

    if (targetKey && initialFn) {
      const currentItems = (form[targetKey] as unknown[] | undefined) || [];
      if (currentItems.length === 0) {
        const newItem = initialFn(client);
        (set as FijarGenerico)(targetKey, [newItem]);
        openForm(productId, 0);
      } else {
        openForm(productId, 0);
      }
    }
  };

  const getActiveItems = () => {
    const items: { id: SaleProductId; label: string; count: number; icon: string }[] = [];
    
    SALE_PRODUCTS.forEach(p => {
      let count = 0;
      switch (p.id) {
        case "ticket": count = form.tickets.length; break;
        case "hotel": count = form.hotels.length; break;
        case "insurance": count = form.insurances.length; break;
        case "plan": count = form.plans.length; break;
        case "checkin": count = form.checkIns.length; break;
        case "migration": count = form.migrations.length; break;
        case "simcard": count = form.simCards.length; break;
        case "car": count = form.carRentals.length; break;
        case "finca": count = form.fincas.length; break;
        case "tour": count = form.tours.length; break;
        case "cruise": count = form.cruises.length; break;
        case "convention": count = form.conventions.length; break;
        case "restaurant": count = form.restaurants.length; break;
        case "visa": count = form.visas.length; break;
        case "passport": count = form.passports.length; break;
        case "pet": count = form.petServices.length; break;
      }
      if (count > 0) {
        items.push({ id: p.id, label: p.label, count, icon: p.icon });
      }
    });
    return items;
  };

  const counts = Object.fromEntries(getActiveItems().map((i) => [i.id, i.count])) as Partial<Record<SaleProductId, number>>;

  // Rejilla compacta de icono y nombre (spec 064): el tipo de servicio se elige por lo que es, sin fotos
  // ni efectos. El elegido se marca con borde y fondo `highlight-soft`, y su contador dice cuántos lleva.
  // Función y no componente: un componente declarado aquí dentro se volvería a montar en cada render.
  const renderTile = (product: (typeof SALE_PRODUCTS)[number]) => {
    const selected = form.selectedProducts.includes(product.id);
    const count = counts[product.id] || 0;
    return (
      <button
        key={product.id}
        type="button"
        onClick={() => handleProductClick(product.id)}
        aria-pressed={selected}
        className={`flex w-full items-center gap-3 rounded-lg border px-3 py-3 text-left transition-colors duration-150 ${
          selected
            ? "border-highlight bg-highlight-soft text-highlight-ink"
            : "border-gray-border bg-white text-slate-700 hover:border-slate-400 dark:text-slate-200 dark:hover:border-slate-500"
        }`}
      >
        <ProductIcon name={product.icon} size={18} className={`shrink-0 ${selected ? "text-highlight-ink" : "text-slate-500 dark:text-slate-400"}`} />
        <span className="min-w-0 flex-1 text-sm font-medium leading-tight">{product.label}</span>
        {count > 0 && (
          <span className="shrink-0 rounded-full bg-highlight px-2 py-0.5 text-xs font-semibold tabular-nums text-white dark:text-slate-950" aria-label={`${count} ${count === 1 ? "añadido" : "añadidos"}`}>
            {count}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="space-y-5">
        <SectionHeading description="Selecciona los productos que el cliente desea adquirir.">
          Productos y servicios
        </SectionHeading>

        {errors.products && (
          <p className="text-sm text-red-600 font-medium bg-red-50 px-3 py-2 rounded-lg border border-red-100">
            {errors.products}
          </p>
        )}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {mainProducts.map(renderTile)}
        </div>

        <div>
          <button
            type="button"
            onClick={() => setShowOtherProducts(!showOtherProducts)}
            aria-expanded={showOtherProducts}
            className="flex items-center gap-1.5 rounded-lg text-sm font-semibold text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white"
          >
            {showOtherProducts ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
            Otros productos y servicios
          </button>

          {showOtherProducts && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-3">
              {otherProducts.map(renderTile)}
            </div>
          )}
        </div>

        {/* Resumen en tiempo real: la venta es costo de proveedor + ganancia + IVA (ver useSaleCalculations). */}
        <div className="bg-white border border-gray-border rounded-xl p-4">
          <SectionHeading as="h4" description="Se actualiza al agregar servicios.">Resumen de la venta</SectionHeading>

          <div className="mb-3">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Venta total</p>
            <p className="text-2xl sm:text-3xl font-bold tabular-nums text-[var(--color-text-main)]">
              ${(Number(form.total) || 0).toLocaleString("es-CO")}
            </p>
          </div>

          <dl className="grid grid-cols-3 gap-2 border-t border-gray-border pt-3">
            <div className="rounded-xl border border-gray-100 dark:border-slate-700 px-3 py-2.5">
              <dt className="text-xs font-semibold text-gray-500 dark:text-slate-400">Costo proveedor</dt>
              <dd className="text-sm font-bold tabular-nums text-rose-600 dark:text-rose-400">
                ${(Number(form.supplierCost) || 0).toLocaleString("es-CO")}
              </dd>
            </div>
            <div className="rounded-xl border border-gray-100 dark:border-slate-700 px-3 py-2.5">
              <dt className="text-xs font-semibold text-gray-500 dark:text-slate-400">Ganancia</dt>
              <dd className="text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                ${(Number(form.ta) || 0).toLocaleString("es-CO")}
              </dd>
            </div>
            <div className="rounded-xl border border-gray-100 dark:border-slate-700 px-3 py-2.5">
              <dt className="text-xs font-semibold text-gray-500 dark:text-slate-400">IVA</dt>
              <dd className="text-sm font-bold tabular-nums text-amber-600 dark:text-amber-400">
                ${(Number(form.iva) || 0).toLocaleString("es-CO")}
              </dd>
            </div>
          </dl>
        </div>

        {/* Selected Services Summary */}
        <div>
          <SectionHeading>Servicios en esta venta</SectionHeading>
          
          <div className="space-y-2">
            {(() => {
              const allItems: any[] = [];
              SALE_PRODUCTS.forEach(p => {
                let itemsList: any[] = [];
                let targetKey = "";
                switch (p.id) {
                  case "ticket": itemsList = form.tickets; targetKey = "tickets"; break;
                  case "hotel": itemsList = form.hotels; targetKey = "hotels"; break;
                  case "insurance": itemsList = form.insurances; targetKey = "insurances"; break;
                  case "plan": itemsList = form.plans; targetKey = "plans"; break;
                  case "checkin": itemsList = form.checkIns; targetKey = "checkIns"; break;
                  case "migration": itemsList = form.migrations; targetKey = "migrations"; break;
                  case "simcard": itemsList = form.simCards; targetKey = "simCards"; break;
                  case "car": itemsList = form.carRentals; targetKey = "carRentals"; break;
                  case "finca": itemsList = form.fincas; targetKey = "fincas"; break;
                  case "tour": itemsList = form.tours; targetKey = "tours"; break;
                  case "cruise": itemsList = form.cruises; targetKey = "cruises"; break;
                  case "convention": itemsList = form.conventions; targetKey = "conventions"; break;
                  case "restaurant": itemsList = form.restaurants; targetKey = "restaurants"; break;
                  case "visa": itemsList = form.visas; targetKey = "visas"; break;
                  case "passport": itemsList = form.passports; targetKey = "passports"; break;
                  case "pet": itemsList = form.petServices; targetKey = "petServices"; break;
                }
                
                itemsList.forEach((item, idx) => {
                  allItems.push({
                    productId: p.id,
                    label: p.label,
                    icon: p.icon,
                    idx,
                    targetKey,
                    linkedToPlanIndex: (item as any).linkedToPlanIndex,
                    // Try to get a descriptive name from the item data
                    detail: (item as any).hotelName || (item as any).planName || (item as any).shipName || (item as any).passengerName || (item as any).passengerInfo?.name || (item as any).petName || (item as any).ownerName || (item as any).mainDriver || "Información pendiente"
                  });
                });
              });

              if (allItems.length === 0) {
                return (
                  <div className="rounded-xl border border-dashed border-gray-border px-6 py-8 text-center">
                    <p className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1">Aún no hay servicios</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                      Elige un tipo de servicio arriba (tiquetería, hotelería, paquetes…) para agregar el primero a esta venta.
                    </p>
                  </div>
                );
              }

              return (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {allItems.map((item, i) => (
                    <div key={`${item.productId}-${item.idx}`} className="flex items-center justify-between p-3 bg-white rounded-lg border border-gray-border">
                      <div className="flex items-center gap-3 overflow-hidden">
                        <ProductIcon name={item.icon} size={16} className="shrink-0 text-slate-500 dark:text-slate-400" />
                        <div className="truncate">
                          <div className="flex items-center gap-1.5">
                            <p className="text-sm font-semibold text-[var(--color-text-main)] truncate">{item.label} #{item.idx + 1}</p>
                            {item.linkedToPlanIndex !== undefined && item.linkedToPlanIndex !== null && (
                              <span className="text-xs bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300 px-1.5 py-0.5 rounded font-semibold shrink-0">
                                <Link2 size={12} aria-hidden="true" className="inline -mt-0.5 mr-1" /> Paquete #{item.linkedToPlanIndex + 1}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-500 truncate">{item.detail}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openForm(item.productId, item.idx)}
                          className="p-1.5 hover:bg-gray-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-lg transition-colors"
                          title="Editar"
                          aria-label={`Editar ${item.label} #${item.idx + 1}`}
                        >
                          <Pencil size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const nextItems = [...(form as any)[item.targetKey]];
                            nextItems.splice(item.idx, 1);
                            set(item.targetKey, nextItems);

                            // Los abonos ya repartidos siguen a su servicio; los que iban a este se vacían (6a).
                            const { payments, cleared } = paymentsWithoutLine(form, item.targetKey, item.idx);
                            if ((form.payments || []).length > 0) set("payments", payments);
                            if (cleared.length > 0) {
                              toast?.info(cleared.length === 1
                                ? `El abono ${cleared[0]} iba a este servicio: vuelve a repartirlo en el paso de pago.`
                                : `Los abonos ${cleared.join(", ")} iban a este servicio: vuelve a repartirlos en el paso de pago.`);
                            }
                            
                            // If it was the last item, deselect the product
                            if (nextItems.length === 0) {
                              toggleProduct(item.productId);
                            }
                            
                            // Close active form if we just deleted it
                            if (activeForm === item.productId && activeIdx === item.idx) {
                              openForm(null, null);
                            }
                          }}
                          className="p-1.5 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 rounded-lg transition-colors"
                          title="Eliminar"
                          aria-label={`Eliminar ${item.label} #${item.idx + 1}`}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}

            {/* Botones para agregar múltiples ítems (Tiquete 2, Hotel 2, Tour 2, etc.) */}
            {form.selectedProducts.length > 0 && (
              <div className="pt-4 space-y-2">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Agregar otro del mismo tipo (un segundo tiquete, otro hotel…):
                </p>
                <div className="flex flex-wrap gap-2">
                  {SALE_PRODUCTS.filter(p => form.selectedProducts.includes(p.id)).map(p => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={(e) => handleAddAnotherProduct(p.id, e)}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-gray-border rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5"
                    >
                      <Plus size={14} aria-hidden="true" />
                      <span>{p.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
  );
}
