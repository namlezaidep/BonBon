import type {NextRequest} from 'next/server';

export const ACCESS_COOKIE='bonbon_access';
export const REFRESH_COOKIE='bonbon_refresh';
const loopback=new Set(['127.0.0.1','localhost','[::1]']);

export function allowedMutation(request:NextRequest) {
 const raw=request.headers.get('origin');
 if(!raw||request.headers.get('x-bonbon-action')!=='1') return false;
 let browser:URL;
 try {browser=new URL(raw);} catch {return false;}
 const {protocol,hostname,host,origin}=browser;
 const configured=process.env.BONBON_WEB_ORIGIN;
 const allowed=configured?origin===configured:loopback.has(hostname);
 // Next dev can canonicalize nextUrl.hostname to localhost even when Host is 127.0.0.1.
 return allowed&&(protocol==='https:'||(protocol==='http:'&&loopback.has(hostname)))&&
  raw===origin&&host===request.headers.get('host')&&protocol===request.nextUrl.protocol;
}

export async function identityApi(path:string,method:'GET'|'POST'|'PUT'|'PATCH'|'DELETE',payload?:string|ArrayBuffer,accessToken?:string,contentType='application/json') {
 const origin=new URL(process.env.BONBON_API_ORIGIN||'http://127.0.0.1:4100');
 if(!loopback.has(origin.hostname)||!['http:','https:'].includes(origin.protocol)||
    origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash) throw Error('Invalid local API origin');
 const headers=new Headers();
 if(payload!==undefined) headers.set('Content-Type',contentType);
 if(accessToken) headers.set('Authorization','Bearer '+accessToken);
 return fetch(new URL('/api/v1/'+path,origin),{
  method,headers,body:payload,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000),
 });
}
