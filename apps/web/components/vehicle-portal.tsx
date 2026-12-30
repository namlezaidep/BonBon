'use client';

import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useEffect,useState,type FormEvent} from 'react';
import {loadSession} from '@/lib/auth-browser';

type Branch={id:string;name:string;canCreate:boolean};
type Media={id:string;kind:'PHOTO'|'DOCUMENT';label:string;isCover:boolean;position:number; evidence?:{legalOwnerName:string;relationType:string;verificationStatus:string}|null};
type Summary={id:string;branchId:string|null;details:Record<string,unknown>;reviewStatus:string;listingStatus:string;operationStatus:string;
  duplicateFlags?:string[];prices?:{id:string;dailyPrice:string;effectiveAt:string}[]};
type Vehicle=Omit<Summary,'prices'> & {providerId:string;version:number;vin:string;plate:string;engineNo?:string;media:Media[];canManage:boolean;
  canSubmit:boolean;canPrice:boolean;canPolicy:boolean;branches:Branch[];price:{dailyPrice:string}|null;
  history:{id:string;action:string;reason?:string;version:number;createdAt:string}[];
  prices:{id:string;dailyPrice:string;effectiveAt:string;changeReason?:string|null}[];
  transfers:{id:string;fromBranchId:string;toBranchId:string;reason:string;transferredAt:string}[]};
type Options={providerType:'C2C'|'B2C';canCreate:boolean;branches:Branch[]};
const labels:Record<string,string>={
 DRAFT:'Bản nháp',PENDING_REVIEW:'Chờ xét duyệt',UNDER_REVIEW:'Đang xét duyệt',NEEDS_RESUBMISSION:'Cần bổ sung',
 APPROVED:'Đã duyệt',REJECTED:'Bị từ chối',HIDDEN:'Chưa công khai',PUBLISHED:'Đang công khai',PAUSED:'Đã tạm ngừng',
 ARCHIVED:'Đã lưu trữ', READY:'Sẵn sàng', INACTIVE:'Chưa khai thác', SUSPENDED:'Đình chỉ',
 START:'Bắt đầu xét duyệt',APPROVE:'Phê duyệt',REQUEST_CHANGES:'Yêu cầu bổ sung',REJECT:'Từ chối',NOTE:'Lưu ghi chú nội bộ',
};
const fields=[
 ['brand','Hãng xe'],['model','Dòng xe'],['year','Năm sản xuất','number'],['plate','Biển số'],['color','Màu xe'],
 ['seats','Số chỗ','number'],['category','Loại xe'],['fuel','Nhiên liệu'],['transmission','Hộp số'],['pickupLocation','Điểm nhận xe'],
 ['trimName','Phiên bản','optional'],['engineNo','Số máy','optional'],['engineSpec','Thông số động cơ','optional'],
 ['fuelConsumption','Tiêu thụ nhiên liệu','optional'],['drivetrain','Dẫn động','optional'],['features','Tiện nghi (phân cách bằng dấu phẩy)','optional'],
 ['condition','Tình trạng xe','optional'],['handoverRules','Quy định giao nhận','optional'],['usageLimits','Giới hạn sử dụng','optional'],
] as const;
const ownerTypes={SOLE_OWNER:'Sở hữu riêng',CO_OWNER:'Đồng sở hữu',AUTHORIZED_OPERATOR:'Được ủy quyền',LEASED_FROM_THIRD_PARTY:'Thuê từ bên thứ ba',CONSIGNED:'Ký gửi'};
const proofTypes={REGISTRATION_CERT_REF:'Đăng ký xe',AUTHORIZATION_LETTER_REF:'Giấy ủy quyền',LEASE_AGREEMENT_REF:'Hợp đồng thuê',CO_OWNER_CONSENT_REF:'Đồng ý của đồng sở hữu',OTHER_EVIDENCE_REF:'Bằng chứng khác'};

