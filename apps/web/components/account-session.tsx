'use client';

import {useEffect,useState,type FormEvent} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {loadSession,sendAccountAction,sessionLock,type AccountProfile} from '@/lib/auth-browser';

const roleLabels:Record<string,string>={CUSTOMER:'Khách hàng',STAFF:'Nhân viên BonBon',ADMIN:'Quản trị viên',FINANCE:'Tài chính'};

export function AccountSession({admin=false}:{admin?:boolean}) {
 const router=useRouter();
 const [profile,setProfile]=useState<AccountProfile|null>(null);
 const [pending,setPending]=useState(false);
 const [status,setStatus]=useState('');
 const [error,setError]=useState('');
 useEffect(()=>{
  let active=true;
  async function initialize() {
   try {
    const result=await loadSession();
    if(!active) return;
    if(result.status===401) {router.replace('/dang-nhap');return;}
    if(!result.ok) throw Error('Session unavailable');
    const account=await result.json() as AccountProfile;
    if(admin) {
     const permission=await fetch('/api/account/admin-access',{cache:'no-store'});
     if(!active) return;
     if(permission.status===403){router.replace('/khong-co-quyen');return;}
     if(permission.status===401){router.replace('/dang-nhap');return;}
     if(!permission.ok) throw Error('Permission unavailable');
    }
    if(active) setProfile(account);
   } catch {
    if(active) setError('Không tải được thông tin tài khoản. Hãy tải lại trang.');
   }
  }
  void initialize();
  return ()=>{active=false;};
 },[admin,router]);

 async function action(name:string,body?:Record<string,string>) {
  setPending(true);
  setError('');
  setStatus('');
  try {
   const response=await sessionLock(()=>sendAccountAction(name,body));
   if(response.status===401&&!body) {router.replace('/dang-nhap');return;}
   if(!response.ok) {
    setError(response.status===409?'Liên hệ này đã được đăng ký.':
     response.status===401?'Mật khẩu hiện tại chưa đúng hoặc phiên đã hết hạn.':
     'Không thực hiện được thao tác. Vui lòng thử lại.');
    return;
   }
   if(['logout','logout-all','change-password'].includes(name)) {router.replace('/dang-nhap');return;}
   if(name==='refresh') setStatus('Phiên đăng nhập đã được làm mới.');
   if(name==='add-contact') {
    const result=await loadSession();
    if(result.ok) setProfile(await result.json() as AccountProfile);
    setStatus('Đã thêm liên hệ. Hãy nhập mã để xác minh.');
   }
  } catch {setError('Không kết nối được. Vui lòng thử lại.');}
  finally {setPending(false);}
 }

 function submit(name:string,event:FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const form=event.currentTarget;
  const body=Object.fromEntries(Array.from(new FormData(form),([key,value])=>[key,String(value)]));
  form.reset();
  void action(name,body);
 }

 return <main className="account-shell">
  <section className="account-panel" aria-labelledby="session-title" aria-busy={pending||(!profile&&!error)}>
   <h1 id="session-title">{admin?'Quyền quản trị':'Tài khoản của bạn'}</h1>
   {error&&<p className="account-error" role="alert">{error}</p>}
   {!profile&&!error&&<p role="status">Đang kiểm tra phiên đăng nhập…</p>}
   {profile&&admin&&<><p>API đã xác nhận quyền quản trị cho phiên này.</p><Link href="/tai-khoan">Về tài khoản</Link></>}
   {profile&&!admin&&<>
    <p className="account-status">Đã đăng nhập</p>
    <h2>Liên hệ của bạn</h2>
    <ul className="account-contacts">{profile.contacts.map((item,index)=>
     <li key={item.masked+index}><span>{item.masked}</span> <span>{item.verified?'Đã xác minh':'Chờ xác minh'}</span></li>)}</ul>
    <p className="account-note">Quyền hiện tại {profile.roles.map(role=>roleLabels[role]??role).join(', ')}</p>
    <div className="account-actions">
     <button type="button" disabled={pending} onClick={()=>void action('refresh')}>Làm mới phiên</button>
     <button type="button" disabled={pending} onClick={()=>void action('logout')}>Đăng xuất</button>
     <button type="button" disabled={pending} onClick={()=>void action('logout-all')}>Đăng xuất mọi thiết bị</button>
    </div>
    {status&&<p className="account-status" role="status">{status}</p>}
    <details><summary>Thêm liên hệ</summary>
     <form method="post" className="account-form" onSubmit={event=>submit('add-contact',event)}>
      <label htmlFor="profile-contact">Email hoặc số điện thoại mới</label>
      <input id="profile-contact" name="contact" autoComplete="off" required minLength={3} maxLength={254}/>
      <button className="account-primary" disabled={pending}>Thêm liên hệ</button>
      <Link href="/xac-minh">Nhập mã xác minh</Link>
     </form>
    </details>
    <details><summary>Đổi mật khẩu</summary>
     <form method="post" className="account-form" onSubmit={event=>submit('change-password',event)}>
      <label htmlFor="profile-current">Mật khẩu hiện tại</label>
      <input id="profile-current" name="currentPassword" type="password" autoComplete="current-password" required maxLength={128}/>
      <label htmlFor="profile-new">Mật khẩu mới</label>
      <input id="profile-new" name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={128}/>
      <button className="account-primary" disabled={pending}>Đổi mật khẩu</button>
     </form>
    </details>
    <div className="account-links">
      <Link href="/host">Quản lý C2C Host</Link>
      <Link href="/doanh-nghiep">Doanh nghiệp B2C</Link>
      {profile.roles.includes('STAFF')&&<Link href="/staff/xet-duyet">Xét duyệt hồ sơ nhà cung cấp</Link>}
      {profile.roles.includes('ADMIN')&&<Link href="/quan-tri">Kiểm tra quyền quản trị</Link>}
    </div>
   </>}
  </section>
 </main>;
}
