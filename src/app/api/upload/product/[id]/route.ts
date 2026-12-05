import { NextResponse } from 'next/server';
import { actorFromRequest, assertSameOrigin, errorResponse } from '@/lib/api';
import { setProductImage } from '@/lib/services/products';
import { invalid } from '@/lib/errors';

export const dynamic = 'force-dynamic';

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const actor = await actorFromRequest(req);
    const { id } = await ctx.params;
    const form = await req.formData();
    if (form.get('remove') === '1') return NextResponse.json({ ok: true, data: await setProductImage(actor, id, null) });
    const file = form.get('file');
    if (!(file instanceof Blob)) throw invalid('err.imageType', 'No image provided');
    if (file.size > 1024 * 1024) throw invalid('err.imageTooLarge', 'Image must be 1 MB or smaller');
    return NextResponse.json({ ok: true, data: await setProductImage(actor, id, new Uint8Array(await file.arrayBuffer())) });
  } catch (e) {
    return errorResponse(e);
  }
}