function carName(details:Record<string,unknown>) {return [details.brand,details.model,details.year].filter(Boolean).join(' ');}
function priceLabel(value:string) {try{return BigInt(value).toLocaleString('vi-VN')+' ₫/ngày';}catch{return value;}}
const base='/api/vehicle/';
async function api<T>(path:string,method='GET',body?:FormData|object):Promise<T> {
 const multipart=body instanceof FormData;
 const headers=new Headers();
 if(body) {
  headers.set('X-BonBon-Action','1');
  if(!multipart) headers.set('Content-Type','application/json');
 }
 const init:RequestInit={method,headers,cache:'no-store',body:multipart?body:body?JSON.stringify(body):undefined};
 let response=await fetch(base+path,init);
 if(response.status===401&&(await loadSession()).ok) response=await fetch(base+path,init);
 if(!response.ok) throw new Error(String(response.status));
 return response.json() as Promise<T>;
}
function message(error:unknown) {
 const code=error instanceof Error?error.message:'';
 return code==='409'?'Chưa thể thực hiện. Hồ sơ có thể vừa được cập nhật, trùng định danh hoặc chưa đủ điều kiện.':
   code==='400'||code==='413'||code==='415'?'Kiểm tra dữ liệu, định dạng ảnh và giới hạn dung lượng.':
   code==='403'?'Bạn không có quyền thực hiện thao tác này.':'Không tải được dữ liệu. Hãy thử lại.';
}
function readVehicle(form:HTMLFormElement) {
 const data=new FormData(form);
 const values:Record<string,string|number|string[]>={};
 for(const [key,value] of data) if(typeof value==='string'&&value.trim()) {
  values[key]=key==='year'||key==='seats'?Number(value):key==='features'?value.split(',').map(x=>x.trim()).filter(Boolean):value.trim();
 }
 return values;
}
function VehicleFields({value}:{value?:Vehicle}) {
 const details:Record<string,unknown>={...value?.details,plate:value?.plate,engineNo:value?.engineNo};
 return <div className="vehicle-fields">{fields.map(([key,label,mode])=>{
  const stored=details[key];
  return <label key={key}>{label}<input name={key} type={mode==='number'?'number':'text'} required={mode!=='optional'}
   defaultValue={Array.isArray(stored)?stored.join(', '):String(stored??'')} /></label>;
 })}</div>;
}

export function ProviderVehicles({providerId}:{providerId:string}) {
 const router=useRouter();
 const [options,setOptions]=useState<Options>();
 const [rows,setRows]=useState<Summary[]>([]);
 const [branch,setBranch]=useState('');
 const [create,setCreate]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 useEffect(()=>{
  let active=true;
  Promise.all([api<Options>(`vehicles/providers/${providerId}/options`),api<Summary[]>(`vehicles/providers/${providerId}${branch?'?branchId='+branch:''}`)])
   .then(([opts,list])=>{if(active){setOptions(opts);setRows(list);setError('');}})
   .catch(err=>{if(active){if(err.message==='401'||err.message==='403')router.replace(err.message==='401'?'/dang-nhap':'/khong-co-quyen');else setError(message(err));}});
  return ()=>{active=false;};
 },[providerId,branch,router]);
 async function submit(event:FormEvent<HTMLFormElement>) {
  event.preventDefault();setBusy(true);setError('');
  try {
   const result=await api<Vehicle>('vehicles','POST',{...readVehicle(event.currentTarget),providerId});
   router.push('/xe/ho-so/'+result.id);
  } catch(err){setError(message(err));} finally {setBusy(false);}
 }
 return <main className="vehicle-shell">
  <header className="vehicle-heading"><h1>Đội xe</h1>{options?.canCreate&&<button type="button" onClick={()=>setCreate(!create)}>{create?'Về danh sách':'Đăng xe mới'}</button>}</header>
  {error&&<p role="alert">{error}</p>}
  {!options&&!error&&<p role="status">Đang tải danh sách xe…</p>}
  {options&&create&&<form className="vehicle-panel" onSubmit={submit}>
   <h2>Tạo hồ sơ xe</h2>
   <div className="vehicle-fields"><label>VIN hoặc số khung<input name="vin" required minLength={11} maxLength={24}/></label>
    <label>Giá thuê mỗi ngày (VND)<input name="dailyPrice" inputMode="numeric" pattern="[1-9][0-9]{0,19}" required/></label>
    {options.providerType==='B2C'&&<label>Chi nhánh vận hành<select name="branchId" required>
     {options.branches.filter(b=>b.canCreate).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}
    </select></label>}
   </div><VehicleFields/><button disabled={busy}>{busy?'Đang lưu…':'Tạo bản nháp'}</button>
  </form>}
  {options&&!create&&<>
   {options.branches.length>0&&<label>Chi nhánh <select value={branch} onChange={e=>setBranch(e.target.value)}>
    <option value="">Tất cả chi nhánh được cấp quyền</option>{options.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}
   </select></label>}
   {!rows.length&&<p>Chưa có xe trong danh sách.</p>}
   <ul className="vehicle-list">{rows.map(row=><li key={row.id}>
    <Link href={'/xe/ho-so/'+row.id}>{carName(row.details)}</Link>
    <span>{labels[row.reviewStatus]} · {labels[row.listingStatus]}</span>
    {row.prices?.[0]&&<span>{priceLabel(row.prices[0].dailyPrice)}</span>}
   </li>)}</ul>
  </>}
 </main>;
}

