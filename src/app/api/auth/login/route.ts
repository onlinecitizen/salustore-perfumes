import { NextResponse } from 'next/server';
import { login } from '@/lib/auth';
import { assertSameOrigin, errorResponse, sessionCookie } from '@/lib/api';
import { homeFor } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await req.json().catch(() => ({}));
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
    const { actor, token, expiresAt } = await login(body?.username, body?.password, ip);
    const res = NextResponse.json({ ok: true, data: { role: actor.role, home: homeFor(actor.role), language: actor.language } });
    res.cookies.set(sessionCookie(token, expiresAt));
    if (actor.language) res.cookies.set({ name: 'lang', value: actor.language, path: '/', maxAge: 31536000, sameSite: 'lax' });
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
