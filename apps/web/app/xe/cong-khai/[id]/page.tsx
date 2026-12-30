import Link from 'next/link';
import {notFound} from 'next/navigation';
import {identityApi} from '@/lib/auth-server';
import {BookingRequest} from '@/components/booking-portal';
import {policyLabels,type PublicPolicy} from '@/lib/rental-policies';
import {
  availabilityLabel, priceLabel, providerLabel, searchValue, vehicleTitle,
  type Availability, type PublicVehicle, type QueryValues,
} from '@/lib/public-vehicles';

type Props = {params: Promise<{id: string}>; searchParams: Promise<QueryValues>};
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default async function Page({params, searchParams}: Props) {
  const [{id}, values] = await Promise.all([params, searchParams]);
  if (!uuid.test(id)) notFound();

  const startDate = searchValue(values, 'startDate');
  const endDate = searchValue(values, 'endDate');
  const from = searchValue(values, 'from');
  const back = from ? '/tim-xe?' + new URLSearchParams(from) : '/tim-xe';

  let response: Response;
  try {
    response = await identityApi('vehicles/public/' + id + '/catalog', 'GET');
  } catch {
    return <main className="catalog-shell"><Link href={back}>Tìm xe</Link><p role="alert">Chưa tải được thông tin xe. Hãy thử lại.</p></main>;
  }
  if (response.status === 404) notFound();
  if (!response.ok) return <main className="catalog-shell"><Link href={back}>Tìm xe</Link><p role="alert">Chưa tải được thông tin xe. Hãy thử lại.</p></main>;

  const listing = await response.json() as PublicVehicle;
  const {details, provider, price} = listing;
  const title = vehicleTitle(details) + ' ' + details.year;
  const requested = Boolean(startDate || endDate);
  let availability: Availability | undefined;
  let dateError = '';
  let quote: {dailyPrice:string;numberOfDays:number;subtotal:string;priceVersionId:string;policies:PublicPolicy[]}|undefined;
  let quoteError = '';
  let policies: PublicPolicy[]|undefined;
  try {
    const policyResponse=await identityApi('vehicles/'+id+'/policies','GET');
    if (policyResponse.ok) policies=await policyResponse.json() as PublicPolicy[];
  } catch { /* The listing remains readable while policy data is unavailable. */ }
  if (requested) {
    const query = new URLSearchParams({vehicleId: id, startDate, endDate});
    try {
      const lookup = await identityApi('vehicles/availability?' + query, 'GET');
      if (lookup.ok) {
        const result = await lookup.json() as {items: {status: Availability}[]};
        availability = result.items[0]?.status;
        try {
          const pricing=await identityApi('pricing/quote','POST',JSON.stringify({vehicleId:id,startDate,endDate}));
          if (pricing.ok) {
            quote=await pricing.json() as typeof quote;
            if (quote) policies=quote.policies;
          } else quoteError=pricing.status===400?'Báo giá áp dụng cho khoảng thuê từ 1 đến 30 ngày.':'Chưa lập được báo giá.';
        } catch {quoteError='Chưa lập được báo giá. Hãy thử lại.';}
      } else {
        dateError = lookup.status === 400 ? 'Chọn đủ hai ngày và ngày trả phải sau ngày nhận.'
          : 'Chưa xác minh được lịch thuê. Hãy thử lại.';
      }
    } catch {
      dateError = 'Chưa xác minh được lịch thuê. Hãy thử lại.';
    }
  }

  const facts = {
    'Loại xe': details.category, 'Số chỗ': details.seats, 'Màu xe': details.color,
    'Nhiên liệu': details.fuel, 'Hộp số': details.transmission,
  };
  const photoUrl = (photo: string) => '/api/vehicle/vehicles/public/' + id + '/photos/' + photo;
  return <main className="catalog-shell catalog-detail">
    <Link href={back}>Quay lại kết quả tìm xe</Link>
    <header className="catalog-header">
      <h1>{title}</h1>
      <p className="catalog-muted">{details.pickupLocation}</p>
    </header>
    <div className="catalog-detail-layout">
      <div>
        <section className="catalog-gallery" aria-label="Hình ảnh xe">
          {listing.photoIds.map((photo, index) => <a key={photo} href={photoUrl(photo)} className={index === 0 ? 'catalog-gallery-hero' : ''}>
            <img src={photoUrl(photo)} alt={index === 0 ? title : title + ' · Ảnh ' + (index + 1)} loading={index === 0 ? 'eager' : 'lazy'}/>
          </a>)}
        </section>
        <section className="catalog-detail-info">
          <h2>Thông tin xe</h2>
          <dl>{Object.entries(facts).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          {details.condition && <p>{details.condition}</p>}
          {!!details.features?.length && <p>{details.features.join(' · ')}</p>}
        </section>
        {(details.handoverRules || details.usageLimits) && <section className="catalog-detail-info">
          <h2>Thông tin mô tả của nhà cung cấp</h2>
          {details.handoverRules && <p>{details.handoverRules}</p>}
          {details.usageLimits && <p>{details.usageLimits}</p>}
        </section>}
        <section className="catalog-detail-info" aria-label="Chính sách thuê có hiệu lực">
          <h2>Chính sách thuê có hiệu lực</h2>
          {policies===undefined?<p>Chưa tải được chính sách thuê.</p>:policies.length===0?<p>Xe chưa có chính sách thuê được công bố.</p>:
            <ul className="policy-list">{policies.map(policy=><li key={policy.policyVersionId}>
              <strong>{policyLabels[policy.category]} · {policy.source==='PLATFORM'?'BonBon':'Nhà cung cấp'}</strong>
              <p>{policy.content}</p>
            </li>)}</ul>}
        </section>
      </div>
      <aside className="catalog-lookup" aria-label="Giá thuê và tra cứu lịch">
        <p><strong className="catalog-price">{priceLabel(price.dailyPrice)}</strong></p>
        <p>{provider.name && <strong>{provider.name} · </strong>}{providerLabel(provider.type)} đã xác minh</p>
        <p className="catalog-muted">Tiền cọc đang chờ chính sách BonBon.</p>
        <form action={'/xe/cong-khai/' + id} method="get">
          <h2>Kiểm tra ngày thuê</h2>
          {from && <input type="hidden" name="from" value={from}/>}
          <label>Ngày nhận xe<input type="date" name="startDate" defaultValue={startDate} required/></label>
          <label>Ngày trả xe<input type="date" name="endDate" defaultValue={endDate} required/></label>
          <button type="submit">Kiểm tra khả dụng</button>
        </form>
        {dateError && <p role="alert" className="catalog-message">{dateError}</p>}
        {availability && <p className="catalog-availability" role="status">{availabilityLabel(availability)}</p>}
        {quote&&<section className="catalog-quote" aria-label="Báo giá tiền thuê">
          <h2>Báo giá tiền thuê</h2>
          <p>{quote.numberOfDays} ngày × {BigInt(quote.dailyPrice).toLocaleString('vi-VN')} ₫</p>
          <strong>{BigInt(quote.subtotal).toLocaleString('vi-VN')} ₫</strong>
          <p className="catalog-muted">Báo giá tại thời điểm tra cứu, chưa giữ lịch.</p>
        </section>}
        {quoteError&&<p role="alert" className="catalog-message">{quoteError}</p>}
        {quote&&availability==='AVAILABLE'&&quote.policies.length>0?
          <BookingRequest key={id+startDate+endDate+quote.priceVersionId} vehicleId={id} startDate={startDate} endDate={endDate}
            priceVersionId={quote.priceVersionId} policyVersionIds={quote.policies.map(policy=>policy.policyVersionId)}/>:
          <p className="catalog-muted">{quote&&quote.policies.length===0?
            'Xe cần có chính sách thuê có hiệu lực trước khi nhận yêu cầu.':'Chọn khoảng ngày còn trống để gửi yêu cầu thuê.'}</p>}
      </aside>
    </div>
  </main>;
}
