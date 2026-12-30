import {NextRequest, NextResponse} from 'next/server';
import {ACCESS_COOKIE, allowedMutation, identityApi} from '@/lib/auth-server';

type Context = {params: Promise<{path: string[]}>};
type Method = 'GET' | 'POST' | 'PATCH';
const id = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';

const allowed: Record<Method, RegExp> = {
  GET: new RegExp(
    `^(?:incidents/(?:my|${id}(?:/(?:financials|assignable))?)|(?:provider|staff|finance)/incidents|case-evidence/${id}/content|vehicles/${id}/(?:incidents|insurance-policies)|insurance-policies|insurance-claims(?:/${id})?)$`,
    'i',
  ),
  POST: new RegExp(
    `^(?:incidents(?:/${id}/(?:status|triage|severity|assignments|evidence-requests|resolutions|evidence|costs|deduction-proposals|safety-flags|claims))?|safety-flags/${id}/(?:state|release)|vehicles/${id}/insurance-policies|insurance-policies/${id}/(?:documents|review)|insurance-claims/${id}/status)$`,
    'i',
  ),
  PATCH: new RegExp(`^(?:incidents|insurance-policies|insurance-claims)/${id}$`, 'i'),
};
const uploads = /^(?:incidents\/[^/]+\/evidence|insurance-policies\/[^/]+\/documents)$/i;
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
  if (!allowed[method].test(route)) return new NextResponse(null, {status: 404, headers: responseHeaders});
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
      const body = await boundedBody(req, upload ? 4 * 1024 * 1024 + 16 * 1024 : 16 * 1024);
      if (!body) return new NextResponse(null, {status: 413, headers: responseHeaders});
      payload = body;
    }
    const upstream = await identityApi(route + req.nextUrl.search, method, payload, access, contentType);
    const headers = new Headers(responseHeaders);
    for (const name of ['content-type', 'content-disposition', 'x-correlation-id']) {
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
export function PATCH(req: NextRequest, ctx: Context) { return forward(req, ctx, 'PATCH'); }
