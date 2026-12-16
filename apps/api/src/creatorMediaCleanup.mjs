const BUCKET = 'creator-campaign-media';
const LIMIT = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function configuration(env) {
  let url;
  try { url = new URL(env.CREATOR_MEDIA_SUPABASE_URL); }
  catch { throw new Error('Cleanup configuration invalid'); }
  const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
      !(url.protocol === 'https:' || (local && url.protocol === 'http:' && url.port === '55321'))) {
    throw new Error('Cleanup configuration invalid');
  }
  const key = env.CREATOR_MEDIA_SERVICE_ROLE_KEY;
  if (typeof key !== 'string' || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)) {
    throw new Error('Cleanup requires a service-role JWT');
  }
  return { origin: url.origin, key };
}

async function request(config, path, method, body, fetcher, stage) {
  let response;
  try {
    response = await fetcher(config.origin + path, {
      method, redirect: 'error',
      headers: { apikey: config.key, Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(20000),
    });
  } catch { throw new Error(`Cleanup ${stage}: transport failure`); }
  if (!response.ok) throw new Error(`Cleanup ${stage}: HTTP ${response.status}`);
  try { return await response.json(); }
  catch { throw new Error(`Cleanup ${stage}: invalid JSON`); }
}

function validateCandidates(items) {
  if (!Array.isArray(items) || items.length > LIMIT) throw new Error('Cleanup invalid candidate batch');
  const paths = new Map();
  for (const item of items) {
    if (!item || typeof item.media_id !== 'string' || !UUID.test(item.media_id) ||
        typeof item.storage_path !== 'string' ||
        !['.jpg', '.png', '.webp'].some(ext => item.storage_path === item.media_id + ext) ||
        !Number.isSafeInteger(item.byte_size) || item.byte_size < 1 || item.byte_size > 10485760 ||
        paths.has(item.storage_path) || [...paths.values()].some(x => x.media_id === item.media_id)) {
      throw new Error('Cleanup invalid candidate record');
    }
    paths.set(item.storage_path, item);
  }
  return paths;
}

export async function runCreatorMediaCleanup(env, fetcher = fetch) {
  if (env.CREATOR_MEDIA_CLEANUP_ENABLED !== 'true') return { status: 'disabled' };
  const config = configuration(env);
  const expired = await request(config, '/rest/v1/rpc/expire_creator_campaign_media', 'POST', { p_limit: LIMIT }, fetcher, 'expiration');
  if (!Number.isInteger(expired) || expired < 0 || expired > LIMIT) throw new Error('Cleanup invalid expiration count');
  const candidates = validateCandidates(await request(config, '/rest/v1/rpc/get_creator_campaign_media_cleanup_candidates', 'POST', { p_limit: LIMIT }, fetcher, 'selection'));
  if (!candidates.size) return { status: 'complete', expired, candidates: 0, acknowledged: 0, acknowledgedBytes: 0 };
  const deleted = await request(config, `/storage/v1/object/${BUCKET}`, 'DELETE', { prefixes: [...candidates.keys()] }, fetcher, 'deletion');
  if (!Array.isArray(deleted)) throw new Error('Cleanup invalid deletion response');
  const seen = new Set();
  let acknowledgedBytes = 0;
  for (const item of deleted) {
    if (!item || item.bucket_id !== BUCKET || !candidates.has(item.name) || seen.has(item.name)) {
      throw new Error('Cleanup unexpected deletion acknowledgement');
    }
    seen.add(item.name);
    acknowledgedBytes += candidates.get(item.name).byte_size;
  }
  // A missing acknowledgement can also mean a concurrent run removed the object.
  // Fail visibly; the next run selects only objects still present in storage metadata.
  if (seen.size !== candidates.size) throw new Error('Cleanup incomplete deletion acknowledgement; retry next run');
  return { status: 'complete', expired, candidates: candidates.size, acknowledged: seen.size, acknowledgedBytes };
}
