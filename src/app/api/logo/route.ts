import { getAsset, getStore } from '@/lib/services/store';

export const dynamic = 'force-dynamic';

/** The store logo is public branding (shown on the sign-in page and receipts). */
export async function GET() {
  const s = await getStore();
  const a = s.logo_asset_id ? await getAsset(s.logo_asset_id) : null;
  if (!a) return new Response('Not found', { status: 404 });
  return new Response(Buffer.from(a.bytes), { headers: { 'Content-Type': a.mime, 'Cache-Control': 'no-cache', 'Content-Security-Policy': "default-src 'none'" } });
}
