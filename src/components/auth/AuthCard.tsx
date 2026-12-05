'use client';

import { LangSwitch, useI18n } from '../i18n';
import { BrandMark } from '../Brand';

export function AuthCard({ title, subtitle, children, storeName, hasLogo }: { title: string; subtitle: string; children: React.ReactNode; storeName: string; hasLogo: boolean }) {
  const { t } = useI18n();
  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-gradient-to-br from-plum-950 via-plum-900 to-plum-800 px-4 py-10">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-gold-500/10 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-32 -left-20 size-96 rounded-full bg-plum-500/20 blur-3xl" />
      <div className="absolute right-4 top-4"><LangSwitch /></div>
      <div className="animate-in relative w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandMark className="size-14" logo={hasLogo} />
          <p className="mt-4 font-display text-2xl font-semibold tracking-[0.12em] text-white">{storeName}</p>
          <p className="mt-1 text-xs uppercase tracking-[0.3em] text-gold-300">{t('app.tagline')}</p>
        </div>
        <div className="rounded-2xl bg-white p-6 shadow-2xl">
          <h1 className="font-display text-xl font-semibold text-plum-950">{title}</h1>
          <p className="mb-5 mt-1 text-sm text-plum-700/80">{subtitle}</p>
          {children}
        </div>
      </div>
    </div>
  );
}
