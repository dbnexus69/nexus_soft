/**
 * Una preferencia de sí/no de este navegador. `localStorage` puede fallar
 * (ventana privada, datos bloqueados): entonces se usa el valor por defecto y
 * no se guarda nada, sin romper la pantalla.
 */
export function readFlag(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === 'true';
  } catch {
    return fallback;
  }
}

export function writeFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Sin almacenamiento la preferencia dura lo que la pestaña.
  }
}
