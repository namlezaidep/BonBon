'use client';

import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useCallback,useEffect,useState,type FormEvent} from 'react';
import {loadSession} from '@/lib/auth-browser';
import {policyLabels} from '@/lib/rental-policies';

type Version = {
  id:string;version:number;status:string;content:string;approvalRequirement:string|null;expiresAt:string|null;
};
type Policy = {id:string;category:string;vehicleId:string|null;versions:Version[]};
type Review = Version & {policy:Omit<Policy,'versions'>};
type Options = Record<string,string|undefined>;
type State = {policies?:Policy[];versions?:Review[];options:Options;canManagePlatform?:boolean};

const statusLabels:Record<string,string> = {
  DRAFT:'Bản nháp',PENDING_APPROVAL:'Chờ duyệt',ACTIVE:'Đã kích hoạt',INACTIVE:'Ngừng áp dụng',REJECTED:'Đã từ chối',
  OWNER_APPROVAL_REQUIRED:'Chờ chủ dự án phê duyệt',LEGAL_REVIEW_REQUIRED:'Chờ rà soát pháp lý',
};
const currentlyEffective = (item:Version) => item.status==='ACTIVE'&&(!item.expiresAt||new Date(item.expiresAt)>new Date());
const displayStatus = (item:Version) => item.status==='ACTIVE'&&!currentlyEffective(item)?'Đã hết hiệu lực':statusLabels[item.status];

async function call<T>(path:string,method='GET',body?:object):Promise<T> {
  const init:RequestInit={method,cache:'no-store',...(body?{
    headers:{'Content-Type':'application/json','X-BonBon-Action':'1'},body:JSON.stringify(body),
  }:{})};
  let response=await fetch('/api/vehicle/'+path,init);
  if(response.status===401&&(await loadSession()).ok) response=await fetch('/api/vehicle/'+path,init);
  if(!response.ok) throw new Error(String(response.status));
  return response.json() as Promise<T>;
}