export function StaffVehicleQueue() {
 const router=useRouter();
 const [state,setState]=useState('PENDING_REVIEW');
 const [duplicates,setDuplicates]=useState(false);
 const [results,setResults]=useState<Summary[]>();
 const [error,setError]=useState('');
 useEffect(()=>{
  let active=true;const query=new URLSearchParams();
  if(state) query.set('reviewStatus',state);
  if(duplicates) query.set('duplicates','1');
  api<Summary[]>('staff/vehicles?'+query).then(data=>{if(active){setResults(data);setError('');}}).catch(err=>{
   if(!active)return;
   if(err.message==='401'||err.message==='403') router.replace(err.message==='401'?'/dang-nhap':'/khong-co-quyen');
   else setError(message(err));
  });
  return ()=>{active=false;};
 },[state,duplicates,router]);
 return <main className="vehicle-shell"><h1>Xét duyệt hồ sơ xe</h1>
  <div className="vehicle-actions"><label>Trạng thái <select value={state} onChange={e=>{setResults(undefined);setState(e.target.value);}}>
   <option value="">Tất cả</option>{['PENDING_REVIEW','UNDER_REVIEW','NEEDS_RESUBMISSION','APPROVED','REJECTED'].map(x=><option key={x} value={x}>{labels[x]}</option>)}
  </select></label><label><input type="checkbox" checked={duplicates} onChange={e=>{setResults(undefined);setDuplicates(e.target.checked);}}/> Chỉ xe cần đối chiếu trùng</label></div>
  {!results&&!error&&<p role="status">Đang tải hồ sơ…</p>}{error&&<p role="alert">{error}</p>}
  {results?.length===0&&<p>Không có hồ sơ phù hợp.</p>}
  <ul className="vehicle-list">{results?.map(row=><li key={row.id}>
   <Link href={'/staff/xe/'+row.id}>{carName(row.details)}</Link><span>{labels[row.reviewStatus]}</span>
   {!!row.duplicateFlags?.length&&<strong>Cần đối chiếu trùng</strong>}
  </li>)}</ul>
 </main>;
}

