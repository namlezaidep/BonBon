import Link from 'next/link';
import {identityApi} from '@/lib/auth-server';
import {
  availabilityLabel, priceLabel, providerLabel, searchQuery, searchValue, vehicleTitle,
  type PublicVehicle, type QueryValues,
} from '@/lib/public-vehicles';

type Results = {items: PublicVehicle[]; total: number; page: number; limit: number};
export const metadata = {title: 'Tìm xe tự lái | BonBon'};

async function getResults(params: URLSearchParams) {
  try {
    const response = await identityApi('vehicles/search?' + params, 'GET');
    if (!response.ok) return {error: response.status};
    return {data: await response.json() as Results};
  } catch {
    return {error: 503};
  }
}

export default async function SearchPage({searchParams}: {searchParams: Promise<QueryValues>}) {
  const values = await searchParams;
  const params = searchQuery(values);
  const {data, error} = await getResults(params);
  const value = (key: string) => searchValue(values, key);
  const pages = data ? Math.min(1000, Math.ceil(data.total / data.limit)) : 0;
  const sortOrder = value('sortOrder') || (value('sortBy') === 'price' || value('sortBy') === 'name' ? 'asc' : 'desc');

  function pageLink(number: number) {
    const next = new URLSearchParams(params);
    next.set('page', String(number));
    return '/tim-xe?' + next;
  }

  function detailLink(id: string) {
    const detailParams = new URLSearchParams();
    for (const key of ['startDate', 'endDate']) {
      if (value(key)) detailParams.set(key, value(key));
    }
    if (params.size) detailParams.set('from', params.toString());
    return '/xe/cong-khai/' + id + (detailParams.size ? '?' + detailParams : '');
  }

  return <main className="catalog-shell">
    <header className="catalog-header"><h1>Tìm xe tự lái</h1></header>
    <form id="vehicle-search" action="/tim-xe" method="get" className="catalog-search">
      <div className="catalog-search-fields">
        <label>Từ khóa<input name="keyword" placeholder="Hãng xe hoặc dòng xe" defaultValue={value('keyword')} maxLength={120}/></label>
        <label>Điểm nhận xe<input name="location" placeholder="Khu vực hoặc tên điểm nhận" defaultValue={value('location')} maxLength={120}/></label>
        <label>Ngày nhận xe<input type="date" name="startDate" defaultValue={value('startDate')}/></label>
        <label>Ngày trả xe<input type="date" name="endDate" defaultValue={value('endDate')}/></label>
        <button type="submit">Tìm xe</button>
      </div>
      <div className="catalog-layout">
        <details className="catalog-filters" open>
          <summary>Bộ lọc</summary>
          <div className="catalog-filter-fields">
            {Object.entries({brand:'Hãng xe',model:'Dòng xe',category:'Loại xe',transmission:'Hộp số',fuelType:'Nhiên liệu'}).map(([name,label]) =>
              <label key={name}>{label}<input name={name} defaultValue={value(name)} maxLength={60}/></label>)}
            <label>Số chỗ<input type="number" name="seats" min={1} max={100} defaultValue={value('seats')}/></label>
            <div className="catalog-price-range">
              <label>Giá từ (₫)<input inputMode="numeric" name="minPrice" pattern="[0-9]{1,20}" defaultValue={value('minPrice')}/></label>
              <label>Giá đến (₫)<input inputMode="numeric" name="maxPrice" pattern="[0-9]{1,20}" defaultValue={value('maxPrice')}/></label>
            </div>
            <label>Nhà cung cấp<select name="providerType" defaultValue={value('providerType')}>
              <option value="">Tất cả</option>
              <option value="C2C">Cá nhân (C2C)</option>
              <option value="B2C">Doanh nghiệp (B2C)</option>
            </select></label>
            <button type="submit">Áp dụng bộ lọc</button>
            <Link href="/tim-xe">Xóa bộ lọc</Link>
          </div>
        </details>
        <section className="catalog-results" aria-labelledby="search-results">
          <div className="catalog-toolbar">
            <h2 id="search-results">{data ? data.total.toLocaleString('vi-VN') + ' xe phù hợp' : 'Kết quả tìm xe'}</h2>
            <label>Sắp xếp<select name="sortBy" defaultValue={value('sortBy') || 'updated'}>
              <option value="updated">Thời điểm cập nhật</option>
              <option value="price">Giá thuê</option>
              <option value="name">Tên xe</option>
            </select></label>
            <label>Thứ tự<select name="sortOrder" defaultValue={sortOrder}>
              <option value="desc">Giảm dần</option><option value="asc">Tăng dần</option>
            </select></label>
            <button type="submit">Sắp xếp</button>
          </div>
          {error && <p className="catalog-message" role="alert">{error === 400
            ? 'Kiểm tra bộ lọc, khoảng giá và ngày trả xe.'
            : 'Chưa tải được danh sách xe. Hãy thử lại.'}</p>}
          {!error && data?.items.length === 0 && <div className="catalog-message">
            <h3>{data.total > 0 ? 'Trang này không còn kết quả' : 'Không có xe phù hợp'}</h3>
            <p>{data.total > 0 ? 'Quay lại trang đầu để xem xe.' : 'Thử đổi từ khóa, điểm nhận hoặc bộ lọc.'}</p>
            {data.total > 0 && <Link href={pageLink(1)}>Về trang đầu</Link>}
          </div>}
          <div className="catalog-cards">{data?.items.map(vehicle => {
            const car = vehicle.details;
            const title = vehicleTitle(car);
            return <article className="catalog-card" key={vehicle.id}>
              <Link href={detailLink(vehicle.id)} aria-label={'Xem ' + title} className="catalog-card-image">
                <img src={'/api/vehicle/vehicles/public/' + vehicle.id + '/cover'} alt={title} loading="lazy"/>
              </Link>
              <div className="catalog-card-content">
                <p className="catalog-muted">{providerLabel(vehicle.provider.type)}</p>
                <h3><Link href={detailLink(vehicle.id)}>{title}</Link></h3>
                <p>{car.seats} chỗ · {car.transmission} · {car.fuel}</p>
                <p className="catalog-muted">{car.pickupLocation}</p>
                <strong className="catalog-price">{priceLabel(vehicle.price.dailyPrice)}</strong>
                {vehicle.availability && <p className="catalog-availability">{availabilityLabel(vehicle.availability)}</p>}
              </div>
            </article>;
          })}</div>
          {data && pages > 1 && <nav className="catalog-pages" aria-label="Phân trang kết quả">
            {data.page > 1 && <Link href={pageLink(data.page - 1)}>Trang trước</Link>}
            <span>Trang {data.page} / {pages}</span>
            {data.page < pages && <Link href={pageLink(data.page + 1)}>Trang sau</Link>}
          </nav>}
        </section>
      </div>
    </form>
  </main>;
}
