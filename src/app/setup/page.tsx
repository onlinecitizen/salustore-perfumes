import { redirect } from 'next/navigation';
import { AuthCard } from '@/components/auth/AuthCard';
import { SetupForm } from '@/components/auth/LoginForm';
import { getLang } from '@/lib/session';
import { needsSetup } from '@/lib/services/users';
import { getStore } from '@/lib/services/store';
import { translate } from '@/lib/i18n/dictionary';

export const metadata = { title: 'Setup' };

export default async function SetupPage() {
  if (!(await needsSetup())) redirect('/login');
  const lang = await getLang();
  const store = await getStore();
  return (
    <AuthCard title={translate(lang, 'auth.setupTitle')} subtitle={translate(lang, 'auth.setupText')} storeName={store.name} hasLogo={false}>
      <SetupForm needsToken={!!process.env.SETUP_TOKEN?.trim()} />
    </AuthCard>
  );
}
