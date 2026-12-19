/**
 * Pasa una petición simulada por un middleware real (`validate`, `validateQuery`, `authorize`...) sin servidor.
 * Devuelve `{ next: true, req }` si siguió, `{ next: true, error }` si llamó a `next(err)`, o
 * `{ status, body }` si respondió él mismo (p. ej. el 422 de `validate`).
 */
async function pasaPor(middleware, req = {}) {
  const peticion = { body: {}, query: {}, params: {}, headers: {}, ...req };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { resolve({ status: this.statusCode, body }); return this; },
      send(body) { resolve({ status: this.statusCode, body }); return this; },
      end() { resolve({ status: this.statusCode }); return this; },
    };
    try {
      const r = middleware(peticion, res, (error) => resolve(error ? { next: true, error } : { next: true, req: peticion }));
      if (r && typeof r.catch === 'function') r.catch(reject);
    } catch (e) { reject(e); }
  });
}

/** Los campos con error de un 422 de `validate`/`validateQuery`. */
const camposCon422 = (resultado) => (resultado.status === 422 ? (resultado.body?.error?.details || []).map(d => d.field) : []);

module.exports = { pasaPor, camposCon422 };
