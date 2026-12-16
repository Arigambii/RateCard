import test from 'node:test';
import assert from 'node:assert/strict';
import { runCreatorMediaCleanup } from '../apps/api/src/creatorMediaCleanup.mjs';
const env = { CREATOR_MEDIA_CLEANUP_ENABLED: 'true', CREATOR_MEDIA_SUPABASE_URL: 'http://127.0.0.1:55321', CREATOR_MEDIA_SERVICE_ROLE_KEY: 'fake.test.jwt' };
const media_id = '01234567-1234-1234-1234-123456789abc';
const item = { media_id, storage_path: media_id + '.jpg', byte_size: 100 };
function mock(responses) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, ...init, body: JSON.parse(init.body) });
    assert.ok(responses.length, 'Unexpected HTTP request');
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return new Response(JSON.stringify(next.body), { status: next.status ?? 200 });
  };
  return { calls, fetcher };
}
const ok = body => ({ body });
test('disabled by default; no requests', async () => {
  const m = mock([]);
  assert.deepEqual(await runCreatorMediaCleanup({}, m.fetcher), { status: 'disabled' });
  assert.equal(m.calls.length, 0);
});
test('missing credentials or unsafe URL stops before requests', async () => {
  const m = mock([]);
  await assert.rejects(runCreatorMediaCleanup({ ...env, CREATOR_MEDIA_SERVICE_ROLE_KEY: '' }, m.fetcher), /service-role/);
  await assert.rejects(runCreatorMediaCleanup({ ...env, CREATOR_MEDIA_SUPABASE_URL: 'http://example.com' }, m.fetcher), /configuration/);
  assert.equal(m.calls.length, 0);
});
test('empty candidate batch skips storage deletion', async () => {
  const m = mock([ok(2), ok([])]);
  assert.deepEqual(await runCreatorMediaCleanup(env, m.fetcher), { status: 'complete', expired: 2, candidates: 0, acknowledged: 0, acknowledgedBytes: 0 });
  assert.equal(m.calls.length, 2);
});
test('eligible paths sent only to correct bucket with bounded RPCs', async () => {
  const m = mock([ok(1), ok([item]), ok([{ name: item.storage_path, bucket_id: 'creator-campaign-media' }])]);
  const result = await runCreatorMediaCleanup(env, m.fetcher);
  assert.equal(result.acknowledgedBytes, 100);
  assert.equal(result.acknowledged, 1);
  assert.equal(m.calls[0].url, env.CREATOR_MEDIA_SUPABASE_URL + '/rest/v1/rpc/expire_creator_campaign_media');
  assert.equal(m.calls[1].url, env.CREATOR_MEDIA_SUPABASE_URL + '/rest/v1/rpc/get_creator_campaign_media_cleanup_candidates');
  assert.deepEqual(m.calls.slice(0, 2).map(c => c.body), [{ p_limit: 100 }, { p_limit: 100 }]);
  assert.equal(m.calls[2].url, env.CREATOR_MEDIA_SUPABASE_URL + '/storage/v1/object/creator-campaign-media');
  assert.equal(m.calls[2].method, 'DELETE');
  assert.deepEqual(m.calls[2].body, { prefixes: [item.storage_path] });
  assert.equal(m.calls[2].redirect, 'error');
});
test('malformed paths, duplicate records and oversized batches fail closed', async () => {
  for (const list of [[{ ...item, storage_path: '../other.jpg' }], [item, item], Array(101).fill(item), [{ ...item, byte_size: 0 }]]) {
    const m = mock([ok(0), ok(list)]);
    await assert.rejects(runCreatorMediaCleanup(env, m.fetcher), /invalid candidate/);
    assert.equal(m.calls.length, 2);
  }
});
test('invalid expiration response prevents further requests', async () => {
  const m = mock([ok(101)]);
  await assert.rejects(runCreatorMediaCleanup(env, m.fetcher), /expiration count/);
  assert.equal(m.calls.length, 1);
});
test('RPC failure does not invoke deletion or expose response body', async () => {
  const m = mock([ok(0), { status: 403, body: 'secret response' }]);
  await assert.rejects(runCreatorMediaCleanup(env, m.fetcher), { message: 'Cleanup selection: HTTP 403' });
  assert.equal(m.calls.length, 2);
});
test('partial acknowledgements and storage failures are surfaced', async () => {
  for (const response of [ok([]), { status: 500, body: 'secret response' }, new Error('secret transport')]) {
    const m = mock([ok(0), ok([item]), response]);
    await assert.rejects(runCreatorMediaCleanup(env, m.fetcher), /Cleanup (incomplete|deletion)/);
    assert.equal(m.calls.length, 3);
  }
});
test('unexpected deletion acknowledgement is rejected', async () => {
  const m = mock([ok(0), ok([item]), ok([{ name: item.storage_path, bucket_id: 'other' }])]);
  await assert.rejects(runCreatorMediaCleanup(env, m.fetcher), /unexpected deletion/);
});
test('next run with no remaining candidates skips deletion', async () => {
  const m = mock([ok(0), ok([item]), ok([{ name: item.storage_path, bucket_id: 'creator-campaign-media' }]), ok(0), ok([])]);
  await runCreatorMediaCleanup(env, m.fetcher);
  const retry = await runCreatorMediaCleanup(env, m.fetcher);
  assert.equal(retry.acknowledged, 0);
  assert.equal(m.calls.length, 5);
});
