'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Palette } from 'lucide-react';
import { useI18n } from './i18n';
import { Button, Modal, cx, useToast, useOnChange } from './ui';
import { rpc, ClientError } from '@/lib/client';
import { PRESETS, PRESET_COLORS, THEME_VARS, parseTheme, resolveColors, themeStyle, type Theme } from '@/lib/theme';

/** Apply a theme to the page immediately (used for live preview). */
export function applyTheme(t: Theme | null | unknown) {
  const root = document.documentElement;
  for (const v of THEME_VARS) root.style.removeProperty(v);
  for (const [k, v] of Object.entries(themeStyle(t))) root.style.setProperty(k, v);
}

export function AppearanceButton({ onClick }: { onClick: () => void }) {
  const { t } = useI18n();
  return (
    <button type="button" onClick={onClick} data-testid="appearance-btn" className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-plum-200 hover:bg-white/5 hover:text-white">
      <Palette className="size-4" aria-hidden /> {t('th.title')}
    </button>
  );
}

export function AppearanceModal({ open, onClose, myTheme, storeTheme, isOwner }: {
  open: boolean; onClose: () => void; myTheme: unknown; storeTheme: unknown; isOwner: boolean;
}) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const router = useRouter();
  const saved = myTheme ? parseTheme(myTheme) : parseTheme(storeTheme);
  const [draft, setDraft] = useState<Theme>(saved);
  const [pending, setPending] = useState(false);
  useOnChange(open, (o) => { if (o) setDraft(saved); });

  const preview = (next: Theme) => {
    setDraft(next);
    applyTheme(next);
  };
  const close = () => {
    applyTheme(saved); // discard the preview
    onClose();
  };
  const save = async (action: 'mine' | 'store' | 'reset') => {
    setPending(true);
    try {
      if (action === 'store') await rpc('appearance.setStore', { theme: draft }, lang);
      else await rpc('appearance.setMine', { theme: action === 'reset' ? null : draft }, lang);
      applyTheme(action === 'reset' ? parseTheme(storeTheme) : draft);
      toast('success', t('c.saved'));
      onClose();
      router.refresh();
    } catch (e) {
      toast('error', e instanceof ClientError ? e.message : t('err.internal'));
    } finally {
      setPending(false);
    }
  };

  const colors = resolveColors(draft);
  const setCustom = (k: 'primary' | 'accent' | 'sidebar', v: string) => preview({ ...draft, preset: 'custom', ...colors, [k]: v });

  return (
    <Modal open={open} onClose={close} title={t('th.title')} size="lg"
      footer={
        <>
          {myTheme != null && <Button variant="ghost" onClick={() => save('reset')} disabled={pending} className="mr-auto">{t('th.useStore')}</Button>}
          <Button variant="secondary" onClick={close}>{t('c.cancel')}</Button>
          {isOwner && <Button variant="secondary" onClick={() => save('store')} loading={pending} data-testid="theme-save-store">{t('th.saveStore')}</Button>}
          <Button onClick={() => save('mine')} loading={pending} data-testid="theme-save">{t('th.saveMine')}</Button>
        </>
      }>
      <div className="flex flex-col gap-5">
        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-plum-700">{t('th.presets')}</h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {PRESETS.filter((p) => p !== 'custom').map((p) => {
              const c = PRESET_COLORS[p];
              const active = draft.preset === p;
              return (
                <button key={p} type="button" onClick={() => preview({ ...draft, preset: p, primary: undefined, accent: undefined, sidebar: undefined })}
                  aria-pressed={active} data-testid={`theme-${p}`}
                  className={cx('flex items-center gap-3 rounded-xl border p-3 text-left text-sm font-semibold transition-colors', active ? 'border-plum-700 ring-2 ring-plum-300' : 'border-plum-100 hover:border-plum-300')}>
                  <span className="flex -space-x-1.5" aria-hidden>
                    {[c.sidebar, c.primary, c.accent].map((x) => <span key={x} className="size-6 rounded-full ring-2 ring-white" style={{ background: x }} />)}
                  </span>
                  <span className="flex-1">{t(`th.${p}`)}</span>
                  {active && <Check className="size-4 text-plum-700" />}
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-plum-700">{t('th.custom')}</h3>
          <p className="mb-2 text-xs text-plum-600">{t('th.customHint')}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {(['sidebar', 'primary', 'accent'] as const).map((k) => (
              <label key={k} className={cx('flex items-center gap-3 rounded-xl border p-3 text-sm', draft.preset === 'custom' ? 'border-plum-300' : 'border-plum-100')}>
                <input type="color" value={colors[k]} onChange={(e) => setCustom(k, e.target.value)} className="size-9 cursor-pointer rounded-lg border border-plum-200 bg-white p-0.5" data-testid={`color-${k}`} />
                <span><span className="block font-semibold">{t(`th.${k}`)}</span><span className="text-xs uppercase text-plum-500">{colors[k]}</span></span>
              </label>
            ))}
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-plum-700">{t('th.textSize')}</h3>
          <div className="flex gap-2">
            {(['normal', 'large'] as const).map((s) => (
              <button key={s} type="button" onClick={() => preview({ ...draft, textSize: s })} aria-pressed={draft.textSize === s} data-testid={`text-${s}`}
                className={cx('rounded-lg px-4 py-2 font-semibold ring-1', s === 'large' ? 'text-base' : 'text-sm', draft.textSize === s ? 'bg-plum-800 text-white ring-plum-800' : 'bg-white text-plum-700 ring-plum-200')}>
                {t(`th.${s}`)}
              </button>
            ))}
          </div>
        </section>

        <section aria-label={t('th.preview')}>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-plum-700">{t('th.preview')}</h3>
          <div className="flex overflow-hidden rounded-xl border border-plum-100">
            <div className="sidebar-bg flex w-28 flex-col gap-1.5 p-3 text-xs text-plum-200">
              <span className="rounded-md bg-white/10 px-2 py-1 text-white">{t('nav.dashboard')}</span>
              <span className="px-2 py-1">{t('nav.pos')}</span>
              <span className="px-2 py-1">{t('nav.reports')}</span>
            </div>
            <div className="flex flex-1 flex-col gap-2 bg-ivory p-3">
              <span className="font-display text-lg font-semibold text-plum-950">{t('dash.title')}</span>
              <div className="flex flex-wrap gap-2">
                <span className="rounded-lg bg-plum-800 px-3 py-1.5 text-xs font-semibold text-white">{t('dash.newSale')}</span>
                <span className="rounded-lg bg-gold-500 px-3 py-1.5 text-xs font-semibold text-plum-950">{t('pay.cash')}</span>
                <span className="rounded-full bg-gold-100 px-2.5 py-1 text-xs font-semibold text-gold-700">{t('role.owner')}</span>
              </div>
            </div>
          </div>
        </section>
        <p className="text-xs text-plum-600">{isOwner ? t('th.noteOwner') : t('th.note')}</p>
      </div>
    </Modal>
  );
}
