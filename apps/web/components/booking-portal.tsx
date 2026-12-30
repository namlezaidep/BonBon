'use client';

import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {loadSession} from '@/lib/auth-browser';
import {policyLabels} from '@/lib/rental-policies';

type View='customer'|'provider'|'staff';
const screens={
  customer:{list:'bookings/my',read:'bookings',url:'/yeu-cau-thue',title:'Yêu cầu thuê của tôi'},
  provider:{list:'provider/bookings',read:'provider/bookings',url:'/nha-cung-cap/yeu-cau-thue',title:'Yêu cầu thuê xe'},
  staff:{list:'staff/bookings',read:'staff/bookings',url:'/staff/yeu-cau-thue',title:'Giám sát yêu cầu thuê'},
};

const labels:Record<string,string>={
  REQUESTED:'Chờ nhà cung cấp duyệt',APPROVED_AWAITING_PAYMENT:'Chờ thanh toán',
  REJECTED:'Bị từ chối',CANCELLED:'Đã hủy',EXPIRED:'Đã hết hạn thanh toán',
  CONFIRMED:'Đã xác nhận',IN_PROGRESS:'Đang thuê',RETURN_PENDING_INSPECTION:'Đã trả xe, chờ kiểm tra',COMPLETED:'Đã hoàn tất',
};
const events:Record<string,string>={
  REQUESTED:'Đã gửi yêu cầu thuê',APPROVE:'Nhà cung cấp đã duyệt',REJECT:'Nhà cung cấp từ chối',
  CANCEL:'Khách đã hủy yêu cầu',PAYMENT_WINDOW_READY:'Đã mở thời hạn thanh toán',
  EXPIRED:'Đã hết hạn và giải phóng lịch xe',CLOCK_EXCEPTION:'Chưa xác minh được thời điểm duyệt',
  SCHEDULE_CONFLICT:'Duyệt không thành công do lịch xe bị trùng',
  CONFIRMED:'Đã xác nhận thanh toán đủ tiền thuê và tiền đặt cọc',
  PAYMENT_FAILED:'Thanh toán không thành công',
  PAYMENT_PARTIAL:'Thanh toán một phần — cần đối soát',
};
const day=(value:string)=>new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'medium'}).format(new Date(value));
const dateTime=(value:string)=>new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
const money=(value:string)=>BigInt(value).toLocaleString('vi-VN')+' ₫';

type Item={
  id:string;code:string;vehicleLabel:string;vehicleId:string;status:string;startAt:string;endAt:string;pickupLocation:string;
  price:{rentAmount:string;depositAmount?:string|null;dailyPrice?:string;rentalDays?:number;priceVersion?:number}|null;
  notice?:{action:string;createdAt:string}|null;
};
type Detail=Item&{
  clockStatus:string;approvedAt:string|null;paymentExpiresAt:string|null;serverNow:string;
  policies:{policyVersionId:string;category:string;source:string;version:number;content:string}[];
  history:{id:string;action:string;reason?:string;createdAt:string;actorId?:string;correlationId?:string}[];
  reservation:{createdAt:string;releasedAt:string|null}|null;
};

async function bookingApi<T>(path:string,body?:object) {
  const init:RequestInit={cache:'no-store',...(body?{method:'POST',headers:{
    'Content-Type':'application/json','X-BonBon-Action':'1',
  },body:JSON.stringify(body)}:{})};
  let response=await fetch('/api/vehicle/'+path,init);
  if (response.status===401&&(await loadSession()).ok) response=await fetch('/api/vehicle/'+path,init);
  if (!response.ok) throw new Error(String(response.status));
  return response.json() as Promise<T>;
}

function friendly(error:unknown) {
  switch(error instanceof Error?error.message:'') {
    case '403': return 'Tài khoản không có quyền hoặc chưa đủ điều kiện thực hiện.';
    case '404': return 'Không tìm thấy yêu cầu trong phạm vi của bạn.';
    case '409': return 'Lịch xe, báo giá hoặc trạng thái yêu cầu đã thay đổi. Hãy kiểm tra lại.';
    case '400': return 'Kiểm tra dữ liệu và ngày thuê.';
    default: return 'Chưa xử lý được yêu cầu. Hãy thử lại.';
  }
}

