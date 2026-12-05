import { redirect } from 'next/navigation';
import { AuthCard } from '@/components/auth/AuthCard';
import { LoginForm } from '@/components/auth/LoginForm';
import { getActor, getLang } from '@/lib/session';
import { homeFor } from '@/lib/rbac';
import { needsSetup } from '@/lib/services/users';
import { getStore } from '@/lib/services/store';
import { translate } from '@/lib/i18n/dictionary';

export const metadata = { title: 'Sign in' };

export default async function LoginPage() {
  if (await needsSetup()) redirect('/setup');
  const actor = await getActor();
  if (actor) redirect(homeFor(actor.role));
  const lang = await getLang();
  const store = await getStore();
  return (
    <AuthCard title={translate(lang, 'auth.title')} subtitle={translate(lang, 'auth.subtitle')} storeName={store.name} hasLogo={!!store.logo_asset_id}>
      <LoginForm />
    </AuthCard>
  );
}
