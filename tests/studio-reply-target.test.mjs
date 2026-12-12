import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const requireWeb = createRequire(
  new URL('../apps/web/package.json', import.meta.url)
);

const ts = requireWeb('typescript');

const source = readFileSync(
  new URL(
    '../apps/web/src/lib/studioEngagement.ts',
    import.meta.url
  ),
  'utf8'
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

function fixture() {
  const calls = [];

  const session = {
    user: { id: 'account-a' },
    access_token: 'token-a',
  };

  let response = {
    comment_id: 'comment-a',
    display_name: 'Creator A',
  };

  let failure = null;

  const module = { exports: {} };

  runInNewContext(compiled, {
    module,
    exports: module.exports,

    require(name) {
      if (name === './supabase') {
        return {
          supabase: {
            rpc() {
              throw new Error(
                'Unexpected unbound RPC request'
              );
            },
          },
        };
      }

      if (name === './sessionMutation') {
        return {
          async sessionMutation(
            expected,
            name,
            args
          ) {
            calls.push({
              session: expected,
              name,
              args,
            });

            if (failure) throw failure;

            return response;
          },
        };
      }

      throw new Error(
        `Unexpected import: ${name}`
      );
    },
  });

  return {
    calls,
    session,

    setResponse(value) {
      response = value;
    },

    setFailure(value) {
      failure = value;
    },

    resolve(
      postId = 'post-a',
      commentId = 'comment-a'
    ) {
      return module.exports
        .revalidateStudioReplyTarget(
          session,
          postId,
          commentId
        );
    },
  };
}

test('reply target returns validated metadata', async () => {
  const f = fixture();
  const result = await f.resolve();

  assert.equal(result.comment_id, 'comment-a');
  assert.equal(result.display_name, 'Creator A');
});

test('reply target uses session-bound RPC', async () => {
  const f = fixture();

  await f.resolve();

  assert.equal(f.calls.length, 1);

  const call = f.calls[0];

  assert.equal(call.session, f.session);
  assert.equal(
    call.name,
    'revalidate_studio_reply_target'
  );
  assert.equal(
    call.args.p_post_id,
    'post-a'
  );
  assert.equal(
    call.args.p_comment_id,
    'comment-a'
  );
});

test('unavailable reply target returns null', async () => {
  const f = fixture();

  f.setResponse(null);

  assert.equal(await f.resolve(), null);
});

test('incorrect reply target ID is rejected', async () => {
  const f = fixture();

  f.setResponse({
    comment_id: 'comment-b',
    display_name: 'Creator B',
  });

  await assert.rejects(
    f.resolve(),
    /Invalid reply-target response/
  );
});

test('missing reply target ID is rejected', async () => {
  const f = fixture();

  f.setResponse({
    display_name: 'Creator A',
  });

  await assert.rejects(
    f.resolve(),
    /Invalid reply-target response/
  );
});

test('missing display name is rejected', async () => {
  const f = fixture();

  f.setResponse({
    comment_id: 'comment-a',
  });

  await assert.rejects(
    f.resolve(),
    /Invalid reply-target response/
  );
});

test('invalid display name is rejected', async () => {
  const f = fixture();

  f.setResponse({
    comment_id: 'comment-a',
    display_name: 123,
  });

  await assert.rejects(
    f.resolve(),
    /Invalid reply-target response/
  );
});

test('array response is rejected', async () => {
  const f = fixture();

  f.setResponse([]);

  await assert.rejects(
    f.resolve(),
    /Invalid reply-target response/
  );
});

test('primitive response is rejected', async () => {
  const f = fixture();

  f.setResponse('unexpected');

  await assert.rejects(
    f.resolve(),
    /Invalid reply-target response/
  );
});

test('unexpected metadata is not propagated', async () => {
  const f = fixture();

  f.setResponse({
    comment_id: 'comment-a',
    display_name: 'Creator A',
    body: 'Unnecessary comment content',
    internal_id: 'internal-value',
  });

  const result = await f.resolve();

  assert.deepEqual(
    Object.keys(result).sort(),
    ['comment_id', 'display_name']
  );
});

test('empty post ID prevents RPC dispatch', async () => {
  const f = fixture();

  await assert.rejects(
    f.resolve(''),
    /Invalid reply target/
  );

  assert.equal(f.calls.length, 0);
});

test('empty comment ID prevents RPC dispatch', async () => {
  const f = fixture();

  await assert.rejects(
    f.resolve('post-a', '   '),
    /Invalid reply target/
  );

  assert.equal(f.calls.length, 0);
});

test('session failure propagates without retry', async () => {
  const f = fixture();

  f.setFailure(
    new Error('Session changed during operation.')
  );

  await assert.rejects(
    f.resolve(),
    /Session changed/
  );

  assert.equal(f.calls.length, 1);
});

test('network failure propagates without retry', async () => {
  const f = fixture();

  f.setFailure(new Error('Network unavailable'));

  await assert.rejects(
    f.resolve(),
    /Network unavailable/
  );

  assert.equal(f.calls.length, 1);
});

test('permission denial propagates without fallback', async () => {
  const f = fixture();

  f.setFailure(new Error('Active account required.'));

  await assert.rejects(
    f.resolve(),
    /Active account required/
  );

  assert.equal(f.calls.length, 1);
});