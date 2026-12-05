'use client';

import { translate, type Lang } from './i18n/dictionary';

export class ClientError extends Error {
  constructor(message: string, readonly code: string, readonly key: string, readonly params: Record<string, string | number>) {
    super(message);
  }
}

/** Call a server action. Throws ClientError with a translated message. */
export async function rpc<T = unknown>(action: string, input?: unknown, lang: Lang = 'sw'): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/rpc/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: input === undefined ? '' : JSON.stringify(input),
    });
  } catch {
    throw new ClientError(translate(lang, 'err.network'), 'NETWORK', 'err.network', {});
  }
  return handle<T>(res, lang);
}

export async function handle<T>(res: Response, lang: Lang): Promise<T> {
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.ok) {
    const e = body?.error ?? { code: 'INTERNAL', key: 'err.internal', params: {} };
    if (e.code === 'UNAUTHENTICATED' && typeof window !== 'undefined' && e.key === 'err.unauthenticated') {
      // Session expired: a full reload clears all client state before showing the sign-in page.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/login');
    }
    throw new ClientError(translate(lang, e.key, e.params ?? {}), e.code, e.key, e.params ?? {});
  }
  return body.data as T;
}

export function newIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

/** Parse user-typed money ("12,500" -> 12500). Returns NaN when invalid. */
export function parseMoneyInput(s: string): number {
  const clean = s.replace(/[\s,]/g, '');
  if (!/^\d+$/.test(clean)) return NaN;
  const n = Number(clean);
  return Number.isSafeInteger(n) ? n : NaN;
}
