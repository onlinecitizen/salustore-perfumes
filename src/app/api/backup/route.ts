import { actorFromRequest, errorResponse } from '@/lib/api';
import { exportBackup, getStoredBackup } from '@/lib/services/backup';
import { unauthenticated } from '@/lib/errors';

export const dynamic = 'force-dynamic';

/** Download a JSON backup (current state, or a stored one with ?id=). Owner only. */
export async function GET(req: Request) {
  try {
    const actor = await actorFromRequest(req);
    if (!actor) throw unauthenticated();
    const id = new URL(req.url).searchParams.get('id');
    const b = id ? await getStoredBackup(actor, id) : await exportBackup(actor);
    const stamp = b.exportedAt.replace(/[:.]/g, '-');
    return new Response(JSON.stringify(b, null, 1), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="salustore-backup-${stamp}.json"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
