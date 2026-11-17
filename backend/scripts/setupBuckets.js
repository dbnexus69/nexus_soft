const { BUCKETS, storage } = require('../src/utils/almacenamiento');

/** Crea los buckets ausentes y ajusta su configuración, sin borrar objetos. */
async function setupBuckets(client = storage()) {
  const { data: buckets, error } = await client.listBuckets();
  if (error) throw new Error(`Cannot list storage buckets: ${error.message}`);
  for (const [name, config] of Object.entries(BUCKETS)) {
    const bucket = buckets.find(bucket => bucket.id === name);
    const sameTypes = JSON.stringify([...(bucket?.allowed_mime_types || [])].sort()) === JSON.stringify([...config.allowedMimeTypes].sort());
    if (bucket && bucket.public === config.public && Number(bucket.file_size_limit) === config.fileSizeLimit && sameTypes) {
      console.log(`  correcto: ${name}`);
      continue;
    }
    const { error } = bucket ? await client.updateBucket(name, config) : await client.createBucket(name, config);
    if (error) throw new Error(`Cannot ${bucket ? 'update' : 'create'} bucket ${name}: ${error.message}`);
    console.log(`  ${bucket ? 'ajustado' : 'creado'}: ${name}`);
  }
}

if (require.main === module) {
  require('dotenv').config();
  const { assertLocal } = require('./localOnly');
  (async () => { assertLocal(); await setupBuckets(); })()
    .catch(error => { console.error('[STORAGE_BUCKET_SETUP_FAILED]', error.message); process.exitCode = 1; });
}
module.exports = { setupBuckets };
