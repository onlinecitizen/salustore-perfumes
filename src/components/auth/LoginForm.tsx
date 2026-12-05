'use client';

import { useState } from 'react';
import { useI18n } from '../i18n';
import { Button, Field, Input } from '../ui';
import { handle, ClientError } from '@/lib/client';

export function LoginForm() {
  const { t, lang } = useI18n();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
      const data = await handle<{ home: string }>(res, lang);
      window.location.href = data.home;
    } catch (err) {
      setError(err instanceof ClientError ? err.message : t('err.network'));
      setPending(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Field label={t('auth.username')} htmlFor="username">
        <Input id="username" name="username" autoComplete="username" autoCapitalize="none" required value={username} onChange={(e) => setUsername(e.target.value)} />
      </Field>
      <Field label={t('auth.password')} htmlFor="password">
        <Input id="password" name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      <Button type="submit" size="lg" loading={pending} disabled={!username || !password} className="mt-1 w-full">
        {pending ? t('auth.signingIn') : t('auth.signIn')}
      </Button>
    </form>
  );
}

export function SetupForm({ needsToken }: { needsToken: boolean }) {
  const { t, lang } = useI18n();
  const [f, setF] = useState({ full_name: '', username: '', password: '', confirm: '', setupToken: '' });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const mismatch = f.confirm.length > 0 && f.confirm !== f.password;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mismatch) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/setup', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ full_name: f.full_name, username: f.username, password: f.password, setupToken: f.setupToken || undefined }),
      });
      const data = await handle<{ home: string }>(res, lang);
      window.location.href = data.home;
    } catch (err) {
      setError(err instanceof ClientError ? err.message : t('err.network'));
      setPending(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label={t('auth.fullName')} htmlFor="full_name"><Input id="full_name" required value={f.full_name} onChange={set('full_name')} /></Field>
      <Field label={t('auth.username')} hint="a-z, 0-9, . _ -" htmlFor="su-username">
        <Input id="su-username" autoCapitalize="none" autoComplete="username" required value={f.username} onChange={set('username')} />
      </Field>
      <Field label={t('auth.password')} hint={t('auth.passwordHint')} htmlFor="su-password">
        <Input id="su-password" type="password" autoComplete="new-password" required minLength={8} value={f.password} onChange={set('password')} />
      </Field>
      <Field label={t('auth.confirmPassword')} error={mismatch ? t('auth.passwordMismatch') : null} htmlFor="su-confirm">
        <Input id="su-confirm" type="password" autoComplete="new-password" required value={f.confirm} onChange={set('confirm')} />
      </Field>
      {needsToken && (
        <Field label={t('auth.setupToken')} htmlFor="su-token"><Input id="su-token" required value={f.setupToken} onChange={set('setupToken')} /></Field>
      )}
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      <Button type="submit" size="lg" loading={pending} disabled={!f.full_name || !f.username || f.password.length < 8 || mismatch} className="w-full">
        {t('auth.createOwner')}
      </Button>
    </form>
  );
}
