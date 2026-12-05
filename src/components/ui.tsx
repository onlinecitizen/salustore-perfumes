'use client';

import { createContext, forwardRef, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, X, CheckCircle2, AlertTriangle, Inbox } from 'lucide-react';
import { useI18n } from './i18n';
import { ClientError } from '@/lib/client';
import { formatDate, formatDateTime } from '@/lib/dates';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** Run `fn` during render when `value` changes (React's recommended alternative to setState-in-effect). */
export function useOnChange<T>(value: T, fn: (v: T) => void) {
  const [prev, setPrev] = useState(value);
  if (!Object.is(prev, value)) {
    setPrev(value);
    fn(value);
  }
}

// ------------------------------------------------------------------ formatting
export function useFormat() {
  const { lang, tz } = useI18n();
  return {
    money: (n: number | null | undefined) => {
      const v = Number(n ?? 0);
      const s = new Intl.NumberFormat(lang === 'sw' ? 'sw-TZ' : 'en-US', { maximumFractionDigits: 0 }).format(Math.abs(v));
      return `${v < 0 ? '−' : ''}TSh ${s}`;
    },
    num: (n: number) => new Intl.NumberFormat(lang === 'sw' ? 'sw-TZ' : 'en-US').format(n),
    dateTime: (iso: string | null | undefined) => (iso ? formatDateTime(iso, lang, tz) : '—'),
    date: (d: string | null | undefined) => (d ? formatDate(d, lang) : '—'),
  };
}

export function Money({ value, className }: { value: number; className?: string }) {
  const f = useFormat();
  return <span className={cx('num whitespace-nowrap', value < 0 && 'text-red-700', className)}>{f.money(value)}</span>;
}

// ------------------------------------------------------------------ buttons
type Variant = 'primary' | 'gold' | 'secondary' | 'ghost' | 'danger';
const variants: Record<Variant, string> = {
  primary: 'bg-plum-800 text-white hover:bg-plum-700 shadow-sm',
  gold: 'bg-gold-500 text-plum-950 hover:bg-gold-400 shadow-sm',
  secondary: 'bg-white text-plum-800 border border-plum-200 hover:bg-plum-50',
  ghost: 'text-plum-700 hover:bg-plum-100',
  danger: 'bg-red-700 text-white hover:bg-red-600 shadow-sm',
};

export const Button = forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean }>(
  function Button({ variant = 'primary', size = 'md', loading, className, children, disabled, type = 'button', ...rest }, ref) {
    const sizes = { sm: 'h-8 px-3 text-xs', md: 'h-10 px-4 text-sm', lg: 'h-12 px-5 text-base' };
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        className={cx(
          'inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50',
          variants[variant], sizes[size], className,
        )}
        {...rest}
      >
        {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
        {children}
      </button>
    );
  },
);

// ------------------------------------------------------------------ layout bits
export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx('rounded-2xl border border-plum-100 bg-white shadow-[0_1px_2px_rgba(44,22,48,0.04)]', className)} {...rest}>
      {children}
    </div>
  );
}

export function CardHeader({ title, action, icon }: { title: React.ReactNode; action?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-plum-100 px-4 py-3 sm:px-5">
      <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-plum-900">
        {icon}
        <span className="truncate">{title}</span>
      </h2>
      {action}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold text-plum-950 sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-plum-700/80">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Badge({ tone = 'plum', children }: { tone?: 'plum' | 'gold' | 'green' | 'red' | 'gray' | 'amber'; children: React.ReactNode }) {
  const tones = {
    plum: 'bg-plum-100 text-plum-800',
    gold: 'bg-gold-100 text-gold-700',
    green: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200',
    red: 'bg-red-50 text-red-800 ring-1 ring-red-200',
    gray: 'bg-gray-100 text-gray-700',
    amber: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200',
  };
  return <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold', tones[tone])}>{children}</span>;
}

export function EmptyState({ title, action, icon }: { title: React.ReactNode; action?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-4 py-10 text-center text-sm text-plum-700/70">
      <div className="rounded-full bg-plum-50 p-3 text-plum-400">{icon ?? <Inbox className="size-6" aria-hidden />}</div>
      <p>{title}</p>
      {action}
    </div>
  );
}

export function Stat({ label, value, sub, tone = 'default', icon }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: 'default' | 'dark'; icon?: React.ReactNode }) {
  return (
    <div className={cx('relative overflow-hidden rounded-2xl border p-4 sm:p-5', tone === 'dark' ? 'border-plum-900 bg-gradient-to-br from-plum-900 to-plum-950 text-white' : 'border-plum-100 bg-white')}>
      <div className="flex items-start justify-between gap-2">
        <p className={cx('text-xs font-medium uppercase tracking-wide', tone === 'dark' ? 'text-gold-300' : 'text-plum-600')}>{label}</p>
        {icon && <span className={cx('rounded-lg p-1.5', tone === 'dark' ? 'bg-white/10 text-gold-300' : 'bg-gold-50 text-gold-600')}>{icon}</span>}
      </div>
      <p className="num mt-2 text-xl font-semibold tracking-tight sm:text-2xl">{value}</p>
      {sub && <p className={cx('mt-1 text-xs', tone === 'dark' ? 'text-plum-200' : 'text-plum-700/70')}>{sub}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ form controls
const control = 'w-full rounded-lg border border-plum-200 bg-white px-3 text-sm text-ink placeholder:text-plum-300 focus:border-gold-500 focus:outline-none focus:ring-2 focus:ring-gold-300/50 disabled:bg-plum-50';

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cx(control, 'h-10', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return (
    <select ref={ref} className={cx(control, 'h-10 pr-8', className)} {...rest}>
      {children}
    </select>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cx(control, 'min-h-20 py-2', className)} {...rest} />;
});

export function Field({ label, hint, error, children, htmlFor, className }: { label: React.ReactNode; hint?: React.ReactNode; error?: string | null; children: React.ReactNode; htmlFor?: string; className?: string }) {
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={htmlFor} className="text-xs font-semibold text-plum-800">
        {label}
      </label>
      {children}
      {error ? <p className="text-xs text-red-700" role="alert">{error}</p> : hint ? <p className="text-xs text-plum-600/70">{hint}</p> : null}
    </div>
  );
}

export function Checkbox({ label, checked, onChange, id }: { label: React.ReactNode; checked: boolean; onChange: (v: boolean) => void; id?: string }) {
  return (
    <label htmlFor={id} className="inline-flex cursor-pointer items-center gap-2 text-sm text-plum-900">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 rounded border-plum-300 accent-plum-800" />
      {label}
    </label>
  );
}

/** Integer TZS input with thousands separators. */
export function MoneyInput({ value, onChange, id, placeholder, autoFocus, ...rest }: { value: number | null; onChange: (n: number | null) => void; id?: string; placeholder?: string; autoFocus?: boolean; 'aria-label'?: string; 'data-testid'?: string }) {
  const [text, setText] = useState(value == null ? '' : new Intl.NumberFormat('en-US').format(value));
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setText(value == null ? '' : new Intl.NumberFormat('en-US').format(value));
    }
  }, [value]);
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-xs font-semibold text-plum-400">TSh</span>
      <input
        id={id}
        inputMode="numeric"
        autoComplete="off"
        autoFocus={autoFocus}
        placeholder={placeholder ?? '0'}
        className={cx(control, 'num h-10 pl-11')}
        value={text}
        onChange={(e) => {
          const raw = e.target.value.replace(/[^\d]/g, '').slice(0, 12);
          const n = raw === '' ? null : Number(raw);
          setText(raw === '' ? '' : new Intl.NumberFormat('en-US').format(Number(raw)));
          last.current = n;
          onChange(n);
        }}
        {...rest}
      />
    </div>
  );
}

