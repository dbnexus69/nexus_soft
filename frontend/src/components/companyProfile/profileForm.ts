import type { PerfilEmpresa, CambiosPerfil, Clausula } from '../../api';

// El formulario de «Mi empresa» (spec 011): de la ficha del servidor al formulario y del
// formulario a los cambios que se envían. Lo comparten las tres pestañas y la barra de guardar.

export const DEFAULT_COLORS = { primario: '#1e293b', acento: '#2563eb', realce: '#f59e0b' };

/** Los datos de contacto: campo, etiqueta y ejemplo. */
export const CONTACT_FIELDS: Array<[keyof ProfileForm & keyof CambiosPerfil, string, string?]> = [
  ['nombreComercial', 'Nombre comercial'],
  ['nit', 'NIT', '900123456'],
  ['direccion', 'Dirección'],
  ['telefono', 'Teléfono', '+57 300 123 4567'],
  ['emailContacto', 'Correo de contacto', 'reservas@agencia.com'],
  ['sitioWeb', 'Sitio web', 'https://agencia.com'],
];

export type ProfileForm = Record<'nombreComercial' | 'nit' | 'direccion' | 'telefono' | 'emailContacto' | 'sitioWeb' | 'voucherPie', string> & {
  colores: typeof DEFAULT_COLORS;
  terminos: Clausula[] | null;
  /** Spec 057: la imagen de encabezado ya muestra los datos de la empresa. */
  imageHasCompanyData: boolean;
  /** Spec 058: anticipación de los avisos, como texto mientras se escribe. */
  checkinNoticeHours: string;
  creditNoticeDays: string;
};

export const toForm = (p: PerfilEmpresa): ProfileForm => ({
  nombreComercial: p.nombreComercial ?? '', nit: p.nit ?? '', direccion: p.direccion ?? '', telefono: p.telefono ?? '',
  emailContacto: p.emailContacto ?? '', sitioWeb: p.sitioWeb ?? '', voucherPie: p.voucherPie ?? '',
  colores: {
    primario: p.colorPrimario ?? DEFAULT_COLORS.primario,
    acento: p.colorAcento ?? DEFAULT_COLORS.acento,
    realce: p.colorRealce ?? DEFAULT_COLORS.realce,
  },
  terminos: p.voucherTerminos,
  imageHasCompanyData: p.voucherImagenConDatos,
  checkinNoticeHours: String(p.checkinNoticeHours),
  creditNoticeDays: String(p.creditNoticeDays),
});

/** Un campo numérico vacío no se envía (se queda como está); uno escrito va como número y lo valida el servidor. */
const numberOrSkip = (text: string) => (text.trim() === '' ? undefined : Number(text));

export const toChanges = (f: ProfileForm): CambiosPerfil => ({
  nombreComercial: f.nombreComercial, nit: f.nit, direccion: f.direccion, telefono: f.telefono,
  emailContacto: f.emailContacto, sitioWeb: f.sitioWeb, voucherPie: f.voucherPie,
  colorPrimario: f.colores.primario, colorAcento: f.colores.acento, colorRealce: f.colores.realce,
  voucherTerminos: f.terminos,
  voucherImagenConDatos: f.imageHasCompanyData,
  checkinNoticeHours: numberOrSkip(f.checkinNoticeHours),
  creditNoticeDays: numberOrSkip(f.creditNoticeDays),
});

/** Cuántos campos cambiaron respecto a lo guardado (para la barra de guardar). */
export function changedCount(form: ProfileForm, saved: ProfileForm): number {
  const now = toChanges(form) as Record<string, unknown>;
  const before = toChanges(saved) as Record<string, unknown>;
  return Object.keys(now).filter(k => JSON.stringify(now[k]) !== JSON.stringify(before[k])).length;
}

/** Los errores 422 por campo; los de una cláusula (`voucherTerminos.2.texto`) se juntan en `voucherTerminos`. */
export function fieldErrorsOf(err: any): Record<string, string> {
  const details: Array<{ field: string; message: string }> = err?.response?.data?.error?.details || [];
  const out: Record<string, string> = {};
  for (const d of details) {
    const [field, i, sub] = d.field.split('.');
    out[field] = out[field] || (i !== undefined ? `Cláusula ${Number(i) + 1}${sub ? ` (${sub})` : ''}: ${d.message}` : d.message);
  }
  return out;
}

/** Qué pestaña tiene cada campo, para llevar a quien guarda a la que tiene el error. */
export const TAB_OF_FIELD: Record<string, 'data' | 'voucher' | 'notices'> = {
  nombreComercial: 'data', nit: 'data', direccion: 'data', telefono: 'data', emailContacto: 'data', sitioWeb: 'data',
  // Los colores se editan en la pestaña Voucher, junto a su vista previa (2026-11-27).
  colorPrimario: 'voucher', colorAcento: 'voucher', colorRealce: 'voucher',
  voucherPie: 'voucher', voucherTerminos: 'voucher', voucherImagenConDatos: 'voucher',
  checkinNoticeHours: 'notices', creditNoticeDays: 'notices',
};
