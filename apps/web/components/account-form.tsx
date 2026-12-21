'use client';

import {useState,type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import Link from 'next/link';
import {sendAccountAction,sessionLock} from '@/lib/auth-browser';

export type FormScreen='register'|'login'|'verify'|'verification-request'|'reset-request'|'reset-confirm';
const forms={
 register:{title:'Tạo tài khoản',action:'Tạo tài khoản',destination:'/xac-minh',links:[['/dang-nhap','Đã có tài khoản? Đăng nhập']]},
 login:{title:'Đăng nhập',action:'Đăng nhập',destination:'/tai-khoan',links:[['/quen-mat-khau','Quên mật khẩu'],['/dang-ky','Tạo tài khoản']]},
 verify:{title:'Xác minh liên hệ',action:'Xác minh liên hệ',destination:'/dang-nhap',links:[['/gui-lai-ma','Yêu cầu mã xác minh mới'],['/dang-nhap','Về đăng nhập']]},
 'verification-request':{title:'Yêu cầu mã xác minh',action:'Yêu cầu mã xác minh',status:'Nếu liên hệ chưa xác minh, mã sẽ có trong hộp thư thử nghiệm.',links:[['/xac-minh','Nhập mã xác minh'],['/dang-nhap','Về đăng nhập']]},
 'reset-request':{title:'Quên mật khẩu',action:'Yêu cầu mã đặt lại',status:'Nếu liên hệ phù hợp, mã đặt lại sẽ có trong hộp thư thử nghiệm.',links:[['/dat-lai-mat-khau','Nhập mã đặt lại'],['/dang-nhap','Về đăng nhập']]},
 'reset-confirm':{title:'Đặt lại mật khẩu',action:'Đặt lại mật khẩu',destination:'/dang-nhap',links:[['/quen-mat-khau','Yêu cầu mã đặt lại mới'],['/dang-nhap','Về đăng nhập']]},
} satisfies Record<FormScreen,{title:string;action:string;destination?:string;status?:string;links:string[][]}>;

const errors:Record<number,string>={
 400:'Kiểm tra định dạng liên hệ, mã và độ dài mật khẩu.',
 401:'Thông tin đăng nhập hoặc mã chưa đúng, đã hết hạn hoặc đã được sử dụng.',
 409:'Liên hệ này đã được đăng ký. Bạn có thể đăng nhập hoặc yêu cầu mã mới.',
 429:'Bạn đã gửi nhiều yêu cầu. Vui lòng thử lại sau.',
};

export function AccountForm({screen}:{screen:FormScreen}) {
 const router=useRouter();
 const [pending,setPending]=useState(false);
 const [status,setStatus]=useState('');
 const [error,setError]=useState('');
 const form=forms[screen];
 const showCode=screen==='verify'||screen==='reset-confirm';
 const showPassword=screen==='login'||screen==='register'||showCode;
 async function submit(event:FormEvent<HTMLFormElement>) {
  event.preventDefault();
  setPending(true);
  setStatus('');
  setError('');
  const body=Object.fromEntries(Array.from(new FormData(event.currentTarget),([name,value])=>[name,String(value)]));
  try {
   const response=screen==='login'?await sessionLock(()=>sendAccountAction(screen,body)):await sendAccountAction(screen,body);
   if(!response.ok) {
    setError(errors[response.status]??'Dịch vụ tài khoản đang gián đoạn. Thử lại sau.');
    return;
   }
   if('destination' in form) router.replace(form.destination);
   if('status' in form) setStatus(form.status);
  } catch {setError('Không kết nối được. Vui lòng thử lại.');}
  finally {setPending(false);}
 }
 return <main className="account-shell">
  <section className="account-panel" aria-labelledby="account-title">
   <h1 id="account-title">{form.title}</h1>
   {showCode&&<p className="account-note">Dán mã từ hộp thư thử nghiệm cho liên hệ này.</p>}
   <form method="post" className="account-form" onSubmit={submit} aria-busy={pending}>
    <label htmlFor="account-contact">Email hoặc số điện thoại</label>
    <input id="account-contact" name="contact" autoComplete="username" required minLength={3} maxLength={254} />
    {showCode&&<>
     <label htmlFor="account-code">{screen==='verify'?'Mã xác minh':'Mã đặt lại'}</label>
     <input id="account-code" name="code" autoComplete="one-time-code" spellCheck={false} autoCapitalize="none"
      required pattern="[a-f0-9]{64}" title="Mã gồm 64 ký tự từ hộp thư thử nghiệm" />
    </>}
    {showPassword&&<>
     <label htmlFor="account-password">{screen==='reset-confirm'?'Mật khẩu mới':'Mật khẩu'}</label>
     <input id="account-password" name="password" type="password" required
      autoComplete={screen==='login'?'current-password':'new-password'} minLength={screen==='login'?1:12} maxLength={128}
      aria-describedby={screen==='login'?undefined:'password-hint'}/>
     {screen!=='login'&&<p className="account-note" id="password-hint">Dùng ít nhất 12 ký tự.</p>}
    </>}
    <button className="account-primary" type="submit" disabled={pending}>{pending?'Đang xử lý…':form.action}</button>
   </form>
   {error&&<p className="account-error" role="alert">{error}</p>}
   {status&&<p className="account-status" role="status">{status}</p>}
   <nav className="account-links" aria-label="Thao tác tài khoản">
    {form.links.map(([href,name])=><Link key={href} href={href}>{name}</Link>)}
   </nav>
  </section>
 </main>;
}
