import {NextRequest, NextResponse} from 'next/server';
import {ACCESS_COOKIE, allowedMutation, identityApi} from '@/lib/auth-server';

type Context = {params: Promise<{path: string[]}>};
type Method = 'GET' | 'POST' | 'PUT';
const id = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';

const allowedGet = new RegExp(
  `^(?:bookings/${id}/(?:lifecycle|completion-check)|(?:provider|staff)/operations)$`,
  'i',
);
const allowedPost = new RegExp(
  `^(?:contracts(?:/${id}/(?:revise|accept))?|handovers/${id}/(?:evidence|provider-confirm|customer-confirm)|returns/${id}/(?:evidence|provider-confirm|customer-confirm)|bookings/${id}/(?:complete|completion-sync))$`,
  'i',
);
const allowedPut = new RegExp(`^bookings/${id}/(?:handover|return)$`, 'i');
const uploads = /^(?:handovers|returns)\/[^/]+\/evidence$/i;
const responseHeaders = {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'};

async function boundedBody(req: NextRequest, limit: number) {
  if (!req.body || Number(req.headers.get('content-length') || 0) > limit) return null;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      total += chunk.value.byteLength;
      if (total > limit) {
        await reader.cancel();
        return null;
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body.buffer;
}

async function forward(req: NextRequest, ctx: Context, method: Method) {
  const route = (await ctx.params).path.join('/');
  const ok =
    (method === 'GET' && allowedGet.test(route)) ||
    (method === 'POST' && allowedPost.test(route)) ||
    (method === 'PUT' && allowedPut.test(route));
  if (!ok) return new NextResponse(null, {status: 404, headers: responseHeaders});
  if (method !== 'GET' && !allowedMutation(req)) {
    return new NextResponse(null, {status: 403, headers: responseHeaders});
  }
  const access = req.cookies.get(ACCESS_COOKIE)?.value;
  if (!access) return new NextResponse(null, {status: 401, headers: responseHeaders});

  let payload: ArrayBuffer | undefined;
  const contentType = req.headers.get('content-type') ?? '';
  try {
    if (method !== 'GET') {
      const upload = method === 'POST' && uploads.test(route);
      if (!contentType.startsWith(upload ? 'multipart/form-data;' : 'application/json')) {
        return new NextResponse(null, {status: 415, headers: responseHeaders});
      }
      const body = await boundedBody(req, upload ? 4 * 1024 * 1024 + 16 * 1024 : 100 * 1024);
      if (!body) return new NextResponse(null, {status: 413, headers: responseHeaders});
      payload = body;
    }
    const upstream = await identityApi(route + req.nextUrl.search, method, payload, access, contentType);
    const headers = new Headers(responseHeaders);
    for (const name of ['content-type', 'x-correlation-id']) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new NextResponse(upstream.body, {status: upstream.status, headers});
  } catch {
    return new NextResponse(null, {status: 503, headers: responseHeaders});
  }
}

export function GET(req: NextRequest, ctx: Context) { return forward(req, ctx, 'GET'); }
export function POST(req: NextRequest, ctx: Context) { return forward(req, ctx, 'POST'); }
export function PUT(req: NextRequest, ctx: Context) { return forward(req, ctx, 'PUT'); }