export function VehicleWorkspace({id,staff=false}:{id:string;staff?:boolean}) {
 const router=useRouter();
 const route=(staff?'staff/vehicles/':'vehicles/')+id;
 const [car,setCar]=useState<Vehicle>();
 const [busy,setBusy]=useState(false);
 const [edit,setEdit]=useState(false);
 const [kind,setKind]=useState<'PHOTO'|'DOCUMENT'>('PHOTO');
 const [preview,setPreview]=useState<File>();
 const [previewUrl,setPreviewUrl]=useState('');
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 useEffect(()=>{
  let active=true;
  api<Vehicle>(route).then(data=>{if(active)setCar(data);}).catch(err=>{
   if(!active)return;
   if(err.message==='401'||err.message==='403') router.replace(err.message==='401'?'/dang-nhap':'/khong-co-quyen');
   else setError(message(err));
  });
  return ()=>{active=false;};
 },[route,router]);
 useEffect(()=>{
  if(!preview) {setPreviewUrl('');return;}
  const url=URL.createObjectURL(preview);setPreviewUrl(url);return ()=>URL.revokeObjectURL(url);
 },[preview]);
 async function action(path:string,body:object,method='POST',success='Đã lưu thay đổi.') {
  if(!car)return;
  setBusy(true);setError('');setNotice('');
  try {
   await api(route+path,method,{...body,version:car.version});
   setCar(await api<Vehicle>(route));setNotice(success);setEdit(false);
  } catch(err){setError(message(err));}
  finally {setBusy(false);}
 }
 async function upload(event:FormEvent<HTMLFormElement>) {
  event.preventDefault();if(!car)return;
  const form=event.currentTarget;
  const fields=new FormData(form);
  const files=fields.getAll('file').filter((x):x is File=>typeof x!=='string'&&x.size>0);
  if(!files.length)return;
  fields.delete('file');
  for(const [key,value] of [...fields]) if(value==='') fields.delete(key);
  setBusy(true);setError('');setNotice('');
  let version=car.version;
  try {
   for(const file of files) {
    fields.set('file',file);fields.set('version',String(version));
    const result=await api<Vehicle>(route+'/media','POST',fields);
    version=result.version;
   }
   form.reset();setKind('PHOTO');setPreview(undefined);setNotice('Đã tải lên.');
  } catch(err){setError(message(err));}
  finally {
   try {setCar(await api<Vehicle>(route));} catch {/* Preserve upload feedback. */}
   setBusy(false);
  }
 }
 if(!car)return <main className="vehicle-shell"><h1>Hồ sơ xe</h1>{error?<p role="alert">{error}</p>:<p role="status">Đang tải hồ sơ…</p>}</main>;
 const photos=car.media.filter(item=>item.kind==='PHOTO');
 const editable=car.canManage&&['DRAFT','NEEDS_RESUBMISSION','APPROVED','REJECTED'].includes(car.reviewStatus)&&car.listingStatus!=='ARCHIVED';
 const canTransfer=editable&&car.branchId&&car.branches.some(b=>b.id===car.branchId&&b.canCreate);
 const reviewChoices=car.reviewStatus==='PENDING_REVIEW'?['START','NOTE']:car.reviewStatus==='UNDER_REVIEW'?['APPROVE','REQUEST_CHANGES','REJECT','NOTE']:['NOTE'];
 return <main className="vehicle-shell">
  <Link href={staff?'/staff/xe':'/xe/nha-cung-cap/'+car.providerId}>{staff?'Về hàng chờ xét duyệt':'Về đội xe'}</Link>
  <h1>{carName(car.details)}</h1>
  <p>{labels[car.reviewStatus]} · {labels[car.listingStatus]} · {labels[car.operationStatus]} · Bản #{car.version}</p>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  <section className="vehicle-panel">
   <h2>Thông tin xe và giá thuê</h2>
   <p>Biển số {car.plate} · VIN {car.vin}</p>
   <p>{car.price?priceLabel(car.price.dailyPrice):'Chưa có giá'} · Tiền cọc chờ chính sách BonBon</p>
   {car.canPolicy&&<Link href={'/xe/ho-so/'+id+'/chinh-sach'}>Quản lý chính sách thuê</Link>}
   {!staff&&<Link href={'/xe/ho-so/'+id+'/an-toan'}>An toàn, sự cố và bảo hiểm</Link>}
   {editable&&<div className="vehicle-actions"><button onClick={()=>setEdit(!edit)}>{edit?'Đóng biểu mẫu':'Sửa thông tin xe'}</button>
    {car.canPrice&&<form onSubmit={e=>{
     e.preventDefault();
     if(window.confirm('Áp dụng giá này cho các báo giá mới?')) void action('/pricing',readVehicle(e.currentTarget),'PUT');
    }}>
     <label>Giá mới (VND/ngày) <input name="dailyPrice" inputMode="numeric" pattern="[1-9][0-9]{0,19}" required/></label>
     <label>Lý do đổi giá <input name="reason" minLength={3} maxLength={350}/></label>
     <button disabled={busy}>Cập nhật giá</button>
    </form>}</div>}
   {edit&&editable&&<form onSubmit={e=>{e.preventDefault();void action('',readVehicle(e.currentTarget),'PATCH');}}>
    <p>Sửa thông tin sẽ đưa xe về bản nháp để xét duyệt lại.</p><VehicleFields value={car}/><button disabled={busy}>Lưu thông tin xe</button>
   </form>}
   {car.canSubmit&&editable&&car.reviewStatus!=='APPROVED'&&<button disabled={busy} onClick={()=>void action('/submit',{},'POST','Đã gửi xe chờ duyệt.')}>Gửi xe chờ duyệt</button>}
   {editable&&car.reviewStatus==='APPROVED'&&<div className="vehicle-actions">
    {car.listingStatus!=='PUBLISHED'&&<button disabled={busy} onClick={()=>void action('/listing',{action:'PUBLISH'})}>
      {car.listingStatus==='PAUSED'?'Tiếp tục công khai':'Công khai xe'}</button>}
    {car.listingStatus==='PUBLISHED'&&<><button disabled={busy} onClick={()=>void action('/listing',{action:'PAUSE'})}>Tạm ngừng công khai</button>
     <Link href={'/xe/cong-khai/'+id}>Xem trang công khai</Link></>}
   </div>}
   {editable&&<button disabled={busy} onClick={()=>{if(window.confirm('Lưu trữ hồ sơ và gỡ xe khỏi trang công khai?'))void action('/listing',{action:'ARCHIVE'});}}>Lưu trữ xe</button>}
  </section>
  <section className="vehicle-panel">
   <h2>Hình ảnh và tài liệu</h2>
   {car.media.length===0&&<p>Chưa có ảnh hoặc tài liệu.</p>}
   <ul className="vehicle-media">{car.media.map(item=><li key={item.id}>
    {item.kind==='PHOTO'&&<img alt={item.label} src={base+route+'/media/'+item.id}/>}
    <p>{item.label}{item.isCover?' · Ảnh đại diện':''}</p>
    {item.evidence&&<p>{item.evidence.legalOwnerName} · {item.evidence.relationType} · {item.evidence.verificationStatus}</p>}
    {item.kind==='DOCUMENT'&&(staff||car.canManage)&&<a href={base+route+'/media/'+item.id}>Tải bản quét riêng tư</a>}
    {editable&&<div className="vehicle-actions">
     {item.kind==='PHOTO'&&!item.isCover&&<button disabled={busy} onClick={()=>void action('/photos/order',{coverId:item.id,photoIds:photos.map(x=>x.id)})}>Chọn ảnh đại diện</button>}
     {item.kind==='PHOTO'&&photos[0]?.id!==item.id&&<button disabled={busy} onClick={()=>{
      const ids=photos.map(x=>x.id);const i=ids.indexOf(item.id);[ids[i-1],ids[i]]=[ids[i],ids[i-1]];
      void action('/photos/order',{coverId:photos.find(x=>x.isCover)?.id??ids[0],photoIds:ids});}}>Đưa lên trước</button>}
     <button disabled={busy} onClick={()=>{if(window.confirm('Gỡ mục này khỏi hồ sơ hiện tại?'))void action('/media/'+item.id,{},'DELETE');}}>Gỡ khỏi hồ sơ</button>
    </div>}
   </li>)}</ul>
   {editable&&<form onSubmit={upload}>
    <div className="vehicle-fields"><label>Loại tệp<select name="kind" value={kind} onChange={e=>setKind(e.target.value as typeof kind)}>
     <option value="PHOTO">Ảnh xe</option><option value="DOCUMENT">Tài liệu chứng minh quyền khai thác</option>
    </select></label><label>Nhãn tệp<input name="label" required minLength={2} maxLength={120}/></label>
    <label>Tệp ảnh hoặc bản quét<input name="file" type="file" required multiple={kind==='PHOTO'} accept="image/png,image/jpeg,image/webp"
      onChange={e=>setPreview(e.target.files?.[0])}/></label>
    {kind==='DOCUMENT'&&<>
     <label>Tên chủ sở hữu<input name="ownerName" required minLength={2}/></label>
     <label>Quan hệ khai thác<select name="relationType">{Object.entries(ownerTypes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
     <label>Loại bằng chứng<select name="documentKind">{Object.entries(proofTypes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
     <label>Hiệu lực từ<input name="validFrom" type="date"/></label><label>Hiệu lực đến<input name="validUntil" type="date"/></label>
    </>}</div>
    {previewUrl&&<img className="vehicle-preview" src={previewUrl} alt="Xem trước tệp sắp tải"/>}
    <button disabled={busy}>Tải tệp lên</button>
   </form>}
  </section>
  {staff&&<section className="vehicle-panel"><h2>Xét duyệt</h2>
   {!!car.duplicateFlags?.length&&<p role="status">Có nghi vấn trùng ({car.duplicateFlags.join(', ')}). Ghi rõ kết quả đối chiếu trước khi duyệt.</p>}
   <form onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget);
    if(data.get('action')==='APPROVE'&&!window.confirm('Xác nhận đã đối chiếu hồ sơ trước khi phê duyệt?'))return;
    void action('/review',{action:data.get('action'),reason:data.get('reason'),resolveDuplicates:data.has('resolveDuplicates')},'POST','Đã ghi kết quả xét duyệt.');
   }}>
    <div className="vehicle-fields"><label>Quyết định<select name="action">{reviewChoices.map(x=><option key={x} value={x}>{labels[x]}</option>)}</select></label>
     <label>Lý do hoặc ghi chú<input required name="reason" minLength={3} maxLength={500}/></label></div>
    {!!car.duplicateFlags?.length&&<label><input type="checkbox" name="resolveDuplicates"/> Đã đối chiếu nghi vấn trùng</label>}
    <button disabled={busy}>Ghi nhận xét duyệt</button>
   </form></section>}
  {canTransfer&&<section className="vehicle-panel"><h2>Chuyển chi nhánh</h2>
   <p>Yêu cầu chỉ được xử lý khi xác minh được xe không còn cam kết với khách hàng.</p>
   <form onSubmit={e=>{e.preventDefault();if(window.confirm('Xác nhận yêu cầu chuyển chi nhánh?'))void action('/transfer',readVehicle(e.currentTarget));}}>
    <div className="vehicle-fields"><label>Chi nhánh đích<select name="toBranchId" required><option value="">Chọn chi nhánh</option>
     {car.branches.filter(b=>b.canCreate&&b.id!==car.branchId).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
     <label>Lý do chuyển<input name="reason" required minLength={3} maxLength={500}/></label></div><button disabled={busy}>Yêu cầu chuyển chi nhánh</button>
   </form>
  </section>}
  <section className="vehicle-panel"><h2>Lịch sử hồ sơ</h2><ul>{car.history.map(event=><li key={event.id}>
   {labels[event.action]??event.action} · Bản #{event.version} · {new Date(event.createdAt).toLocaleString('vi-VN')}{event.reason?' · '+event.reason:''}
  </li>)}</ul>{!!car.prices.length&&<><h3>Lịch sử giá</h3><ul>{car.prices.map(price=><li key={price.id}>
   {priceLabel(price.dailyPrice)} · {new Date(price.effectiveAt).toLocaleString('vi-VN')}{price.changeReason?' · '+price.changeReason:''}
  </li>)}</ul></>}
   {car.transfers.length>0&&<><h3>Lịch sử điều chuyển</h3><ul>{car.transfers.map(t=><li key={t.id}>{t.fromBranchId} đến {t.toBranchId} · {t.reason} · {new Date(t.transferredAt).toLocaleString('vi-VN')}</li>)}</ul></>}
  </section>
 </main>;
}
