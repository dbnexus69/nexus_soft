/**
 * Los tipos de proveedor: la lista cerrada del formulario y del filtro de Configuración › Proveedores. El campo
 * (`proveedores.tipo`) es texto libre, así que una fila vieja puede traer otro valor; el servidor solo acepta estos
 * en el filtro (`backend/src/schemas/config.schema.js::SUPPLIER_TYPES`): un tipo nuevo va en los dos lados.
 */
export const SUPPLIER_TYPES: { value: string; label: string }[] = [
  { value: 'Hotel', label: 'Hotel' },
  { value: 'Operador', label: 'Operador' },
  { value: 'Operador Internacional', label: 'Operador Internacional' },
  { value: 'Aerolinea', label: 'Aerolínea' },
  { value: 'Consolidadores', label: 'Consolidadores' },
  { value: 'Asistencia de viajes', label: 'Asistencia de Viajes' },
];
