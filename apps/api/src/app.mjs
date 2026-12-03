import { createServer } from 'node:http';
import { healthResponse, healthPath } from '@platform/contracts';
const allowedOrigins = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  ...(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)
]);
export function createApi() {
  return createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Vary', 'Origin');
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.has(origin)) { res.writeHead(403); return res.end(JSON.stringify({error:'origin_not_allowed'})); }
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
    const path = (req.url ?? '').split('?')[0];
    if (path !== healthPath) { res.writeHead(404); return res.end(JSON.stringify({error:'not_found'})); }
    if (req.method !== 'GET') { res.setHeader('Allow','GET'); res.writeHead(405); return res.end(JSON.stringify({error:'method_not_allowed'})); }
    res.writeHead(200); res.end(JSON.stringify(healthResponse()));
  });
}

