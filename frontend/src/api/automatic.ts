/**
 * Cabecera de una petición que el navegador hace solo (un sondeo), no el usuario. El servidor valida la sesión
 * sin renovarla: dejar una pantalla abierta no debe impedir que la sesión caduque por inactividad (spec 058).
 */
export const automaticHeaders = (automatic: boolean) => (automatic ? { 'X-Nexus-Background': '1' } : undefined);
