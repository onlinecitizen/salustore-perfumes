import { NextResponse } from 'next/server';
import { actions } from '@/lib/rpc';
import { actorFromRequest, assertSameOrigin, errorResponse } from '@/lib/api';
import { AppError, unauthenticated } from '@/lib/errors';

export const dynamic = 'force-dynamic';

export async function POST(req: Request, ctx: { params: Promise<{ action: string }> }) {
  try {
    assertSameOrigin(req);
    const { action } = await ctx.params;
    const handler = Object.prototype.hasOwnProperty.call(actions, action) ? actions[action] : undefined;
    if (!handler) throw new AppError('NOT_FOUND', 'err.notFound', 'Unknown action');
    const actor = await actorFromRequest(req);
    if (!actor) throw unauthenticated();
    let input: unknown = undefined;
    const text = await req.text();
    if (text) {
      try {
        input = JSON.parse(text);
      } catch {
        throw new AppError('VALIDATION', 'err.invalidJson', 'Invalid JSON');
      }
    }
    const result = await handler(actor, input);
    return NextResponse.json({ ok: true, data: result ?? null });
  } catch (e) {
    return errorResponse(e);
  }
}
