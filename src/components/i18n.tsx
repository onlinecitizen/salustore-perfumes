'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { translate, type Lang } from '@/lib/i18n/dictionary';

interface I18nCtx {
  lang: Lang;
  /** Store timezone for displaying dates. */
  tz: string;
  t: (key: string, params?: Record<string, string | number>) => string;
  setLang: (l: Lang) => Promise<void>;
}

const Ctx = createContext<I18nCtx | null>(null);

export function I18nProvider({ initialLang, tz = 'Africa/Dar_es_Salaam', children }: { initialLang: Lang; tz?: string; children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const router = useRouter();
  const t = useCallback((key: string, params?: Record<string, string | number>) => translate(lang, key, params), [lang]);
  const setLang = useCallback(
    async (l: Lang) => {
      setLangState(l);
      document.documentElement.lang = l;
      try {
        localStorage.setItem('lang', l);
      } catch {
        /* storage unavailable */
      }
      // Persist: cookie + user profile (server).
      await fetch('/api/language', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang: l }) }).catch(() => undefined);
      router.refresh();
    },
    [router],
  );
  const value = useMemo(() => ({ lang, tz, t, setLang }), [lang, tz, t, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n outside provider');
  return v;
}

export function LangSwitch({ compact = false }: { compact?: boolean }) {
  const { lang, setLang } = useI18n();
  return (
    <div role="group" aria-label="Language" className={`inline-flex rounded-full border border-plum-200 bg-white p-0.5 text-xs font-semibold ${compact ? '' : 'shadow-sm'}`}>
      {(['sw', 'en'] as const).map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => lang !== l && setLang(l)}
          aria-pressed={lang === l}
          data-testid={`lang-${l}`}
          className={`rounded-full px-2.5 py-1 uppercase transition-colors ${lang === l ? 'bg-plum-800 text-gold-100' : 'text-plum-700 hover:bg-plum-50'}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
