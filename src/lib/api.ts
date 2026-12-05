import { NextResponse } from 'next/server';
import { AppError } from './errors';
import { actorFromToken, SESSION_COOKIE } from './auth';
import type { Actor } from './rbac';

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export async function actorFromRequest(req: Request): Promise<Actor | null> {
  return actorFromToken(readCookie(req, SESSION_COOKIE));
}

/**
 * CSRF defence for state-changing requests: the browser-supplied Origin (or
 * Sec-Fetch-Site) must show the request came from this site. Session cookies
 * are also SameSite=Lax.
 */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get('origin');
  const site = req.headers.get('sec-fetch-site');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (origin) {
    try {
      if (new URL(origin).host === host) return;
    } catch {
      /* fallthrough */
    }
    throw new AppError('FORBIDDEN', 'err.badOrigin', 'Cross-site request blocked');
  }
  if (site === 'same-origin' || site === 'none') return;
  throw new AppError('FORBIDDEN', 'err.badOrigin', 'Cross-site request blocked');
}

export function errorResponse(e: unknown) {
  if (e instanceof AppError) {
    return NextResponse.json({ error: { code: e.code, key: e.key, message: e.message, params: e.params } }, { status: e.status });
  }
  const pg = e as { code?: string; message?: string };
  // Constraint violations that slipped past validation: report as a conflict, not a crash.
  if (pg?.code && /^(23|P0)/.test(pg.code)) {
    console.warn('[db constraint]', pg.code, pg.message);
    return NextResponse.json({ error: { code: 'CONFLICT', key: 'err.constraint', message: 'The change conflicts with existing data', params: {} } }, { status: 409 });
  }
  console.error('[api error]', e);
  return NextResponse.json({ error: { code: 'INTERNAL', key: 'err.internal', message: 'Something went wrong. Nothing was saved.', params: {} } }, { status: 500 });
}

export function sessionCookie(token: string, expires: Date) {
  return {
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production' && process.env.INSECURE_COOKIES !== 'true',
    path: '/',
    expires,
  };
}
