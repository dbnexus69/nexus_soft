import type { ReactNode } from 'react';
import type { PackageOrigin } from '../../types';
import { ExternalLink } from 'lucide-react';
import { formatCurrency } from '../../utils/formatters';
import { PAYMENT_SOURCE_TYPES, paymentSourceTypeLabel } from '../../utils/paymentSources';
import { describeAllowance } from './BaggageForm';

/**
 * Los ocho catálogos de Gestión Interna, cada uno con sus columnas.
 *
 * Una sola definición sustituye a cuatro listas paralelas que había que
 * mantener a mano: `SECTIONS` (rótulo y descripción), `getHeaders`, `getRow` y
 * `getSingularLabel`, más el mapa camelCase→kebab de `api/config.ts`. Añadir un
 * catálogo obligaba a acordarse de los cinco sitios, y ese desajuste es
 * exactamente lo que había pasado: **ninguna de las ocho tablas cuadraba**,
 * porque `getHeaders` no declaraba la columna de acciones y el cuerpo sí la
 * pintaba, así que toda tabla tenía una columna sin cabecera.
 *
 * Ahora cabecera y celdas salen de la misma lista: no pueden descuadrar.
 */

export interface ColumnaCatalogo {
  clave: string;
  rotulo: string;
  /** Clave de `?sortBy=`. Sin ella la columna no se ordena. */
  orden?: string;
  derecha?: boolean;
  render: (item: any) => ReactNode;
}

export interface CampoDetalle {
  rotulo: string;
  render: (item: any) => ReactNode;
  /** Ocupa el ancho completo: descripciones, notas, observaciones. */
  ancho?: boolean;
}

export interface CatalogDefinition {
  /** Clave del frontend, la que usa `data.config`. */
  id: string;
  /** Sección de la API. Era un mapa aparte en `api/config.ts`. */
  seccion: string;
  /**
   * ¿Es de la agencia, o del sistema?
   *
   * Los de la agencia llevan su propio número, que empieza en 1 en cada una.
   * Los del sistema —aerolíneas, aeropuertos, tipos de documento, equipaje— son
   * los mismos para todas y no llevan número visible: darles uno por empresa
   * sería inventarse un dato, porque la misma aerolínea saldría con un número
   * distinto en cada agencia y dar soporte se volvería un acertijo. Y su `id`
   * no delata nada, porque es igual para todo el mundo, así que tampoco hay que
   * esconderlo: simplemente no le sirve a nadie.
   */
  propio: boolean;
  etiqueta: string;
  singular: string;
  /** Rótulo de la acción de creación, con el género del singular («Nueva forma de cobro», «Nuevo proveedor»). */
  createLabel: string;
  desc: string;
  columnas: ColumnaCatalogo[];
  /**
   * Campos del detalle. Muestran MÁS que la fila —lo que no cabe en la tabla:
   * observaciones, notas, el país de un aeropuerto—, que es lo que justifica
   * abrir una ventana. Los paquetes no la llevan: tienen su propia vista, más
   * rica, con vuelo, alojamiento y tarifas.
   */
  detalle?: CampoDetalle[];
  /**
   * Cómo se presenta el catálogo.
   *
   * `fichas` para los que son poco más que una etiqueta: una tabla de dos
   * columnas —id y nombre— gasta cabeceras, líneas y ancho para no decir nada
   * más que la lista de nombres. Cuando el registro ES su nombre, la forma
   * correcta es el nombre.
   */
  vista?: 'tabla' | 'fichas';
  /**
   * Segunda línea de la ficha, para el dato corto que acompaña al nombre.
   * Sin ella la vista de fichas ocultaría un campo que la tabla sí mostraba.
   */
  fichaApoyo?: (item: any) => ReactNode;
  /** Los paquetes tienen una vista de detalle propia. */
  conDetalle?: boolean;
  /**
   * Un filtro de la lista, que el servidor aplica con `?<clave>=<valor>` (la sección lo declara en
   * `config.service.js`, `filtros`). Vacío es «todos». `opciones` es una función cuando la lista sale
   * de otro catálogo ya cargado (ej. proveedores en Paquetes, spec 060) en vez de ser fija.
   */
  filtro?: {
    clave: string; etiqueta: string; todos: string;
    opciones: { value: string; label: string }[] | ((config: any) => { value: string; label: string }[]);
  };
}