export function BookingRequest({vehicleId,startDate,endDate,priceVersionId,policyVersionIds}:{
  vehicleId:string;startDate:string;endDate:string;priceVersionId:string;policyVersionIds:string[];
}) {
  const router=useRouter();
  const [eligible,setEligible]=useState<boolean|'sign-in'>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const requestKey=useRef<string|null>(null);

  useEffect(()=>{
    let active=true;
    void bookingApi<{eligible:boolean}>('bookings/eligibility').then(({eligible})=>{
      if(active)setEligible(eligible);
    }).catch(error=>{
      if (!active) return;
      if(error.message==='401') setEligible('sign-in');
      else setError(friendly(error));
    });
    return ()=>{active=false;};
  },[]);

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!window.confirm('Gửi yêu cầu để nhà cung cấp xem xét? Lịch xe chỉ được giữ sau khi duyệt.')) return;
    setBusy(true);setError('');
    requestKey.current??=globalThis.crypto.randomUUID();
    try {
      const result=await bookingApi<Item>('bookings',{vehicleId,startDate,endDate,priceVersionId,
        policyVersionIds,requestKey:requestKey.current});
      router.push('/yeu-cau-thue/'+result.id);
    } catch(error) {setError(friendly(error));}
    finally {setBusy(false);}
  }

  if (eligible==='sign-in') return <Link href="/dang-nhap">Đăng nhập để gửi yêu cầu</Link>;
  return <form onSubmit={submit}>
    <button type="submit" disabled={!eligible||busy}>{busy?'Đang gửi yêu cầu…':'Tiếp tục đặt xe'}</button>
    {eligible===false&&<p>Xác minh CCCD và GPLX còn hiệu lực để gửi yêu cầu.</p>}
    {error&&<p role="alert">{error}</p>}
  </form>;
}

export function BookingDashboard({view}:{view:View}) {
  const screen=screens[view];
  const router=useRouter();
  const [rows,setRows]=useState<Item[]>();
  const [status,setStatus]=useState(view==='provider'?'REQUESTED':'');
  const [code,setCode]=useState('');
  const [before,setBefore]=useState('');
  const [next,setNext]=useState<string|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    const query=new URLSearchParams();
    if (status) query.set('status',status);
    if (code) query.set('code',code);
    if (before) query.set('before',before);
    void bookingApi<{items:Item[];next:string|null}>(screen.list+'?'+query).then(result=>{
      if(active){setRows(result.items);setNext(result.next);setError('');}
    }).catch(error=>{
      if(!active)return;
      if(error.message==='401') router.replace('/dang-nhap');
      else setError(friendly(error));
    });
    return ()=>{active=false;};
  },[before,code,router,screen.list,status]);
  return <main className="vehicle-shell">
    <header className="vehicle-heading"><h1>{screen.title}</h1></header>
    <label className="booking-filter">Trạng thái<select value={status} onChange={event=>{
      setRows(undefined);setBefore('');setStatus(event.target.value);
    }}>
      <option value="">Tất cả</option>
      {Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
    </select></label>
    {view==='staff'&&<form className="booking-filter" onSubmit={event=>{
      event.preventDefault();
      const nextCode=String(new FormData(event.currentTarget).get('code')??'').trim();
      if(nextCode===code&&!before)return;
      setRows(undefined);setBefore('');setCode(nextCode);
    }}>
      <label>Mã yêu cầu<input name="code" maxLength={35} placeholder="BB-…"/></label>
      <button type="submit">Tra cứu yêu cầu</button>
    </form>}
    {error&&<p role="alert">{error}</p>}
    {!rows&&!error&&<p role="status">Đang tải yêu cầu…</p>}
    {rows?.length===0&&<p>Chưa có yêu cầu trong danh sách này.</p>}
    <ul className="booking-list">{rows?.map(item=><li key={item.id}>
      <div>
        <Link href={screen.url+'/'+item.id}>{item.vehicleLabel}</Link>
        <p className="booking-code">{item.code}</p>
        <p>{day(item.startAt)} đến {day(item.endAt)}</p>
      </div>
      <div><strong>{labels[item.status]}</strong>
        {item.price&&<p>{money(item.price.rentAmount)}</p>}
        {item.notice&&<p className="catalog-muted">{events[item.notice.action]} · {dateTime(item.notice.createdAt)}</p>}
      </div>
    </li>)}</ul>
    <nav className="vehicle-actions" aria-label="Phân trang yêu cầu">
      {before&&<button onClick={()=>{setRows(undefined);setBefore('');}}>Trang đầu</button>}
      {next&&<button onClick={()=>{setRows(undefined);setBefore(next);}}>Trang sau</button>}
    </nav>
  </main>;
}

