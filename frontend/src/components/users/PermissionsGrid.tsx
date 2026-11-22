import { Fragment, memo, useCallback, useEffect, useState } from 'react';
import { Ban, ShieldCheck, User, Users, type LucideIcon } from 'lucide-react';
import * as api from '../../api';
import { SKELETON } from '../ui/Skeleton';
import { RolePermissions } from '../../types';
import { ADMIN_LINKS, MAIN_LINKS } from '../layout/navigation';

interface SchemaAction {
  key: string;
  label: string;
  type: 'boolean' | 'scope';
  /** El alcance más amplio que el servidor guarda para estos roles (hoy, el Panel: «Propias»). */
  maxScope?: string;
}

export interface SchemaModule {
  key: string;
  label: string;
  actions: SchemaAction[];
  /** Acciones de un solo módulo (spec 045, `sales.correct`): subfilas bajo él, no columnas. */
  extraActions?: SchemaAction[];
}

export interface PermissionsSchema {
  actions: { key: string; label: string }[];
  modules: SchemaModule[];
  scopes: { value: string; label: string }[];
  roles: { name: string; editable: boolean }[];
}

interface PermissionsGridProps {
  permissions: RolePermissions;
  onChange: (p: RolePermissions) => void;
  /** Sin `permissions.edit` la matriz se muestra, pero no se toca. */
  readOnly?: boolean;
}

/**
 * Los permisos de un rol, como matriz de acceso (diseño: spec 059, propuesta A).
 *
 * Los módulos y sus acciones vienen de `GET /roles/schema`: la pantalla pinta
 * lo que el backend declara, así que no hay dos listas que puedan discrepar.
 *
 * - **El peso sigue a lo que se concede.** La opción de alcance elegida se pinta
 *   según su amplitud: «Todas» en teal sólido, «Propias» con contorno teal y
 *   «Ninguna» neutra. Antes las tres se pintaban igual de llenas y «Ninguna»
 *   parecía concedido; ahora, bajando por una columna, se lee cuánto puede el rol.
 * - **El alcance es un control segmentado, no un desplegable.** Los tres valores
 *   están a la vista para comparar filas, y un `<select>` nativo arrastra el
 *   tema del navegador en su lista, que en modo oscuro se sale de la paleta.
 *   Cada opción lleva icono además del texto: el color nunca va solo.
 * - **Lo que no existe no se dibuja.** Una acción que el módulo no tiene deja la
 *   celda en blanco; un «–» en cada hueco era ruido que competía con los controles.
 */

/** Editar y borrar nunca más amplios que ver (spec 020): el mismo orden que el servidor. */
const SCOPE_RANK: Record<string, number> = { none: 0, own: 1, all: 2 };
const asScope = (v: unknown) => (typeof v === 'string' ? v : v ? 'all' : 'none');
const CAP_NOTICE = 'No puede ser más amplio que Ver';
const ROLE_CAP_NOTICE = 'Solo los administradores pueden tener este alcance';

/**
 * Etiqueta corta e icono de cada alcance; la etiqueta completa del esquema queda en `title`.
 * «Todas» lleva texto oscuro en modo oscuro: el teal claro de ese tema (#3FB8C7) da 2,4:1 con
 * blanco y unos 8:1 con `slate-950`; en claro, blanco sobre #0F7B8A da 4,9:1.
 */
const SCOPE_LOOK: Record<string, { short: string; icon: LucideIcon; selected: string }> = {
  all: { short: 'Todas', icon: Users, selected: 'bg-highlight text-white shadow-sm dark:text-slate-950' },
  own: { short: 'Propias', icon: User, selected: 'bg-white text-highlight-ink ring-1 ring-inset ring-highlight' },
  none: { short: 'Ninguna', icon: Ban, selected: 'bg-white text-primary shadow-sm dark:text-white' },
};

/**
 * Grupos de la matriz. Son solo de presentación: un módulo nuevo del esquema que
 * no esté aquí cae en «Otros», así que olvidarlo no lo esconde.
 */
const GROUPS: { label: string; modules: string[] }[] = [
  { label: 'Operación', modules: ['dashboard', 'sales', 'quotes', 'clients', 'responsables', 'itineraries'] },
  { label: 'Administración', modules: ['commissions', 'users', 'config', 'permissions'] },
];

/** El mismo icono que el módulo tiene en el sidebar; Permisos de rol no está en él. */
const MODULE_ICONS: Record<string, LucideIcon> = {
  ...Object.fromEntries([...MAIN_LINKS, ...ADMIN_LINKS].map(link => [link.permission, link.icon])),
  permissions: ShieldCheck,
};