// ── Celdas ──────────────────────────────────────────────────────────────────
//
// Antes cada celda era un `string`: el tipo de `getRow` era `string[]`, así que
// no se podía enlazar una web, marcar un estado ni alinear un código. De ahí
// venían los rellenos de texto ('No especificado', 'No incluido', '-') que se
// repetían columna abajo diciendo nada.

/** Un hueco vacío se ve mejor que la palabra "No especificado" repetida. */
const Vacio = () => <span className="text-slate-500 dark:text-slate-600">—</span>;

const texto = (v: unknown): ReactNode =>
  v === null || v === undefined || v === '' ? <Vacio /> : String(v);

/** Códigos IATA y similares: en cifras tabulares, que es como se comparan. */
const Codigo = ({ valor }: { valor?: string | null }) =>
  valor ? (
    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs tabular-nums tracking-wide text-slate-700 dark:bg-slate-800 dark:text-slate-200">
      {valor}
    </span>
  ) : (
    <Vacio />
  );

const Estado = ({ valor }: { valor?: string | null }) => {
  const activo = valor !== 'Inactivo';
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium ${
        activo ? 'text-slate-700 dark:text-slate-200' : 'text-slate-500 dark:text-slate-500'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${activo ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`}
        aria-hidden
      />
      {activo ? 'Activo' : 'Inactivo'}
    </span>
  );
};

/** La web es para abrirla, no para leer la cadena entera. */
const Enlace = ({ url }: { url?: string | null }) => {
  if (!url) return <Vacio />;
  const limpia = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const href = /^https?:\/\//.test(url) ? url : `https://${url}`;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={e => e.stopPropagation()}
      className="inline-flex items-center gap-1 text-primary hover:underline dark:text-accent"
    >
      <span className="truncate">{limpia}</span>
      <ExternalLink size={11} className="shrink-0" aria-hidden />
    </a>
  );
};

/**
 * El id, en su propia columna y ordenable.
 *
 * Estaba de apoyo bajo el nombre y no se podía ordenar por él, que es lo que
 * hace falta para ver los últimos registros creados. Va primero y estrecho:
 * ocupa poco y no compite con el nombre.
 */
const COL_ID: ColumnaCatalogo = {
  clave: 'numero', rotulo: '#', orden: 'id', derecha: true,
  render: item => (
    <span className="tabular-nums text-xs text-slate-500 dark:text-slate-500">{item.numero ?? item.id}</span>
  ),
};

const COL_NOMBRE: ColumnaCatalogo = {
  clave: 'name', rotulo: 'Nombre', orden: 'name',
  render: item => (
    <span className="block truncate font-semibold text-slate-900 dark:text-white">
      {item.name || <Vacio />}
    </span>
  ),
};

/** Spec 060: los dos orígenes de un paquete, con los valores de `paquetes.origen`. */
export const PACKAGE_ORIGINS: { value: PackageOrigin; label: string }[] = [
  { value: 'own', label: 'Propio' },
  { value: 'supplier', label: 'Por proveedor' },
];

/** Por proveedor se marca; propio es lo de siempre y va en texto discreto. */
const OrigenPaquete = ({ valor }: { valor?: string | null }) => (valor === 'supplier' ? (
  <span className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary dark:bg-accent/15 dark:text-accent">
    Por proveedor
  </span>
) : (
  <span className="text-xs text-slate-600 dark:text-slate-300">Propio</span>
));

// ── Los ocho catálogos ──────────────────────────────────────────────────────

export const CATALOGS: CatalogDefinition[] = [
  {
    // Medios de pago de la agencia: de dónde sale su dinero. La sección y la ruta conservan
    // `cards`, de cuando solo eran tarjetas (docs/designs/medios-de-pago-de-la-agencia.md).
    id: 'cards', propio: true, seccion: 'cards',
    etiqueta: 'Medios de pago de la agencia', singular: 'Medio de pago', createLabel: 'Nuevo medio de pago',
    desc: 'De dónde sale el dinero para pagar a proveedores y comisionistas',
    filtro: { clave: 'type', etiqueta: 'Filtrar por tipo', todos: 'Todos los tipos', opciones: PAYMENT_SOURCE_TYPES },
    detalle: [
      { rotulo: 'Tipo', render: i => texto(paymentSourceTypeLabel(i.type)) },
      { rotulo: 'Terminación', render: i => (i.lastFourDigits ? <span className="font-mono tabular-nums">•••• {i.lastFourDigits}</span> : <Vacio />) },
      { rotulo: 'Estado', render: i => <Estado valor={i.status} /> },
      { rotulo: 'Descripción', ancho: true, render: i => texto(i.description) },
    ],
    columnas: [
      COL_ID,
      COL_NOMBRE,
      { clave: 'type', rotulo: 'Tipo', orden: 'type', render: i => texto(paymentSourceTypeLabel(i.type)) },
      {
        clave: 'lastFourDigits', rotulo: 'Terminación',
        render: i => (i.lastFourDigits
          ? <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">•••• {i.lastFourDigits}</span>
          : <Vacio />),
      },
      { clave: 'status', rotulo: 'Estado', orden: 'status', render: i => <Estado valor={i.status} /> },
      {
        clave: 'description', rotulo: 'Descripción',
        render: i => (i.description
          ? <span className="block max-w-[18rem] truncate text-slate-600 dark:text-slate-300">{i.description}</span>
          : <Vacio />),
      },
    ],
  },
  {
    id: 'paymentMethods', propio: true, seccion: 'payment-methods',
    etiqueta: 'Formas de cobro', singular: 'Forma de cobro', createLabel: 'Nueva forma de cobro',
    desc: 'Cómo te pagan tus clientes',
    vista: 'fichas',
    detalle: [
      { rotulo: 'Nombre', render: i => texto(i.name) },
    ],
    columnas: [COL_ID, COL_NOMBRE],
  },
  {
    id: 'documentTypes', propio: false, seccion: 'document-types',
    etiqueta: 'Tipos de documento', singular: 'Tipo de documento', createLabel: 'Nuevo tipo de documento',
    desc: 'Documentos de identidad admitidos',
    // Nombre y abreviatura: dos datos cortos, no una tabla.
    vista: 'fichas',
    fichaApoyo: i => <Codigo valor={i.abbreviation} />,
    detalle: [
      { rotulo: 'Nombre', render: i => texto(i.name) },
      { rotulo: 'Abreviatura', render: i => <Codigo valor={i.abbreviation} /> },
    ],
    columnas: [
      COL_NOMBRE,
      // La abreviatura NO se mostraba: la cabecera solo tenía '#' y 'Nombre'
      // aunque es un campo obligatorio y único, y es lo que se elige en los
      // formularios de cliente.
      { clave: 'abbreviation', rotulo: 'Abreviatura', orden: 'abbreviation', render: i => <Codigo valor={i.abbreviation} /> },
    ],
  },
  {
    id: 'airlines', propio: false, seccion: 'airlines',
    etiqueta: 'Aerolíneas', singular: 'Aerolínea', createLabel: 'Nueva aerolínea',
    desc: 'Líneas aéreas del catálogo de vuelos',
    detalle: [
      { rotulo: 'Código IATA', render: i => <Codigo valor={i.code} /> },
      { rotulo: 'Cobertura', render: i => texto(i.type) },
      { rotulo: 'Sitio web', ancho: true, render: i => <Enlace url={i.website} /> },
    ],
    columnas: [
      COL_NOMBRE,
      { clave: 'code', rotulo: 'IATA', orden: 'code', render: i => <Codigo valor={i.code} /> },
      { clave: 'type', rotulo: 'Cobertura', orden: 'type', render: i => texto(i.type) },
      { clave: 'website', rotulo: 'Sitio web', render: i => <Enlace url={i.website} /> },
    ],
  },
  {
    id: 'suppliers', propio: true, seccion: 'suppliers',
    etiqueta: 'Proveedores', singular: 'Proveedor', createLabel: 'Nuevo proveedor',
    desc: 'Hoteles, operadores y mayoristas',
    // Mismas opciones que el `<Select>` de "Tipo" en el formulario (ConfigForms.tsx).
    filtro: {
      clave: 'type', etiqueta: 'Filtrar por tipo', todos: 'Todos los tipos',
      opciones: [
        { value: 'Hotel', label: 'Hotel' },
        { value: 'Operador', label: 'Operador' },
        { value: 'Operador Internacional', label: 'Operador Internacional' },
        { value: 'Aerolinea', label: 'Aerolínea' },
        { value: 'Consolidadores', label: 'Consolidadores' },
        { value: 'Asistencia de viajes', label: 'Asistencia de Viajes' },
      ],
    },
    detalle: [
      { rotulo: 'Tipo', render: i => texto(i.type) },
      { rotulo: 'Correo', render: i => texto(i.email) },
      { rotulo: 'Teléfono', render: i => (i.phone ? <span className="tabular-nums">{i.phone}</span> : <Vacio />) },
      { rotulo: 'Sitio web', render: i => <Enlace url={i.website} /> },
      // No cabía en la tabla y es donde se anota con quién se habla.
      { rotulo: 'Observaciones', ancho: true, render: i => texto(i.observations) },
    ],
    columnas: [
      COL_ID,
      COL_NOMBRE,
      { clave: 'type', rotulo: 'Tipo', orden: 'type', render: i => texto(i.type) },
      {
        clave: 'email', rotulo: 'Contacto',
        render: i => (i.email || i.phone ? (
          <div className="min-w-0 text-xs">
            {i.email && <div className="truncate text-slate-600 dark:text-slate-300">{i.email}</div>}
            {i.phone && <div className="tabular-nums text-slate-500 dark:text-slate-500">{i.phone}</div>}
          </div>
        ) : <Vacio />),
      },
      { clave: 'website', rotulo: 'Sitio web', render: i => <Enlace url={i.website} /> },
    ],
  },
  {
    id: 'airports', propio: false, seccion: 'airports',
    etiqueta: 'Aeropuertos', singular: 'Aeropuerto', createLabel: 'Nuevo aeropuerto',
    desc: 'Aeropuertos y sus ciudades',
    detalle: [
      { rotulo: 'Código IATA', render: i => <Codigo valor={i.abbreviation} /> },
      { rotulo: 'Ciudad', render: i => texto(i.city) },
      // El país estaba en la base y la tabla solo mostraba "ciudad, país" junto.
      { rotulo: 'País', render: i => texto(i.country) },
      { rotulo: 'Cobertura', render: i => texto(i.type) },
      { rotulo: 'Estado', render: i => <Estado valor={i.status} /> },
    ],
    columnas: [
      COL_NOMBRE,
      { clave: 'abbreviation', rotulo: 'IATA', orden: 'abbreviation', render: i => <Codigo valor={i.abbreviation} /> },
      { clave: 'location', rotulo: 'Ubicación', orden: 'city', render: i => texto(i.location || i.city) },
      { clave: 'type', rotulo: 'Cobertura', orden: 'type', render: i => texto(i.type) },
      { clave: 'status', rotulo: 'Estado', orden: 'status', render: i => <Estado valor={i.status} /> },
    ],
  },
  {
    id: 'baggage', propio: false, seccion: 'baggage',
    etiqueta: 'Equipaje', singular: 'Política de equipaje', createLabel: 'Nueva política de equipaje',
    desc: 'Qué se puede llevar con cada tarifa',
    detalle: [
      { rotulo: 'Aerolínea', render: i => texto(i.airlineName) },
      { rotulo: 'Tarifa', render: i => texto(i.fareType) },
      // Spec 067: «Incluido · 10 kg»; una política anterior a la spec, solo con su texto.
      { rotulo: 'Artículo personal', render: i => texto(describeAllowance(i.personalItemStatus, i.personalItem)) },
      { rotulo: 'Equipaje de mano', render: i => texto(describeAllowance(i.carryOnStatus, i.carryOn)) },
      { rotulo: 'Equipaje en bodega', render: i => texto(describeAllowance(i.checkedBagStatus, i.checkedBag)) },
      // Las notas no caben en una celda y son la letra pequeña de la política.
      { rotulo: 'Notas', ancho: true, render: i => texto(i.notes) },
    ],
    columnas: [
      {
        clave: 'airlineName', rotulo: 'Aerolínea', orden: 'airlineName',
        render: i => (
          <span className="block truncate font-semibold text-slate-900 dark:text-white">
            {i.airlineName || <Vacio />}
          </span>
        ),
      },
      { clave: 'fareType', rotulo: 'Tarifa', orden: 'fareType', render: i => texto(i.fareType) },
      { clave: 'personalItem', rotulo: 'Art. personal', render: i => texto(describeAllowance(i.personalItemStatus, i.personalItem)) },
      { clave: 'carryOn', rotulo: 'Equipaje de mano', render: i => texto(describeAllowance(i.carryOnStatus, i.carryOn)) },
      { clave: 'checkedBag', rotulo: 'Equipaje en bodega', render: i => texto(describeAllowance(i.checkedBagStatus, i.checkedBag)) },
    ],
  },
  {
    id: 'packages', propio: true, seccion: 'packages',
    etiqueta: 'Paquetes', singular: 'Paquete', createLabel: 'Nuevo paquete',
    desc: 'Paquetes turísticos armados',
    conDetalle: true,
    // Spec 060: ver de un vistazo los paquetes de un proveedor en particular.
    filtro: {
      clave: 'supplierId', etiqueta: 'Filtrar por proveedor', todos: 'Todos los proveedores',
      opciones: (config: any) => (config?.suppliers || []).map((s: any) => ({ value: String(s.id), label: s.name })),
    },
    columnas: [
      COL_ID,
      COL_NOMBRE,
      { clave: 'destination', rotulo: 'Destino', orden: 'destination', render: i => texto(i.destination) },
      { clave: 'origin', rotulo: 'Origen', render: i => <OrigenPaquete valor={i.origin} /> },
      { clave: 'supplierName', rotulo: 'Proveedor', render: i => (i.supplierName ? texto(i.supplierName) : <Vacio />) },
      {
        clave: 'nights', rotulo: 'Noches', derecha: true,
        render: i => (i.nights ? <span className="tabular-nums">{i.nights}</span> : <Vacio />),
      },
      // Se retira la columna "Hotel": el listado no trae ese campo —el
      // `listTransform` del backend solo devuelve nombre, destino, noches y
      // tarifas— así que la columna mostraba un guion en TODAS las filas. El
      // hotel está en el detalle del paquete, que es de donde se puede leer.
      {
        clave: 'rates', rotulo: 'Ganancia', derecha: true,
        render: i => (i.rates?.ta
          ? <span className="tabular-nums">{formatCurrency(i.rates.ta)}</span>
          : <Vacio />),
      },
    ],
  },
];

export const CATALOGO_POR_ID: Record<string, CatalogDefinition> =
  Object.fromEntries(CATALOGS.map(c => [c.id, c]));
