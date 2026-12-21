export interface AccountProfile {
 id:string;
 roles:string[];
 contacts:{kind:'EMAIL'|'PHONE';masked:string;verified:boolean}[];
 createdAt:string;
}

export function sendAccountAction(action:string,body?:Record<string,string>) {
 return fetch('/api/account/'+action,{
  method:'POST',cache:'no-store',
  headers:{'X-BonBon-Action':'1',...(body===undefined?{}:{'Content-Type':'application/json'})},
  body:body===undefined?undefined:JSON.stringify(body),
 });
}

function getSession() {
 return fetch('/api/account/session',{cache:'no-store'});
}

export async function sessionLock<T>(callback:()=>Promise<T>):Promise<T> {
 if(navigator.locks) return await navigator.locks.request('bonbon-auth-session',callback);
 return callback();
}

export async function loadSession() {
 const initial=await getSession();
 if(initial.status!==401) return initial;
 return sessionLock(async()=>{
  const current=await getSession();
  if(current.status!==401) return current;
  const refreshed=await sendAccountAction('refresh');
  return refreshed.ok?getSession():refreshed;
 });
}
