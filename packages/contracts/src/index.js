export const PRODUCT = Object.freeze({ name: 'Entrepreneur Platform', tagline: 'Discover people. Build relationships. Create opportunities.', version: '0.1.0' });
export const healthPath = '/api/v1/health';
export function healthResponse() { return { status: 'ok', service: 'platform-api', version: PRODUCT.version }; }
export function isHealthResponse(value) { return value !== null && typeof value === 'object' && value.status === 'ok' && value.service === 'platform-api' && typeof value.version === 'string'; }
export async function checkHealth(baseUrl, fetcher = globalThis.fetch) {
  const url = new URL(baseUrl);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Invalid API protocol');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetcher(new URL(healthPath, url).toString(), { signal: controller.signal });
    if (!response.ok) throw new Error(`API returned HTTP ${response.status}`);
    const data = await response.json();
    if (!isHealthResponse(data)) throw new Error('Unexpected API response');
    return data;
  } finally { clearTimeout(timeout); }
}
