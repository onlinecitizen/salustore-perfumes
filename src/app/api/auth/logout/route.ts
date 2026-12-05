import { NextResponse } from 'next/server';
import { deleteSession, SESSION_COOKIE } from '@/lib/auth';
import { assertSameOrigin, errorResponse, readCookie } from '@/lib/api';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const token = readCookie(req, SESSION_COOKIE);
    if (token) await deleteSession(token);
    const res = NextResponse.json({ ok: true });
    res.cookies.set({ name: SESSION_COOKIE, value: '', path: '/', maxAge: 0 });
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