function DraftEditor({options,category:fixed,initial='',busy,onSave}:{
  options:Options;category?:string;initial?:string;busy:boolean;onSave:(category:string,content:string)=>void;
}) {
  const [category,setCategory]=useState(fixed??'PICKUP');
  const [content,setContent]=useState(initial);
  const example=options[category];
  return <form onSubmit={e=>{e.preventDefault();onSave(category,content);}}>
    {!fixed&&<label>Nhóm chính sách<select value={category} onChange={e=>setCategory(e.target.value)}>
      {Object.entries(policyLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
    </select></label>}
    <label>Nội dung chính sách<textarea value={content} onChange={e=>setContent(e.target.value)} rows={3} minLength={3} maxLength={1800} required/></label>
    {example&&<button type="button" onClick={()=>setContent(example)}>Dùng hướng dẫn vận hành</button>}
    <button type="submit" disabled={busy}>Lưu bản nháp</button>
  </form>;
}

export function PolicyWorkspace({vehicleId}:{vehicleId?:string}) {
  const router=useRouter();
  const [state,setState]=useState<State>();
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [editing,setEditing]=useState<string>();
  const managed=vehicleId?'vehicles/'+vehicleId+'/policies/manage':'staff/rental-policies';

  const load=useCallback(()=>call<State>(managed).then(setState),[managed]);
  useEffect(()=>{
    void load().catch(error=>{
      if(error.message==='401'||error.message==='403') router.replace(error.message==='401'?'/dang-nhap':'/khong-co-quyen');
      else setError('Chưa tải được chính sách. Hãy thử lại.');
    });
  },[load,router]);

  async function change(path:string,method:string,body:object,success:string) {
    setBusy(true);setError('');setNotice('');
    try {
      await call(path,method,body);
      await load();
      setEditing(undefined);setNotice(success);
    } catch(error) {
      const status=(error as Error).message;
      setError(status==='403'?'Bạn không có quyền thực hiện thao tác này.':status==='409'
        ?'Chính sách vừa thay đổi hoặc chưa đủ điều kiện. Kiểm tra trạng thái và hướng dẫn trước khi thử lại.'
        :'Chưa lưu được thay đổi. Hãy kiểm tra nội dung và thử lại.');
    } finally {setBusy(false);}
  }

  function controls(id:string,version:Version,category:string,hasActive=false) {
    return <div className="policy-controls">
      {version.status==='DRAFT'&&<button disabled={busy} onClick={()=>void change('policies/'+id+'/submit','POST',
        {version:version.version},'Đã gửi chính sách chờ duyệt.')}>Gửi duyệt</button>}
      {version.status!=='PENDING_APPROVAL'&&<button onClick={()=>setEditing(editing===id?undefined:id)}>
        {version.status==='DRAFT'?'Chỉnh sửa bản nháp':'Tạo phiên bản mới'}
      </button>}
      {(hasActive||['ACTIVE','DRAFT','PENDING_APPROVAL'].includes(version.status))&&<button disabled={busy} onClick={()=>{
        if(window.confirm('Ngừng áp dụng chính sách này và rút bản đang chờ?')) {
          void change('policies/'+id,'DELETE',{version:version.version},'Đã ngừng chính sách.');
        }
      }}>Ngừng chính sách</button>}
      {editing===id&&state&&<DraftEditor options={state.options} category={category} initial={version.content} busy={busy}
        onSave={(_category,content)=>void change('policies/'+id,'PUT',{version:version.version,content},'Đã lưu bản nháp.')}/>}
    </div>;
  }

  function review(event:FormEvent<HTMLFormElement>,item:Review) {
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    const action=fields.get('action')==='APPROVE'?'APPROVE':'REJECT';
    if(action==='APPROVE'&&!window.confirm('Công khai phiên bản này sau khi kiểm tra nội dung?')) return;
    void change('staff/rental-policies/'+item.policy.id+'/review','POST',{
      version:item.version,action,reason:fields.get('reason'),
    },'Đã ghi nhận kết quả xét duyệt.');
  }

  const platformByPolicy=new Map<string,Review>();
  for (const item of state?.versions??[]) {
    if (!item.policy.vehicleId && item.version>(platformByPolicy.get(item.policy.id)?.version??0)) {
      platformByPolicy.set(item.policy.id,item);
    }
  }
  const platformLatest=[...platformByPolicy.values()];
  const queue=state?.versions?.filter(item=>item.status==='PENDING_APPROVAL')??[];

  return <main className="vehicle-shell">
    <Link href={vehicleId?'/xe/ho-so/'+vehicleId:'/staff/xet-duyet'}>{vehicleId?'Về hồ sơ xe':'Về khu vực xét duyệt'}</Link>
    <h1>{vehicleId?'Chính sách thuê xe':'Xét duyệt chính sách thuê'}</h1>
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {!state&&!error&&<p role="status">Đang tải chính sách…</p>}
    {state&&(vehicleId||state.canManagePlatform)&&<section className="vehicle-panel">
      <h2>{vehicleId?'Thêm chính sách cho xe':'Thêm chính sách BonBon'}</h2>
      <p>Nội dung phải được duyệt trước khi có thể hiện cho khách.</p>
      <DraftEditor options={state.options} busy={busy}
        onSave={(category,content)=>void change(vehicleId?'vehicles/'+vehicleId+'/policies':'staff/rental-policies/platform',
          'POST',{category,content},'Đã lưu bản nháp.')}/>
    </section>}
    {state?.policies?.length===0&&<p>Xe chưa có chính sách riêng.</p>}
    {state?.policies?.map(policy=>{
      const [latest]=policy.versions;
      if(!latest)return null;
      const active=policy.versions.find(currentlyEffective);
      return <section className="vehicle-panel policy-record" key={policy.id}>
        <h2>{policyLabels[policy.category]}</h2>
        <p>{latest.content}</p><p>{displayStatus(latest)} · Phiên bản {latest.version}</p>
        {active&&active.id!==latest.id&&<p>Bản đã kích hoạt {active.version} · {active.content}</p>}
        {latest.approvalRequirement&&<p>{statusLabels[latest.approvalRequirement]}</p>}
        {controls(policy.id,latest,policy.category,Boolean(active))}
        <details><summary>Lịch sử phiên bản</summary><ul>{policy.versions.map(item=><li key={item.id}>
          <strong>Phiên bản {item.version} · {displayStatus(item)}</strong><p>{item.content}</p>
        </li>)}</ul></details>
      </section>;
    })}
    {state?.canManagePlatform&&platformLatest.map(item=><section className="vehicle-panel policy-record" key={item.id}>
      <h2>{policyLabels[item.policy.category]} · BonBon</h2>
      <p>{item.content}</p><p>{displayStatus(item)} · Phiên bản {item.version}</p>
      {controls(item.policy.id,item,item.policy.category,state.versions?.some(other=>other.policy.id===item.policy.id&&currentlyEffective(other)))}
    </section>)}
    {!vehicleId&&state&&queue.length===0&&<p>Không có chính sách chờ duyệt.</p>}
    {queue.map(item=><section className="vehicle-panel policy-record" key={item.id}>
      <h2>{policyLabels[item.policy.category]} · {item.policy.vehicleId?'Nhà cung cấp':'BonBon'}</h2>
      {item.policy.vehicleId&&<Link href={'/staff/xe/'+item.policy.vehicleId}>Xem hồ sơ xe</Link>}
      <p>{item.content}</p>
      {item.approvalRequirement&&<p>{statusLabels[item.approvalRequirement]}</p>}
      <form onSubmit={event=>review(event,item)}>
        <label>Quyết định<select name="action">
          <option value="REJECT">Từ chối</option>
          {!item.approvalRequirement&&<option value="APPROVE">Phê duyệt</option>}
        </select></label>
        <label>Lý do<input name="reason" required minLength={3} maxLength={350}/></label>
        <button type="submit" disabled={busy}>Ghi nhận quyết định</button>
      </form>
    </section>)}
  </main>;
}
