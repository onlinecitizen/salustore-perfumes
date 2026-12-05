import { actorFromRequest, errorResponse } from '@/lib/api';
import { getAsset } from '@/lib/services/store';
import { notFound, unauthenticated } from '@/lib/errors';

export const dynamic = 'force-dynamic';

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    if (!(await actorFromRequest(req))) throw unauthenticated();
    const { id } = await ctx.params;
    const a = await getAsset(id);
    if (!a) throw notFound('Image');
    return new Response(Buffer.from(a.bytes), {
      headers: { 'Content-Type': a.mime, 'Cache-Control': 'private, max-age=86400', 'Content-Security-Policy': "default-src 'none'" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
