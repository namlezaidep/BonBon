import Link from 'next/link';

export default function ForbiddenPage() {
 return <main className="account-shell"><section className="account-panel">
  <h1>Bạn không có quyền truy cập</h1>
  <p>Phiên đăng nhập hiện tại chưa có quyền mở trang quản trị.</p>
  <Link href="/tai-khoan">Về tài khoản</Link>
 </section></main>;
}
