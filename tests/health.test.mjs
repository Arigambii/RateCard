import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApi } from '../apps/api/src/app.mjs';
import { checkHealth, isHealthResponse, healthResponse } from '../packages/contracts/src/index.js';
test('shared health contract accepts valid data and rejects invalid data', () => {
  assert.equal(isHealthResponse(healthResponse()), true);
  assert.equal(isHealthResponse({status:'ok'}), false);
  assert.equal(isHealthResponse(null), false);
});
test('API contract, status codes and origin controls', async (t) => {
  const server = createApi(); server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.deepEqual(await checkHealth(base), healthResponse());
  const allowed = await fetch(`${base}/api/v1/health`, {headers:{Origin:'http://localhost:3000'}});
  assert.equal(allowed.status,200); assert.equal(allowed.headers.get('access-control-allow-origin'),'http://localhost:3000');
  const blocked = await fetch(`${base}/api/v1/health`, {headers:{Origin:'https://example.org'}});
  assert.equal(blocked.status,403); assert.equal(blocked.headers.get('access-control-allow-origin'),null);
  assert.equal((await fetch(`${base}/missing`)).status,404);
  assert.equal((await fetch(`${base}/api/v1/health`,{method:'POST'})).status,405);
});
test('client rejects an unexpected payload', async () => {
  await assert.rejects(checkHealth('http://localhost:4000', async () => new Response(JSON.stringify({status:'bad'}))), /Unexpected API response/);
});
