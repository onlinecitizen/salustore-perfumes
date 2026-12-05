import type { Metadata, Viewport } from 'next';
import { Inter, Playfair_Display } from 'next/font/google';
import './globals.css';
import { I18nProvider } from '@/components/i18n';
import { ToastProvider } from '@/components/ui';
import { getLang } from '@/lib/session';
import { getStore } from '@/lib/services/store';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const playfair = Playfair_Display({ subsets: ['latin'], variable: '--font-playfair', display: 'swap', weight: ['500', '600', '700'] });

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { default: 'SALUSTORE PERFUMES', template: '%s · SALUSTORE PERFUMES' },
  description: 'Perfume shop POS, inventory and reports',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#2c1630' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  const tz = await getStore().then((s) => s.timezone).catch(() => 'Africa/Dar_es_Salaam');
  return (
    <html lang={lang} className={`${inter.variable} ${playfair.variable}`}>
      <body className="min-h-dvh font-sans antialiased">
        <I18nProvider initialLang={lang} tz={tz}>
          <ToastProvider>{children}</ToastProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