const isGranted = (v: unknown) => v === true || v === 'all' || v === 'own';

const Toggle = memo(function Toggle({
  checked, onToggle, readOnly, label,
}: { checked: boolean; onToggle: () => void; readOnly: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={readOnly}
      onClick={onToggle}
      className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-highlight focus-visible:ring-offset-1 ${
        checked ? 'bg-highlight' : 'bg-slate-300 dark:bg-slate-600'
      } ${readOnly ? 'cursor-not-allowed opacity-70' : ''}`}
    >
      <span
        aria-hidden
        className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-4' : 'translate-x-0'}`}
      />
    </button>
  );
});

const ScopePicker = memo(function ScopePicker({
  value, options, onChange, readOnly, label, max, roleMax,
}: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  readOnly: boolean;
  label: string;
  /** El alcance de Ver: las opciones más amplias se desactivan. Sin él, no hay tope. */
  max?: string;
  /** El tope que declara el esquema para la acción (`maxScope`); se comprueba antes que el de Ver. */
  roleMax?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex gap-0.5 rounded-lg bg-slate-500/10 p-0.5"
    >
      {options.map(o => {
        const selected = value === o.value;
        const overRole = roleMax !== undefined && SCOPE_RANK[o.value] > SCOPE_RANK[roleMax];
        const exceeds = overRole || (max !== undefined && SCOPE_RANK[o.value] > SCOPE_RANK[max]);
        const notice = overRole ? ROLE_CAP_NOTICE : CAP_NOTICE;
        const look = SCOPE_LOOK[o.value];
        const Icon = look?.icon;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={readOnly || exceeds}
            title={exceeds ? notice : o.label}
            aria-description={exceeds ? notice : undefined}
            onClick={() => onChange(o.value)}
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-highlight ${
              selected
                ? `font-semibold ${look?.selected ?? 'bg-highlight text-white'}`
                : 'font-medium text-slate-500 dark:text-slate-400'
            } ${!selected && !exceeds && !readOnly ? 'hover:text-primary dark:hover:text-white' : ''} ${
              readOnly || exceeds ? 'cursor-not-allowed' : ''
            } ${exceeds ? 'opacity-40' : ''}`}
          >
            {Icon && <Icon size={13} strokeWidth={2.2} aria-hidden />}
            {look?.short ?? o.label}
          </button>
        );
      })}
    </div>
  );
});

interface RowProps {
  module: SchemaModule;
  columns: { key: string; label: string }[];
  values: Record<string, unknown>;
  scopes: { value: string; label: string }[];
  readOnly: boolean;
  onSet: (module: string, action: string, value: unknown) => void;
}

const Row = memo(function Row({
  module, columns, values, scopes, readOnly, onSet,
}: RowProps) {
  // El tope de Ver solo existe si Ver tiene alcance en este módulo.
  const viewCap = module.actions.some(a => a.key === 'view' && a.type === 'scope') ? asScope(values.view) : undefined;
  const Icon = MODULE_ICONS[module.key];
  const anyGranted = Object.values(values).some(isGranted);

  const control = (action: SchemaAction, max?: string) => {
    const label = `${module.label}: ${action.type === 'scope' ? 'alcance de ' : ''}${action.label.toLowerCase()}`;
    return action.type === 'scope' ? (
      <ScopePicker
        value={asScope(values[action.key])}
        options={scopes}
        readOnly={readOnly}
        max={max}
        roleMax={action.maxScope}
        label={label}
        onChange={v => onSet(module.key, action.key, v)}
      />
    ) : (
      <Toggle
        checked={values[action.key] === true}
        readOnly={readOnly}
        label={label}
        onToggle={() => onSet(module.key, action.key, !(values[action.key] === true))}
      />
    );
  };

  const hover = 'hover:bg-slate-500/5';
  return (
    <>
      <tr className={`border-t border-slate-100 dark:border-white/5 ${hover}`}>
        <th scope="row" className="px-3 py-2.5 text-left">
          <span className="flex items-center gap-2.5 font-semibold text-primary dark:text-white">
            <span
              className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${
                anyGranted ? 'bg-highlight-soft text-highlight' : 'bg-slate-500/10 text-slate-500 dark:text-slate-400'
              }`}
            >
              {Icon && <Icon size={15} aria-hidden />}
            </span>
            {module.label}
          </span>
        </th>
        {columns.map(col => {
          const decl = module.actions.find(a => a.key === col.key);
          return (
            <td key={col.key} className="px-3 py-2.5 text-center">
              {decl ? control(decl, col.key !== 'view' ? viewCap : undefined) : <span className="sr-only">No aplica</span>}
            </td>
          );
        })}
      </tr>
      {(module.extraActions || []).map(extra => (
        // Una acción que solo tiene este módulo: sangrada bajo él, con el control
        // en la columna de Ver para que no parezca una columna más de la tabla.
        <tr key={extra.key} className={hover}>
          <th scope="row" className="py-1.5 pl-[3.25rem] pr-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-2">
              <span aria-hidden className="-mt-1.5 h-2.5 w-2.5 rounded-bl border-b-[1.5px] border-l-[1.5px] border-slate-300 dark:border-slate-600" />
              {extra.label}
            </span>
          </th>
          <td className="px-3 py-1.5 text-center">{control(extra, viewCap)}</td>
          <td colSpan={Math.max(columns.length - 1, 0)} />
        </tr>
      ))}
    </>
  );
});

export default function PermissionsGrid({ permissions, onChange, readOnly = false }: PermissionsGridProps) {
  const [schema, setSchema] = useState<PermissionsSchema | null>(null);

  useEffect(() => {
    let alive = true;
    api.getRolesSchema()
      .then((s: PermissionsSchema) => { if (alive) setSchema(s); })
      .catch(() => { if (alive) setSchema(null); });
    return () => { alive = false; };
  }, []);

  const setPermission = useCallback((module: string, action: string, value: unknown) => {
    if (readOnly) return;
    const current = { ...((permissions as any)[module] || {}), [action]: value };
    // Bajar Ver baja también editar y borrar (spec 020): nunca más amplios que Ver.
    if (action === 'view' && typeof value === 'string' && schema) {
      const decl = schema.modules.find(m => m.key === module);
      for (const a of [...(decl?.actions || []), ...(decl?.extraActions || [])]) {
        if (a.key !== 'view' && a.type === 'scope' && SCOPE_RANK[asScope(current[a.key])] > SCOPE_RANK[value]) current[a.key] = value;
      }
    }
    onChange({ ...permissions, [module]: current } as RolePermissions);
  }, [permissions, onChange, readOnly, schema]);

  if (!schema) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 6 }, (_, i) => <div key={i} className={`${SKELETON} h-10`} />)}
      </div>
    );
  }

  const grouped = new Set(GROUPS.flatMap(g => g.modules));
  const sections = [
    ...GROUPS.map(g => ({ label: g.label, modules: schema.modules.filter(m => g.modules.includes(m.key)) })),
    { label: 'Otros', modules: schema.modules.filter(m => !grouped.has(m.key)) },
  ].filter(s => s.modules.length > 0);
  const legend = schema.scopes.filter(s => SCOPE_LOOK[s.value]);

  return (
    // Sin borde ni radio propios: la tabla se apoya directamente en la tarjeta que la contiene.
    <div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[44rem] text-sm">
          <thead>
            <tr className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <th scope="col" className="px-3 pb-2 text-left">Módulo</th>
              {schema.actions.map(a => (
                <th key={a.key} scope="col" className="px-3 pb-2 text-center">{a.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sections.map((section, i) => (
              <Fragment key={section.label}>
                <tr>
                  <th
                    scope="colgroup"
                    colSpan={schema.actions.length + 1}
                    className={`px-3 pb-1.5 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 ${i === 0 ? 'pt-1' : 'pt-5'}`}
                  >
                    {section.label}
                  </th>
                </tr>
                {section.modules.map(mod => (
                  <Row
                    key={mod.key}
                    module={mod}
                    columns={schema.actions}
                    values={((permissions as any)[mod.key] || {}) as Record<string, unknown>}
                    scopes={schema.scopes}
                    readOnly={readOnly}
                    onSet={setPermission}
                  />
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-500 dark:text-slate-400" aria-label="Alcances">
        {legend.map(s => {
          const look = SCOPE_LOOK[s.value];
          const Icon = look.icon;
          return (
            <li key={s.value} className="flex items-center gap-1.5">
              <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold ${look.selected}`}>
                <Icon size={12} strokeWidth={2.2} aria-hidden />
                {look.short}
              </span>
              {s.value === 'all' ? 'de cualquier usuario' : s.value === 'own' ? 'solo las suyas' : 'sin acceso'}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
