#!/usr/bin/env node
/** Protección del entorno y preparación de buckets, sin BD ni servicios. */
const assert = require('assert/strict');
const { assertLocal } = require('../scripts/localOnly');
const { setupBuckets } = require('../scripts/setupBuckets');
const { BUCKETS } = require('../src/utils/almacenamiento');

async function main() {
  const local = { DATABASE_URL: 'postgresql://app@127.0.0.1:54329/nexus', DIRECT_URL: 'postgresql://admin@localhost:54329/nexus', SUPABASE_URL: 'http://127.0.0.1:54321' };
  assert.doesNotThrow(() => assertLocal(local));
  assert.doesNotThrow(() => assertLocal({ ...local, SUPABASE_URL: 'http://[::1]:54321' }));
  for (const field of Object.keys(local)) {
    for (const value of [undefined, '', 'not-a-url', 'https://remote.example', 'postgresql://admin@remote.example/db', 'http://localhost.remote.example']) {
      assert.throws(() => assertLocal({ ...local, [field]: value }), new RegExp(field));
    }
  }
  assert.throws(() => assertLocal({ ...local, DATABASE_URL: 'https://localhost' }), /DATABASE_URL/);
  assert.throws(() => assertLocal({ ...local, SUPABASE_URL: 'postgresql://localhost/db' }), /SUPABASE_URL/);

  const buckets = [];
  const calls = [];
  const client = {
    async listBuckets() { return { data: buckets, error: null }; },
    async createBucket(name, options) {
      calls.push(['create', name]);
      buckets.push({ id: name, name, public: options.public, file_size_limit: options.fileSizeLimit, allowed_mime_types: [...options.allowedMimeTypes] });
      return { error: null };
    },
    async updateBucket(name, options) {
      calls.push(['update', name]);
      Object.assign(buckets.find(bucket => bucket.id === name), { public: options.public, file_size_limit: options.fileSizeLimit, allowed_mime_types: [...options.allowedMimeTypes] });
      return { error: null };
    },
  };
  await setupBuckets(client);
  assert.equal(calls.length, 5);
  for (const [name, config] of Object.entries(BUCKETS)) {
    const bucket = buckets.find(bucket => bucket.id === name);
    assert.equal(bucket.public, false);
    assert.equal(bucket.file_size_limit, config.fileSizeLimit);
    assert.deepEqual(bucket.allowed_mime_types, config.allowedMimeTypes);
  }
  await setupBuckets(client);
  assert.equal(calls.length, 5, 'repetir no crea ni actualiza buckets correctos');
  buckets[0].public = true;
  await setupBuckets(client);
  assert.deepEqual(calls.at(-1), ['update', 'logos']);
  assert.equal(buckets[0].public, false);
  assert.equal(calls.length, 6);
  buckets[0].allowed_mime_types.reverse();
  await setupBuckets(client);
  assert.equal(calls.length, 6, 'el orden de los tipos no requiere cambios');
  await assert.rejects(setupBuckets({ listBuckets: async () => ({ error: { message: 'unauthorized' } }) }), /unauthorized/);
  await assert.rejects(setupBuckets({ listBuckets: async () => ({ data: [], error: null }), createBucket: async () => ({ error: { message: 'create denied' } }) }), /create denied/);
  await assert.rejects(setupBuckets({ listBuckets: async () => ({ data: [{ id: 'logos', public: true }], error: null }), updateBucket: async () => ({ error: { message: 'update denied' } }) }), /update denied/);
  console.log('Preparación local: restricciones, configuración, idempotencia y errores correctos.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
