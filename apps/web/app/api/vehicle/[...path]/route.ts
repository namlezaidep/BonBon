import {NextRequest,NextResponse} from 'next/server';
import {ACCESS_COOKIE,allowedMutation,identityApi} from '@/lib/auth-server';

type Context={params:Promise<{path:string[]}>};
type Method='GET'|'POST'|'PUT'|'PATCH'|'DELETE';
const id='[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const allowed:Record<Method,RegExp>={
 GET:new RegExp(`^(?:vehicles/(?:search|availability|providers/${id}(?:/options)?|public/${id}(?:/cover|/catalog|/photos/${id})?|${id}(?:/media/${id}|/pricing(?:/history)?|/policies(?:/manage)?)?)|staff/(?:vehicles(?:/${id}(?:/media/${id})?)?|rental-policies))$`,'i'),
 POST:new RegExp(`^(?:vehicles(?:/${id}/(?:price|submit|listing|transfer|media|photos/order|policies))?|policies/${id}/submit|staff/(?:vehicles/${id}/review|rental-policies/(?:platform|${id}/review)))$`,'i'),
 PUT:new RegExp(`^(?:vehicles/${id}/pricing|policies/${id})$`,'i'),
 PATCH:new RegExp(`^vehicles/${id}$`,'i'),
 DELETE:new RegExp(`^(?:vehicles/${id}/media/${id}|policies/${id})$`,'i'),
};
const bookingsGet=new RegExp(`^(?:bookings/(?:my|eligibility|${id})|(?:provider|staff)/bookings(?:/${id})?)$`,'i');
const bookingsPost=new RegExp(`^(?:bookings(?:/${id}/cancel)?|provider/bookings/${id}/(?:approve|reject))$`,'i');
const responseHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};

async function boundedBody(req:NextRequest,limit:number) {
 if (!req.body||Number(req.headers.get('content-length')||0)>limit) return null;
 const reader=req.body.getReader();
 const chunks:Uint8Array[]=[];
 let total=0;
 try {
  for(;;) {
   const chunk=await reader.read();
   if(chunk.done) break;
   total+=chunk.value.byteLength;
   if(total>limit) {await reader.cancel();return null;}
   chunks.push(chunk.value);
  }
 } finally {reader.releaseLock();}
 const body=new Uint8Array(total);
 let offset=0;
 for(const chunk of chunks) {body.set(chunk,offset);offset+=chunk.byteLength;}
 return body.buffer;
}

async function forward(req:NextRequest,ctx:Context,method:Method) {
 const route=(await ctx.params).path.join('/');
 const bookingRoute=(method==='GET'&&bookingsGet.test(route))||(method==='POST'&&bookingsPost.test(route));
 if (!bookingRoute&&!allowed[method].test(route)) return new NextResponse(null,{status:404});
 if (method!=='GET'&&!allowedMutation(req)) return new NextResponse(null,{status:403});
 const access=req.cookies.get(ACCESS_COOKIE)?.value;
 const publicRead=method==='GET'&&(route.startsWith('vehicles/public/')||route==='vehicles/search'||route==='vehicles/availability'||
   new RegExp(`^vehicles/${id}/(?:pricing|policies)$`,'i').test(route));
 if (!access&&!publicRead) return new NextResponse(null,{status:401});
 let payload:ArrayBuffer|undefined;
 const mediaUpload=method==='POST'&&route.endsWith('/media');
 const contentType=req.headers.get('content-type')??'';
 try {
  if(method!=='GET') {
   if(mediaUpload?!contentType.startsWith('multipart/form-data;'):!contentType.startsWith('application/json')) {
    return new NextResponse(null,{status:415});
   }
   const body=await boundedBody(req,mediaUpload?4*1024*1024+16*1024:16*1024);
   if(!body) return new NextResponse(null,{status:413});
   payload=body;
  }
  const upstream=await identityApi(route+req.nextUrl.search,method,payload,access,contentType);
  const headers=new Headers(responseHeaders);
  for(const name of ['content-type','content-disposition','x-correlation-id']) {
   const value=upstream.headers.get(name);
   if (value) headers.set(name,value);
  }
  return new NextResponse(upstream.body,{status:upstream.status,headers});
 } catch {return new NextResponse(null,{status:503,headers:responseHeaders});}
}

export function GET(req:NextRequest,ctx:Context){return forward(req,ctx,'GET');}
export function POST(req:NextRequest,ctx:Context){return forward(req,ctx,'POST');}
export function PUT(req:NextRequest,ctx:Context){return forward(req,ctx,'PUT');}
export function PATCH(req:NextRequest,ctx:Context){return forward(req,ctx,'PATCH');}
export function DELETE(req:NextRequest,ctx:Context){return forward(req,ctx,'DELETE');}
