import { NextResponse } from 'next/server';
import { setupFirstOwner } from '@/lib/services/users';
import { createSession } from '@/lib/auth';
import { assertSameOrigin, errorResponse, sessionCookie } from '@/lib/api';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await req.json().catch(() => ({}));
    const u = await setupFirstOwner(body);
    const { token, expiresAt } = await createSession(u.id);
    const res = NextResponse.json({ ok: true, data: { home: '/dashboard' } });
    res.cookies.set(sessionCookie(token, expiresAt));
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
