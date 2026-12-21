import {NextRequest, NextResponse} from 'next/server';
import {ACCESS_COOKIE, allowedMutation, identityApi} from '@/lib/auth-server';

const noStore = {'Cache-Control': 'no-store'};
const MAX_BYTES = 16384;
const ALLOWED_PREFIXES = [
  'hosts',
  'businesses',
  'invitations',
  'providers',
  'staff/host-verifications',
  'staff/business-verifications',
];
const SAFE_SEGMENT = /^[a-zA-Z0-9_-]{1,80}$/;

type Context = {params: Promise<{path: string[]}>};

function empty(status: number) {
  return new NextResponse(null, {status, headers: noStore});
}

function buildTargetPath(segments: string[], search: string): string | null {
  if (!segments.length || segments.some((s) => !SAFE_SEGMENT.test(s))) return null;
  const joined = segments.join('/');
  const allowed = ALLOWED_PREFIXES.some((prefix) => joined === prefix || joined.startsWith(prefix + '/'));
  if (!allowed) return null;
  return search ? `${joined}${search}` : joined;
}

async function readJsonBody(req: NextRequest): Promise<string | null> {
  const len = Number(req.headers.get('content-length') || '0');
  if (len > MAX_BYTES) return null;
  if (!req.body) return undefined as unknown as string;
  const contentType = req.headers.get('content-type')?.toLowerCase() ?? '';
  if (!contentType.startsWith('application/json')) return len === 0 ? '' : null;
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let payload = '';
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) return payload + decoder.decode();
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      payload += decoder.decode(value, {stream: true});
    }
  } finally {
    reader.releaseLock();
  }
}

async function forward(req: NextRequest, {params}: Context, method: 'GET' | 'POST' | 'PATCH') {
  if (method !== 'GET' && !allowedMutation(req)) return empty(403);
  const access = req.cookies.get(ACCESS_COOKIE)?.value;
  if (!access) return empty(401);

  const {path} = await params;
  const target = buildTargetPath(path, req.nextUrl.search);
  if (!target) return empty(404);

  try {
    let payload: string | undefined;
    if (method !== 'GET') {
      const raw = await readJsonBody(req);
      if (raw === null) return empty(400);
      payload = raw && raw.length > 0 ? raw : undefined;
    }
    const response = await identityApi(target, method, payload, access);
    if (response.status === 204) return empty(204);
    const text = await response.text();
    return new NextResponse(text || null, {
      status: response.status,
      headers: {
        ...noStore,
        'Content-Type': response.headers.get('content-type') || 'application/json',
      },
    });
  } catch {
    return empty(503);
  }
}

export async function GET(req: NextRequest, ctx: Context) {
  return forward(req, ctx, 'GET');
}

export async function POST(req: NextRequest, ctx: Context) {
  return forward(req, ctx, 'POST');
}

export async function PATCH(req: NextRequest, ctx: Context) {
  return forward(req, ctx, 'PATCH');
}
