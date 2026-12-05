import { NextResponse } from 'next/server';
import { actorFromRequest, assertSameOrigin, errorResponse } from '@/lib/api';
import { setLogo } from '@/lib/services/store';
import { invalid } from '@/lib/errors';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const actor = await actorFromRequest(req);
    const form = await req.formData();
    const file = form.get('file');
    if (form.get('remove') === '1') return NextResponse.json({ ok: true, data: await setLogo(actor, null) });
    if (!(file instanceof Blob)) throw invalid('err.imageType', 'No image provided');
    if (file.size > 1024 * 1024) throw invalid('err.imageTooLarge', 'Image must be 1 MB or smaller');
    const id = await setLogo(actor, new Uint8Array(await file.arrayBuffer()));
    return NextResponse.json({ ok: true, data: id });
  } catch (e) {
    return errorResponse(e);
  }
}
