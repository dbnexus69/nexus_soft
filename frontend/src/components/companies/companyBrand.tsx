import type { Empresa } from '../../api';

// La marca de una agencia en la pantalla de Agencias: su logo o sus iniciales sobre
// su color. El color identifica a la agencia antes de leer su nombre.

export const DEFAULT_COLORS = { primario: '#2B2D42', acento: '#8D99AE', realce: '#0F7B8A' };

/** Un identificador a partir del nombre: lo que casi siempre se quiere. */
export function toSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase();

// Solo necesita estos tres campos: sirve para una agencia real y para la vista previa del alta.
type BrandOf = Pick<Empresa, 'nombre' | 'logoUrl' | 'colorPrimario'>;

export function CompanyMark({ company, size = 40 }: { company: BrandOf; size?: number }) {
  const color = company.colorPrimario || DEFAULT_COLORS.primario;
  if (company.logoUrl) {
    return (
      <img
        src={company.logoUrl}
        alt=""
        style={{ width: size, height: size }}
        className="shrink-0 rounded-xl bg-white object-contain ring-1 ring-slate-200 dark:ring-slate-700"
      />
    );
  }
  return (
    <div
      style={{ width: size, height: size, backgroundColor: color }}
      className="grid shrink-0 place-items-center rounded-xl font-heading text-sm font-bold text-white"
      aria-hidden
    >
      {initials(company.nombre)}
    </div>
  );
}

/** El estado de la agencia, escrito y con color. */
export function CompanyStatus({ status }: { status: Empresa['estado'] }) {
  const active = status === 'activa';
  return (
    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${active ? 'bg-green-50 text-green-700 dark:bg-green-950/50 dark:text-green-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'}`}>
      {active ? 'Activa' : 'Suspendida'}
    </span>
  );
}
