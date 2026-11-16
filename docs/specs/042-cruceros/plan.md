# Plan — Spec 042, cruceros

**Stack:** igual que el resto (Express 5, Prisma 6, CommonJS; React 19 + TS). Sin dependencias nuevas.
`tour` es la categoría más parecida (proveedor + fechas + pasajeros + `canBeChild`) y sirve de plantilla
en casi todos los archivos.

## Mapa de archivos

| Archivo | Responsabilidad |
|---|---|
| `backend/prisma/migrations/<ts>_cruceros/migration.sql` | `ALTER TYPE "ProductCategory" ADD VALUE 'cruise'`; `CREATE TABLE "prod_cruceros"` con sus FKs (simple + compuesta con `empresa_id`), RLS y grants — mismo patrón que `prod_tours` |
| `backend/prisma/schema.prisma` | `cruise` en `enum ProductCategory`; `model prod_cruceros`; relación inversa en `detalle_venta` |
| `backend/src/catalog/products.js` | `PRODUCT_INCLUDES.cruise`, `PRODUCT_TRANSFORMS.cruise`, `META.cruise` — de ahí sale solo `CATALOG`/`SLUGS`/`CHILD_SLUGS`, y con eso ya queda validado en `sales.schema.js`/`quotes.schema.js` (los dos leen `productArrays.js`, que arma su lista desde `SLUGS`) |
| `backend/src/services/ventaProductos.js` | entrada en `CATEGORIAS` (`campo: 'cruiseData'`, `categoria: 'cruise'`, `tabla: 'prod_cruceros'`, `fila`, `personas`) |
| `backend/src/services/voucher/secciones.js` | entrada en `SECCIONES` (`['cruiseData', 'CRUCEROS', campos])`) |
| `backend/CLAUDE.md` | una línea en "Las 15 categorías..." (pasan a ser 16) |
| `frontend/src/types/index.tsx` | `SaleProductId` += `"cruise"`; `SALE_PRODUCTS` += entrada; `CruiseData`; `Sale.cruiseData?` |
| `frontend/src/components/sales/wizardData.ts` | `WizardFormData.cruises: CruiseData[]`; `INITIAL_CRUISE()`; `cruises: []` en el estado inicial |
| `frontend/src/components/sales/forms/CruiseForm.tsx` | nuevo — campos propios, itinerario repetible (como las paradas de un tour, no como los tramos de un tiquete: sin aeropuertos ni asientos), pasajeros, `FinancialSection` |
| `frontend/src/components/sales/steps/Step2Products.tsx` | caso `"cruise"` en los ~4 `switch` que ya tiene cada categoría |
| `frontend/src/components/sales/wizard/ProductFormsModal.tsx` | caso `"cruise"` en los mismos ~4 `switch`, más el render de `<CruiseForm>` |
| `frontend/src/components/sales/detail/serviceShapes.tsx` | forma de solo lectura (`label`, `Icono`, `resumen`, `Detalle`) |
| `frontend/src/hooks/useSaleCalculations.ts` | `addProductTotals(form.cruises)` |
| `frontend/src/components/sales/NewSaleWizard.tsx` | `cruiseData: form.cruises.length > 0 ? form.cruises : undefined` |
| `frontend/src/pages/Quotes.tsx` | entrada en `CATEGORIA_A_ARRAY` |

## Decisiones técnicas que no están en `spec.md`

- **El itinerario no es una tabla de tramos como la de un tiquete.** Un tramo de vuelo tiene origen,
  destino, aerolínea y asiento por pasajero; una parada de crucero es solo puerto + fecha, sin asiento.
  En el formulario es una lista que se agrega/quita (`+`/papelera), igual de simple que la lista de
  paradas que ya maneja cualquier array dinámico del asistente — no hace falta el componente de tramos
  de `TicketForm.tsx`.
- **`ALTER TYPE ... ADD VALUE` y `CREATE TABLE` en la misma migración es seguro aquí** porque
  `prod_cruceros` no tiene ninguna columna de ese enum — el valor nuevo nunca se usa dentro de la misma
  transacción en que se agrega (la única restricción real de Postgres).
- **Sin `EXTRAS.cruise` en `products.schema.js`.** `tour` tampoco valida sus campos propios con un enum
  o una regla especial más allá de lo que ya cubre `SOBRE` (dinero, pasajeros) — los de crucero
  (naviera, barco, categoría de camarote) son del mismo tipo: texto libre, sin una regla de negocio que
  imponer todavía.
- **`PRODUCT_IMAGES` no lleva entrada para `cruise`** — esa constante solo tiene las 4 categorías
  "principales" (ticket/hotel/insurance/plan) para la tarjeta grande del asistente; `cruise` va en
  "Otros", como `tour`.
