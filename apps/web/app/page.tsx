import {readiness} from '@/lib/api';
export const dynamic='force-dynamic';
export default async function Home(){
 const health=await readiness();
 return <main className="mx-auto max-w-3xl px-6 py-16"><h1 className="text-3xl font-semibold">BonBon Foundation</h1><p className="mt-2 text-slate-600">Kiểm tra kết nối nền tảng trước khi phát triển nghiệp vụ thuê xe.</p>
 <section aria-label="Trạng thái nền tảng" className="mt-8 rounded-2xl border border-slate-200 bg-white p-6"><div className="flex items-center justify-between"><h2 className="font-medium">API và cơ sở dữ liệu</h2><span role="status" className={health.status==='ok'?'font-semibold text-emerald-700':'font-semibold text-amber-700'}>{health.status==='ok'?'Đã kết nối':'Chưa xác nhận kết nối'}</span></div><p className="mt-4 text-sm text-slate-600">Chỉ sử dụng dữ liệu giả lập. Thanh toán thật và KYC chưa được bật.</p></section></main>;
}
