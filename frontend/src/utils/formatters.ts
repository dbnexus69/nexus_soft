export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0
  }).format(amount);
}

const DAY_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Un día para mostrar. El servidor envía los días como `AAAA-MM-DD` (spec 048), que se muestran tal cual, sin
 * cuenta de zona. Cualquier otro valor es un instante del formato anterior (un borrador guardado antes) y se
 * muestra en el día de Bogotá.
 */
export function formatDate(dateStr: string): string {
  if (!dateStr) return '-';
  const day = DAY_ONLY.exec(dateStr);
  if (day) return new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).toLocaleDateString('es-CO');
  return new Date(dateStr).toLocaleDateString('es-CO', { timeZone: 'America/Bogota' });
}

/** Fecha y hora de un instante del formato anterior, en hora de Bogotá. Un momento nuevo va por `formatDayTime`. */
export function formatDateTime(dateStr: string): string {
  if (!dateStr) return '-';
  if (DAY_ONLY.test(dateStr)) return formatDate(dateStr);
  return new Date(dateStr).toLocaleString('es-CO', {
    timeZone: 'America/Bogota',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: true
  });
}

export function formatDateInput(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayStr(): string {
  return formatDateInput(new Date());
}

/**
 * Un momento que llega como día + hora de Bogotá (spec 048): `12/12/2026, 03:00 p. m.`, el mismo texto que
 * `formatDateTime`, sin ninguna cuenta de zona. Un valor del formato anterior (un instante) va por `formatDateTime`.
 */
export function formatDayTime(day?: string | null, time?: string | null): string {
  if (!day) return '-';
  if (day.includes('T')) return formatDateTime(day);
  if (!time) return formatDate(day);
  return `${formatDate(day)}, ${formatTime(time)}`;
}

/** Hora `HH:MM` en formato de 12 horas de Colombia (`02:15 p. m.`). */
export function formatTime(time: string): string {
  const [h, m] = time.split(':').map(Number);
  return new Date(Date.UTC(2000, 0, 1, h, m)).toLocaleTimeString('es-CO', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hour12: true });
}

/**
 * Hoy en Bogotá, `AAAA-MM-DD`: el día con que el servidor filtra (`rangoDeDias`). `todayStr` usa el reloj
 * del navegador, que fuera de Colombia o cerca de la medianoche puede ir un día adelante o atrás.
 */
export function todayInBogota(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function getInitials(name: string): string {
  return name
    .split(' ')
    .map(n => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

export function generateId(array: { id: number }[]): number {
  return array.length > 0 ? Math.max(...array.map(i => i.id)) + 1 : 1;
}

export function getDaysUntil(dateStr: string): number {
  const date = new Date(dateStr);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  date.setHours(0, 0, 0, 0);
  const diff = date.getTime() - today.getTime();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function capitalizeName(str: string): string {
  if (!str) return "";
  // Mayúscula tras espacio, guion y apóstrofe: "García-Márquez", "O'Brien".
  return str
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/(^|[\s'’-])(\p{L})/gu, (_, sep: string, letra: string) => sep + letra.toUpperCase());
}

export function formatSaleId(id: number | string): string {
  return String(id).padStart(4, '0');
}

export function formatId(id: number | string): string {
  return String(id).padStart(4, '0');
}

export function formatMealPlan(plan: string): string {
  if (!plan) return '-';
  const plans: Record<string, string> = {
    'solo_desayuno': 'Solo Desayuno',
    'media_pension': 'Media Pensión',
    'todo_incluido': 'Todo Incluido',
    'full': 'Pensión Completa',
    'sin_alimentacion': 'Solo Alojamiento'
  };
  return plans[plan] || plan;
}

/**
 * El nombre completo de un tipo de documento («Cédula de Ciudadanía») por su id, desde el catálogo
 * (`data.config.documentTypes`). La API devuelve en `docType` la abreviatura («CC»), que es lo que
 * muestran las tablas; los paneles de detalle prefieren el nombre. Si el catálogo no lo tiene, la abreviatura.
 */
export function documentTypeName(
  types: { id: number | string; name?: string; nombre?: string }[] | undefined,
  id: number | string | null | undefined,
  fallback?: string | null,
): string {
  const found = id != null ? types?.find(t => String(t.id) === String(id)) : undefined;
  return found?.name || found?.nombre || fallback || '';
}

/** Los tipos de hotel de un paquete: el formulario del catálogo los ofrece y el detalle los nombra. */
export const HOTEL_TYPE_LABELS: Record<string, string> = {
  hotel: 'Hotel Turístico',
  resort: 'Resort / Todo Incluido',
  boutique: 'Hotel Boutique',
  apartamento: 'Apartamento / AirBnB',
  hostal: 'Hostal / Albergue',
  fincas: 'Finca / Casa Rural',
};

// Valores del enum `TipoHotel` que el formulario ya no ofrece, pero que una fila antigua puede tener.
const LEGACY_HOTEL_TYPE_LABELS: Record<string, string> = {
  hotel_turistico: 'Hotel Turístico',
};

export function formatHotelType(type?: string): string {
  if (!type) return '-';
  return HOTEL_TYPE_LABELS[type] || LEGACY_HOTEL_TYPE_LABELS[type] || type;
}

export function getAvatarGradient(name: string): string {
  if (!name) return "from-slate-500 to-slate-400 text-white";
  const char = name.trim().charAt(0).toUpperCase();
  const code = char.charCodeAt(0);
  const presets = [
    "from-[#2B2D42] to-[#8D99AE] text-white",
    "from-indigo-600 to-blue-500 text-white",
    "from-emerald-500 to-teal-400 text-white",
    "from-violet-600 to-fuchsia-500 text-white",
    "from-rose-500 to-pink-500 text-white",
    "from-amber-500 to-yellow-400 text-white",
    "from-cyan-500 to-blue-400 text-white"
  ];
  return presets[code % presets.length];
}

