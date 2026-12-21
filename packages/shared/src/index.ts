export const ROLES = ['CUSTOMER','INDIVIDUAL_HOST','BUSINESS_OWNER','BUSINESS_STAFF','STAFF','ADMIN','FINANCE'] as const;
export type Role = typeof ROLES[number];
export interface HealthResult { status: 'ok' | 'unavailable'; database?: 'up' | 'down' }
export type Contact = {kind:'EMAIL'|'PHONE'; normalized:string};
export function normalizeContact(raw: string): Contact {
  const value = raw.trim();
  if (value.length > 254) throw new Error('INVALID_CONTACT');
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return {kind:'EMAIL',normalized:value.toLowerCase()};
  // VN mobile and international E.164; no inferred invalid numbers
  const compact=value.replace(/[ .()-]/g,'');
  const e164=/^0[1-9]\d{8}$/.test(compact)?'+84'+compact.slice(1):compact;
  if (/^\+[1-9]\d{7,14}$/.test(e164)) return {kind:'PHONE',normalized:e164};
  throw new Error('INVALID_CONTACT');
}
export function allowScopedRead(actor: {accountId:string;active:boolean;memberships:readonly {providerId:string;branchId:string;active:boolean}[]}, resource:{ownerAccountId:string;providerId?:string;branchId?:string}):boolean {
  if (!actor.active) return false;
  if(actor.accountId===resource.ownerAccountId) return true;
  return Boolean(resource.providerId && resource.branchId && actor.memberships.some(m => m.active && m.providerId===resource.providerId && m.branchId===resource.branchId));
}
// Pure policy helper, not live notifications. Caller must lock delivery row and use server UTC.
export type CallAttempt = {at:number;actorId:string;outcome:'REACHED'|'NO_ANSWER'|'FAILED'};
export function phoneCallGate(attempts:readonly CallAttempt[], now:number): 'ALLOW'|'REACHED'|'TOO_SOON'|'UNREACHABLE' {
  if (!Number.isFinite(now) || attempts.some((a,i)=>!Number.isFinite(a.at)||a.at>now||(i>0&&a.at<attempts[i-1].at))) throw new Error('INVALID_ATTEMPTS');
  if(attempts.some(a=>a.outcome==='REACHED')) return 'REACHED';
  if(attempts.length>=3) return 'UNREACHABLE';
  if(attempts.length && now-attempts[0].at>24*3600000) return 'UNREACHABLE';
  if(attempts.length && now-attempts[attempts.length-1].at<2*3600000) return 'TOO_SOON';
  return 'ALLOW';
}
export function assertBonbonDevDatabase(raw:string): URL {
  const url=new URL(raw);
  if (!['postgresql:','postgres:'].includes(url.protocol) || !['localhost','127.0.0.1','[::1]'].includes(url.hostname) || url.port!=='55432' || !['/bonbon_dev','/bonbon_test'].includes(url.pathname) || [...url.searchParams.keys()].some(k=>k!=='schema') || url.searchParams.getAll('schema').some(s=>s!=='public')) throw new Error('BONBON_LOCAL_DB_ONLY');
  if (url.username!=='bonbon_dev') throw new Error('BONBON_DEV_USER_ONLY');
  return url;
}
export function isStrongLocalSecret(secret:string|undefined):boolean {
  return Boolean(secret && secret.length>=32 && !secret.startsWith('REPLACE_'));
}
