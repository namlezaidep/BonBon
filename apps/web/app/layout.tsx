import type {Metadata} from 'next';
import Link from 'next/link';
import {connection} from 'next/server';
import './globals.css';
export const metadata:Metadata={title:'BonBon | Development',description:'BonBon local foundation'};
export default async function RootLayout({children}:{children:React.ReactNode}){
 await connection(); // a page built ahead of time cannot carry the per-request script nonce of proxy.ts
 return <html lang="vi"><body><header className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-100 bg-white px-6 py-4">
  <div><Link href="/" className="text-2xl font-bold tracking-tight text-emerald-800">BonBon</Link><span className="ml-4 text-sm text-slate-600">Môi trường phát triển</span></div>
  <nav aria-label="Điều hướng chính" className="flex flex-wrap gap-4 text-sm font-semibold text-emerald-900">
    <Link href="/tim-xe">Tìm xe</Link>
    <Link href="/yeu-cau-thue">Yêu cầu của tôi</Link>
    <Link href="/su-co">Sự cố</Link>
    <Link href="/host">Chủ xe C2C</Link>
    <Link href="/doanh-nghiep">Doanh nghiệp</Link>
    <Link href="/staff/xet-duyet">Xét duyệt</Link>
    <Link href="/staff/thanh-toan">Thanh toán</Link>
    <Link href="/dang-nhap">Đăng nhập</Link>
    <Link href="/tai-khoan">Tài khoản</Link>
  </nav>
 </header>{children}</body></html>;
}
