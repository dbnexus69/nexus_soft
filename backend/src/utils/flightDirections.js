// La dirección (ida/regreso) de los tramos de un tiquete ida y vuelta. Vive aparte de
// `flights.service.js` para que la usen también `saleProducts.js` y las pruebas sin base,
// sin cargar Prisma (spec 045).

/**
 * Dónde termina la ida de un ida y vuelta.
 *
 * La base no guarda la dirección de un tramo, así que se deduce: la ida acaba en
 * el MAYOR hueco entre el final de un tramo y la salida del siguiente, que es la
 * estadía en el destino (días) frente a las horas de una escala. Partir los
 * tramos por la mitad, como se hacía, falla en cuanto la ida y la vuelta no
 * tienen el mismo número de tramos: con 3 de ida y 1 de vuelta, el tercero de la
 * ida salía como regreso.
 *
 * Límite conocido: si una escala de la ida dura más que la estadía en destino,
 * la deducción se equivoca. Guardar la dirección en `tramos_vuelo` lo resolvería.
 */
function roundTripDirections(tramos) {
  const t = [...tramos].sort((a, b) => a.salida - b.salida || a.orden - b.orden);
  const tipos = {};
  if (t.length < 2) { t.forEach(h => { tipos[h.id] = 'ida'; }); return tipos; }

  let corte = 1;
  let mayor = -Infinity;
  for (let i = 1; i < t.length; i++) {
    const hueco = t[i].salida - (t[i - 1].llegada || t[i - 1].salida);
    if (hueco > mayor) { mayor = hueco; corte = i; }
  }
  t.forEach((h, i) => { tipos[h.id] = i < corte ? 'ida' : 'regreso'; });
  return tipos;
}

module.exports = { roundTripDirections };
