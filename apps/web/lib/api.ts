import type {HealthResult} from '@bonbon/shared';
const apiBase=process.env.NEXT_PUBLIC_API_BASE_URL||'http://127.0.0.1:4100/v1';
export async function readiness():Promise<HealthResult>{
 try{
  const response=await fetch(apiBase+'/health/ready',{cache:'no-store',signal:AbortSignal.timeout(2500)});
  if(!response.ok)return {status:'unavailable',database:'down'};
  const value=await response.json() as HealthResult;
  return value.status==='ok'&&value.database==='up'?{status:'ok',database:'up'}:{status:'unavailable'};
 }catch{return {status:'unavailable'};}
}