export function BookingWorkspace({view,id}:{view:View;id:string}) {
  const screen=screens[view];
  const route=screen.read+'/'+id;
  const router=useRouter();
  const [item,setItem]=useState<Detail>();
  const [error,setError]=useState('');
  const [actionError,setActionError]=useState('');
  const [busy,setBusy]=useState(false);
  const [elapsed,setElapsed]=useState(0);
  const load=useCallback(async()=>{
    const data=await bookingApi<Detail>(route);
    setItem(data);setElapsed(0);setError('');
  },[route]);
  useEffect(()=>{
    void load().catch(error=>{
      if(error.message==='401') router.replace('/dang-nhap');
      else setError(friendly(error));
    });
  },[load,router]);
  const deadline=item?.paymentExpiresAt;
  const status=item?.status;
  const officialNow=item?.serverNow;
  useEffect(()=>{
    if(status!=='APPROVED_AWAITING_PAYMENT')return;
    const received=Date.now();
    const duration=deadline&&officialNow?+new Date(deadline)-+new Date(officialNow):0;
    let nextCheck=duration>0?duration:5000;
    const timer=setInterval(()=>{
      const passed=Date.now()-received;
      setElapsed(passed);
      if(passed>=nextCheck){
        nextCheck=passed+5000;
        void load().catch(()=>setError('Chưa cập nhật được thời hạn từ BonBon.'));
      }
    },1000);
    return ()=>clearInterval(timer);
  },[deadline,load,officialNow,status]);

  async function decide(action:string,body:object={}) {
    setBusy(true);setActionError('');
    try {await bookingApi(route+'/'+action,body);await load();}
    catch(error){setActionError(friendly(error));}
    finally {setBusy(false);}
  }
  if(!item)return <main className="vehicle-shell"><h1>Chi tiết yêu cầu thuê</h1>
    {error?<p role="alert">{error}</p>:<p role="status">Đang tải yêu cầu…</p>}
  </main>;

  const remaining=deadline?Math.max(0,Math.ceil((+new Date(deadline)-+new Date(item.serverNow)-elapsed)/1000)):0;
  const formatRemaining=String(Math.floor(remaining/60)).padStart(2,'0')+':'+String(remaining%60).padStart(2,'0');
  return <main className="vehicle-shell">
    <Link href={screen.url}>Về danh sách yêu cầu</Link>
    <header className="vehicle-heading"><div><h1>{item.vehicleLabel}</h1><p className="booking-code">{item.code}</p></div>
      <strong>{labels[item.status]}</strong></header>
    {error&&<p role="alert">{error}</p>}{actionError&&<p role="alert">{actionError}</p>}
    <div className="booking-summary">
      <section className="vehicle-panel"><h2>Lịch thuê</h2>
        <p>{day(item.startAt)} đến {day(item.endAt)}</p><p>{item.pickupLocation}</p>
        {item.status==='REQUESTED'&&<p>Lịch sẽ được giữ nếu nhà cung cấp duyệt yêu cầu.</p>}
        {item.status==='APPROVED_AWAITING_PAYMENT'&&<div className="booking-clock">
          {deadline?<><p>Hạn thanh toán {dateTime(deadline)}</p><p aria-label="Thời gian thanh toán còn lại" role="timer">{formatRemaining}</p></>
            :<p>Đang xác minh thời điểm duyệt tại BonBon.</p>}
          {item.reservation&&!item.reservation.releasedAt&&<p>Lịch xe đang được giữ.</p>}
          {view==='customer'?<Link href={'/yeu-cau-thue/'+id+'/thanh-toan'}>Đi đến trang thanh toán</Link>
            :<p>Đang chờ khách hàng thanh toán tiền thuê và đặt cọc.</p>}
        </div>}
        {item.status==='CONFIRMED'&&<p>Booking đã được xác nhận sau khi thu đủ tiền thuê và tiền đặt cọc.</p>}
        {['CONFIRMED','IN_PROGRESS','RETURN_PENDING_INSPECTION','COMPLETED'].includes(item.status)&&<p>
          <Link href={view==='customer'?'/yeu-cau-thue/'+id+'/hop-dong-va-ban-giao':'/nha-cung-cap/van-hanh/'+id}>
            Hợp đồng, bàn giao &amp; trả xe
          </Link>
        </p>}
        {view!=='staff'&&['CONFIRMED','IN_PROGRESS','RETURN_PENDING_INSPECTION','COMPLETED'].includes(item.status)&&<p>
          <Link href={'/su-co/bao-cao?booking='+id}>Báo sự cố</Link>
        </p>}
        {item.status==='EXPIRED'&&<p>Lịch xe đã được giải phóng.</p>}
        {view==='customer'&&<p><Link href={'/yeu-cau-thue/'+id+'/thanh-toan'}>Xem lịch sử thanh toán</Link></p>}
      </section>
      <section className="vehicle-panel"><h2>Giá đã ghi nhận</h2>
        {item.price&&<>
          <p>{item.price.rentalDays} ngày × {money(item.price.dailyPrice??'0')}</p>
          <strong>{money(item.price.rentAmount)}</strong>
          <p>Phiên bản giá {item.price.priceVersion}</p>
        </>}
        <p>{item.price?.depositAmount?<>Tiền đặt cọc (BonBon giữ hộ): {money(item.price.depositAmount)}</>:'Tiền cọc chờ chính sách BonBon.'}</p>
      </section>
    </div>
    {item.status==='REQUESTED'&&view==='customer'&&<div className="vehicle-actions">
      <button disabled={busy} onClick={()=>{if(window.confirm('Hủy yêu cầu thuê này?'))void decide('cancel');}}>Hủy yêu cầu</button>
    </div>}
    {item.status==='REQUESTED'&&view==='provider'&&<section className="vehicle-panel"><h2>Xử lý yêu cầu</h2>
      <button type="button" disabled={busy} onClick={()=>{if(window.confirm('Duyệt và mở thời hạn thanh toán 30 phút?'))void decide('approve');}}>Duyệt yêu cầu</button>
      <form onSubmit={event=>{event.preventDefault();void decide('reject',{reason:new FormData(event.currentTarget).get('reason')});}}>
        <label>Lý do từ chối<input name="reason" required minLength={3} maxLength={350}/></label>
        <button type="submit" disabled={busy}>Từ chối yêu cầu</button>
      </form>
    </section>}
    <section className="vehicle-panel"><h2>Chính sách tại lúc yêu cầu</h2><ul>{item.policies.map(policy=><li key={policy.policyVersionId}>
      <strong>{policyLabels[policy.category]} · {policy.source==='PLATFORM'?'BonBon':'Nhà cung cấp'}</strong>
      <p>{policy.content}</p>
    </li>)}</ul></section>
    <section className="vehicle-panel"><h2>Lịch sử xử lý</h2><ul>{item.history.map(event=><li key={event.id}>
      <strong>{events[event.action]??event.action}</strong> <time dateTime={event.createdAt}>{dateTime(event.createdAt)}</time>
      {event.reason&&<p>{event.reason}</p>}
      {view==='staff'&&<p className="booking-code">{event.actorId??'Hệ thống'} · {event.correlationId}</p>}
    </li>)}</ul></section>
  </main>;
}
