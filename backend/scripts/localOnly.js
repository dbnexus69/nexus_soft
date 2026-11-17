/** Impide preparar o probar datos contra una base o un Storage remotos. */
function assertLocal(env = process.env) {
  const protocols = { DATABASE_URL: ['postgres:', 'postgresql:'], DIRECT_URL: ['postgres:', 'postgresql:'], SUPABASE_URL: ['http:', 'https:'] };
  for (const [name, allowed] of Object.entries(protocols)) {
    let url;
    try { url = new URL(env[name]); } catch { throw new Error(`${name} must be a valid local URL`); }
    if (!allowed.includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
      throw new Error(`${name} must point to localhost; refusing to run against a remote service`);
    }
  }
}

if (require.main === module) {
  require('dotenv').config();
  try { assertLocal(); } catch (error) { console.error('[LOCAL_ONLY_CHECK_FAILED]', error.message); process.exitCode = 1; }
}
module.exports = { assertLocal };
