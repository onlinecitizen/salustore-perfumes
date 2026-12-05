import { NextResponse } from 'next/server';
import { actorFromRequest, assertSameOrigin, errorResponse } from '@/lib/api';
import { setLanguage } from '@/lib/services/users';
import { AppError } from '@/lib/errors';

export const dynamic = 'force-dynamic';

/** Saves the language in a cookie and, when signed in, on the user profile. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = await req.json().catch(() => ({}));
    const lang = body?.lang;
    if (lang !== 'sw' && lang !== 'en') throw new AppError('VALIDATION', 'err.invalidField', 'Invalid language');
    const actor = await actorFromRequest(req);
    if (actor) await setLanguage(actor, lang);
    const res = NextResponse.json({ ok: true, data: { lang } });
    res.cookies.set({ name: 'lang', value: lang, path: '/', maxAge: 31536000, sameSite: 'lax' });
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