// ------------------------------------------------------------------ dialog
export function Modal({ open, onClose, title, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode; size?: 'sm' | 'md' | 'lg' }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useI18n();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  const widths = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-3xl' };
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={cx('m-0 mt-auto max-h-[92dvh] w-full max-w-none rounded-t-2xl bg-white p-0 text-ink shadow-2xl sm:m-auto sm:rounded-2xl', widths[size])}
    >
      {open && (
        <div className="flex max-h-[92dvh] flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-plum-100 px-5 py-4">
            <h2 className="font-display text-lg font-semibold text-plum-950">{title}</h2>
            <button type="button" onClick={onClose} aria-label={t('c.close')} className="rounded-lg p-1.5 text-plum-500 hover:bg-plum-50">
              <X className="size-5" />
            </button>
          </div>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-plum-100 bg-plum-50/50 px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

/** Confirmation with optional required reason or required typed word. */
export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel, danger, reasonLabel, typeWord, pending }: {
  open: boolean; onClose: () => void; onConfirm: (reason: string) => void; title: React.ReactNode; message: React.ReactNode;
  confirmLabel?: string; danger?: boolean; reasonLabel?: string; typeWord?: string; pending?: boolean;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  const [word, setWord] = useState('');
  useOnChange(open, (o) => { if (o) { setReason(''); setWord(''); } });
  const ok = (!reasonLabel || reason.trim().length >= 3) && (!typeWord || word === typeWord);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('c.cancel')}</Button>
          <Button variant={danger ? 'danger' : 'primary'} disabled={!ok} loading={pending} onClick={() => onConfirm(reason.trim())} data-testid="confirm-btn">
            {confirmLabel ?? t('c.confirm')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex gap-3 text-sm text-plum-900">
          {danger && <AlertTriangle className="mt-0.5 size-5 shrink-0 text-red-600" aria-hidden />}
          <div>{message}</div>
        </div>
        {reasonLabel && (
          <Field label={reasonLabel} htmlFor="confirm-reason">
            <Textarea id="confirm-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          </Field>
        )}
        {typeWord && (
          <Field label={t('set.typeToConfirm', { word: typeWord })} htmlFor="confirm-word">
            <Input id="confirm-word" value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" data-testid="confirm-word" />
          </Field>
        )}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ toasts
type Toast = { id: number; kind: 'success' | 'error'; text: string };
const ToastCtx = createContext<(kind: Toast['kind'], text: string) => void>(() => undefined);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random();
    setToasts((ts) => [...ts.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="no-print pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4">
        {toasts.map((x) => (
          <div
            key={x.id}
            role={x.kind === 'error' ? 'alert' : 'status'}
            className={cx('animate-in pointer-events-auto flex max-w-md items-start gap-2 rounded-xl px-4 py-3 text-sm shadow-lg', x.kind === 'error' ? 'bg-red-700 text-white' : 'bg-plum-900 text-white')}
          >
            {x.kind === 'error' ? <AlertTriangle className="mt-0.5 size-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-gold-300" />}
            <span>{x.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

/** Run a mutation with pending state, error toast, success toast and data refresh. */
export function useAction() {
  const [pending, setPending] = useState(false);
  const toast = useToast();
  const router = useRouter();
  const { t } = useI18n();
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, opts: { success?: string | false; refresh?: boolean } = {}): Promise<T | undefined> => {
      setPending(true);
      try {
        const r = await fn();
        if (opts.success !== false) toast('success', opts.success ?? t('c.saved'));
        if (opts.refresh !== false) router.refresh();
        return r;
      } catch (e) {
        toast('error', e instanceof ClientError ? e.message : t('err.internal'));
        return undefined;
      } finally {
        setPending(false);
      }
    },
    [router, t, toast],
  );
  return { run, pending };
}
