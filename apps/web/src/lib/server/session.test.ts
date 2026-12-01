/**
 * Tests for the BFF session helpers: CSRF origin check, body size cap and token refresh.
 *   pnpm --filter @fitflow/web test
 * Runs with --conditions=react-server so the `server-only` import resolves outside Next.js.
 */
import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import type { NextRequest } from 'next/server';
import type { LoginResponse } from '@fitflow/shared';
import { MAX_BODY_BYTES, isSameOrigin, readBody, refreshSession } from './session';

// The refresh cache clears itself with a 30 s timer; fake timers keep the test from waiting.
mock.timers.enable({ apis: ['setTimeout'] });

function fakeRequest(headers: Record<string, string>, body?: string): NextRequest {
  const map = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    headers: { get: (name: string) => map.get(name.toLowerCase()) ?? null },
    body: body === undefined ? null : new Blob([body]).stream(),
  } as unknown as NextRequest;
}

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
const stubFetch = (impl: () => Promise<Response>) => {
  let calls = 0;
  globalThis.fetch = (() => {
    calls++;
    return impl();
  }) as typeof fetch;
  return () => calls;
};

const session = {
  accessToken: 'new-access',
  refreshToken: 'new-refresh',
  expiresIn: 900,
  user: {},
} as unknown as LoginResponse;

test('isSameOrigin accepts only requests from the app itself', () => {
  const host = { host: 'localhost:3000' };
  assert.equal(isSameOrigin(fakeRequest({ ...host, origin: 'http://localhost:3000' })), true);
  assert.equal(isSameOrigin(fakeRequest(host)), false); // no Origin header: refuse
  assert.equal(isSameOrigin(fakeRequest({ ...host, origin: 'https://evil.example' })), false);
  assert.equal(isSameOrigin(fakeRequest({ ...host, origin: 'not a url' })), false);
});

test('readBody returns the text, or null when it is too large', async () => {
  assert.equal(await readBody(fakeRequest({}, '{"a":1}')), '{"a":1}');
  assert.equal(await readBody(fakeRequest({})), '');
  assert.equal(await readBody(fakeRequest({}, 'x'.repeat(MAX_BODY_BYTES + 1))), null);
  // A declared size over the limit is refused without reading anything.
  const declared = fakeRequest({ 'content-length': String(MAX_BODY_BYTES + 1) }, 'small');
  assert.equal(await readBody(declared), null);
});

test('refreshSession: only a rejected token ends the session', async () => {
  stubFetch(async () => new Response(null, { status: 401 }));
  assert.equal(await refreshSession('token-revoked'), null);

  stubFetch(async () => new Response(null, { status: 503 }));
  await assert.rejects(refreshSession('token-api-down'));

  stubFetch(async () => new Response(null, { status: 429 }));
  await assert.rejects(refreshSession('token-rate-limited'));

  stubFetch(async () => {
    throw new TypeError('fetch failed');
  });
  await assert.rejects(refreshSession('token-network-error'));

  // Failures are not cached: once the API is back, the same token refreshes fine.
  const calls = stubFetch(async () => Response.json(session));
  assert.deepEqual(await refreshSession('token-network-error'), session);
  assert.equal(calls(), 1);
});

test('refreshSession: parallel requests share one refresh call', async () => {
  const calls = stubFetch(async () => Response.json(session));
  const [a, b] = await Promise.all([
    refreshSession('token-shared'),
    refreshSession('token-shared'),
  ]);
  assert.equal(calls(), 1);
  assert.deepEqual(a, session);
  assert.deepEqual(b, session);
});
