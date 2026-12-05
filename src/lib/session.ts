import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { actorFromToken, SESSION_COOKIE } from './auth';
import { can, homeFor, type Actor, type Permission } from './rbac';
import { normalizeLang, type Lang } from './i18n/dictionary';
import { getStore } from './services/store';

export const getActor = cache(async (): Promise<Actor | null> => {
  const jar = await cookies();
  return actorFromToken(jar.get(SESSION_COOKIE)?.value);
});

/** Language priority: explicit cookie > user profile > store default > Swahili. */
export const getLang = cache(async (): Promise<Lang> => {
  const jar = await cookies();
  const fromCookie = normalizeLang(jar.get('lang')?.value);
  if (fromCookie) return fromCookie;
  const actor = await getActor();
  if (actor?.language) return actor.language;
  try {
    return (await getStore()).default_language;
  } catch {
    return 'sw';
  }
});

/** Server-side page guard. Redirects instead of rendering restricted data. */
export async function requirePage(perm?: Permission): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect('/login');
  if (perm) {
    const store = perm === 'export.csv' ? await getStore() : null;
    if (!can(actor, perm, { mamaCanExport: store?.mama_can_export })) redirect(homeFor(actor.role));
  }
  return actor;
}
