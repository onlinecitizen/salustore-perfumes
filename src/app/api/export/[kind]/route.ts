import { actorFromRequest, errorResponse } from '@/lib/api';
import { exportCsv, type ExportKind } from '@/lib/services/exports';
import { unauthenticated } from '@/lib/errors';

export const dynamic = 'force-dynamic';

export async function GET(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  try {
    const actor = await actorFromRequest(req);
    if (!actor) throw unauthenticated();
    const { kind } = await ctx.params;
    const url = new URL(req.url);
    const { filename, csv } = await exportCsv(actor, kind as ExportKind, url.searchParams);
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
