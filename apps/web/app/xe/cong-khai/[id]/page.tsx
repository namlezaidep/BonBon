import {notFound} from 'next/navigation';
import {identityApi} from '@/lib/auth-server';

type Listing = {
  details: {brand: string; model: string; year: number; color: string; category: string; seats: number;
    fuel: string; transmission: string; pickupLocation: string};
  coverId: string | null;
  price: {dailyPrice: string} | null;
};

export default async function Page({params}: {params: Promise<{id: string}>}) {
  const {id} = await params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) notFound();
  const response = await identityApi('vehicles/public/' + id, 'GET');
  if (response.status === 404) notFound();
  if (!response.ok) throw new Error('Không tải được thông tin xe');
  const {details, coverId, price} = await response.json() as Listing;
  const title = [details.brand, details.model, details.year].join(' ');
  return <main className="vehicle-shell">
    <h1>{title}</h1>
    {coverId && <img className="vehicle-public-image" alt={title} src={'/api/vehicle/vehicles/public/' + id + '/cover'}/>}
    <section className="vehicle-panel">
      <h2>Thông tin xe</h2>
      {price && <p><strong>{BigInt(price.dailyPrice).toLocaleString('vi-VN')} ₫/ngày</strong></p>}
      <dl className="vehicle-fields">
        {Object.entries({'Loại xe': details.category, 'Số chỗ': details.seats, 'Màu xe': details.color,
          'Nhiên liệu': details.fuel, 'Hộp số': details.transmission, 'Điểm nhận xe': details.pickupLocation})
          .map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <p>Chính sách tiền cọc đang chờ phê duyệt.</p>
    </section>
  </main>;
}
