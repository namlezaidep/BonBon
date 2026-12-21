import {NextRequest,NextResponse} from 'next/server';
import {ACCESS_COOKIE,REFRESH_COOKIE,allowedMutation,identityApi} from '@/lib/auth-server';

const writeRoutes=new Map([
 ['register','auth/register'],
 ['verify','auth/verify'],
 ['verification-request','auth/verification/request'],
 ['reset-request','auth/password-reset'],
 ['reset-confirm','auth/password-reset/confirm'],
 ['change-password','auth/password/change'],
 ['add-contact','me/contacts'],
]);
const readRoutes=new Map([['session','me'],['admin-access','admin/identity-access']]);
const noStore={'Cache-Control':'no-store'};
type Context={params:Promise<{action:string}>};
type Tokens={accessToken:string;refreshToken:string;expiresIn:number;refreshExpiresIn:number};

function empty(status:number) {
 return new NextResponse(null,{status,headers:noStore});
}

function cookiesFor(result:NextResponse,req:NextRequest,tokens?:Tokens) {
 const opts={httpOnly:true,secure:req.nextUrl.protocol==='https:',sameSite:'strict' as const,path:'/'};
 result.cookies.set(ACCESS_COOKIE,tokens?.accessToken??'',{...opts,maxAge:tokens?.expiresIn??0});
 result.cookies.set(REFRESH_COOKIE,tokens?.refreshToken??'',{...opts,maxAge:tokens?.refreshExpiresIn??0});
 return result;
}

async function receiveTokens(response:Response):Promise<Tokens> {
 const tokens=await response.json() as Tokens;
 if(typeof tokens.accessToken!=='string'||!tokens.accessToken||
    typeof tokens.refreshToken!=='string'||!tokens.refreshToken||
    !Number.isInteger(tokens.expiresIn)||tokens.expiresIn<1||tokens.expiresIn>900||
    !Number.isInteger(tokens.refreshExpiresIn)||tokens.refreshExpiresIn<1||tokens.refreshExpiresIn>604800) {
  throw Error('Invalid local token response');
 }
 return tokens;
}

async function readBody(req:NextRequest) {
 if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return null;
 if(Number(req.headers.get('content-length'))>4096||!req.body) return null;
 const reader=req.body.getReader();
 const decoder=new TextDecoder();
 let bytes=0;
 let payload='';
 try {
  for(;;) {
   const {done,value}=await reader.read();
   if(done) return payload+decoder.decode();
   bytes+=value.byteLength;
   if(bytes>4096) {
    await reader.cancel();
    return null;
   }
   payload+=decoder.decode(value,{stream:true});
  }
 } finally {reader.releaseLock();}
}

async function rotate(req:NextRequest) {
 const refreshToken=req.cookies.get(REFRESH_COOKIE)?.value;
 return refreshToken?identityApi('auth/refresh','POST',JSON.stringify({refreshToken})):null;
}

async function logout(req:NextRequest,all:boolean) {
 const endpoint=all?'auth/logout-all':'auth/logout';
 const access=req.cookies.get(ACCESS_COOKIE)?.value;
 let response=access?await identityApi(endpoint,'POST',undefined,access):null;
 if(!response||response.status===401) {
  const rotation=await rotate(req);
  if(rotation?.ok) {
   const tokens=await receiveTokens(rotation);
   response=await identityApi(endpoint,'POST',undefined,tokens.accessToken);
  } else if(rotation&&rotation.status!==401) {
   return empty(rotation.status);
  }
 }
 if(response&&!response.ok&&response.status!==401) return empty(response.status);
 return cookiesFor(empty(204),req);
}

export async function GET(req:NextRequest,{params}:Context) {
 const route=readRoutes.get((await params).action);
 if(!route) return empty(404);
 const access=req.cookies.get(ACCESS_COOKIE)?.value;
 if(!access) return empty(401);
 try {
  const response=await identityApi(route,'GET',undefined,access);
  return response.ok?NextResponse.json(await response.json(),{headers:noStore}):empty(response.status);
 } catch {return empty(503);}
}

export async function POST(req:NextRequest,{params}:Context) {
 if(!allowedMutation(req)) return empty(403);
 const {action}=await params;
 try {
  if(action==='logout'||action==='logout-all') return await logout(req,action==='logout-all');
  if(action==='refresh') {
   const result=await rotate(req);
   if(!result||result.status===401) return cookiesFor(empty(401),req);
   return result.ok?cookiesFor(empty(204),req,await receiveTokens(result)):empty(result.status);
  }
  const route=action==='login'?'auth/login':writeRoutes.get(action);
  if(!route) return empty(404);
  const payload=await readBody(req);
  if(payload===null) return empty(400);
  const access=req.cookies.get(ACCESS_COOKIE)?.value;
  const protectedAction=action==='change-password'||action==='add-contact';
  if(protectedAction&&!access) return empty(401);
  const result=await identityApi(route,'POST',payload,protectedAction?access:undefined);
  if(action==='login'&&result.ok) return cookiesFor(empty(204),req,await receiveTokens(result));
  if(action==='change-password'&&result.ok) return cookiesFor(empty(204),req);
  return empty(result.status);
 } catch {return empty(503);}
}
