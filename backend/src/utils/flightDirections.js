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
 * la deducción se equivoca. Desde la spec 076 el sentido se guarda (`sentido`):
 * si todos los tramos lo traen, manda; la deducción queda para los de antes.
 * Si a algún tramo le falta la salida no hay huecos que comparar de fiar: se
 * ordenan por `orden` y se reparten por la mitad (la ida, `ceil(n/2)`).
 */
function roundTripDirections(tramos) {
  const tipos = {};
  if (tramos.length && tramos.every(h => h.sentido === 'ida' || h.sentido === 'regreso')) {
    tramos.forEach(h => { tipos[h.id] = h.sentido; });
    return tipos;
  }
  const ms = (d) => (d ? new Date(d).getTime() : NaN);
  const conFechas = tramos.every(h => !Number.isNaN(ms(h.salida)));
  const t = [...tramos].sort((a, b) => (conFechas && ms(a.salida) - ms(b.salida)) || (a.orden || 0) - (b.orden || 0));
  if (t.length < 2) { t.forEach(h => { tipos[h.id] = 'ida'; }); return tipos; }

  let corte = conFechas ? 1 : Math.ceil(t.length / 2);
  let mayor = -Infinity;
  for (let i = 1; conFechas && i < t.length; i++) {
    const anterior = ms(t[i - 1].llegada);
    const hueco = ms(t[i].salida) - (Number.isNaN(anterior) ? ms(t[i - 1].salida) : anterior);
    if (!Number.isNaN(hueco) && hueco > mayor) { mayor = hueco; corte = i; }
  }
  t.forEach((h, i) => { tipos[h.id] = i < corte ? 'ida' : 'regreso'; });
  return tipos;
}

module.exports = { roundTripDirections };
