import * as SecureStore from 'expo-secure-store';
import type { AuthTokens } from '@fitflow/shared';

/** The API as the phone sees it (see .env.example); routes live under /v1. */
const BASE = `${(process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:4000').replace(/\/$/, '')}/v1`;
const SESSION_KEY = 'fitflow.session';

type Tokens = Pick<AuthTokens, 'accessToken' | 'refreshToken'>;

let session: Tokens | null = null;
let onSessionLost: (() => void) | null = null;
let refreshing: Promise<boolean> | null = null;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Called once at start-up: the tokens saved by the last login, if any. */
export async function loadSession(): Promise<boolean> {
  const saved = await SecureStore.getItemAsync(SESSION_KEY);
  session = saved ? (JSON.parse(saved) as Tokens) : null;
  return !!session;
}

export async function saveSession(tokens: Tokens): Promise<void> {
  session = { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
}

export async function clearSession(): Promise<void> {
  session = null;
  await SecureStore.deleteItemAsync(SESSION_KEY);
}

export const currentRefreshToken = () => session?.refreshToken ?? null;

/** The auth provider listens here to show the login screen when the session ends. */
export function onSessionEnded(fn: () => void) {
  onSessionLost = fn;
}

/**
 * Swaps the refresh token for new tokens. Refresh tokens rotate and a reused one ends every
 * session, so parallel 401s share one refresh. Only a 400/401 ends the session: a network
 * error or a server error keeps it, so a bad signal doesn't log the member out.
 */
function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    const res = await fetch(`${BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: session?.refreshToken }),
    });
    if (res.ok) {
      await saveSession((await res.json()) as Tokens);
      return true;
    }
    if (res.status === 400 || res.status === 401) {
      await clearSession();
      onSessionLost?.();
      return false;
    }
    throw new ApiError(res.status, 'The server is not responding. Try again.');
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** First field error, else the message: what the API's error body says, in one line. */
function errorMessage(body: unknown, status: number): string {
  const b = body as { message?: unknown; issues?: { message?: string }[] } | null;
  if (b?.issues?.[0]?.message) return b.issues[0].message;
  if (typeof b?.message === 'string') return b.message;
  return status >= 500 ? 'Something went wrong on the server.' : `Request failed (${status})`;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const send = () =>
    fetch(`${BASE}${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(session && { authorization: `Bearer ${session.accessToken}` }),
        ...init.headers,
      },
    });
  let res = await send();
  if (res.status === 401 && session && (await refresh())) res = await send();
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => null);
    throw new ApiError(res.status, errorMessage(body, res.status));
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const post = <T>(path: string, body: unknown = {}) =>
  api<T>(path, { method: 'POST', body: JSON.stringify(body) });
