'use client';

import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {loadSession} from '@/lib/auth-browser';

const statusLabels: Record<string, string> = {
  CONFIRMED: 'Đã xác nhận',
  IN_PROGRESS: 'Đang thuê xe',
  RETURN_PENDING_INSPECTION: 'Đã trả xe — chờ kiểm tra',
  COMPLETED: 'Hoàn thành chuyến thuê',
  PENDING_CUSTOMER_ACCEPTANCE: 'Chờ khách chấp thuận',
  ACTIVE: 'Đang hiệu lực',
  SUPERSEDED: 'Đã thay thế',
  DRAFT: 'Bản nháp',
  PROVIDER_CONFIRMED: 'Provider đã xác nhận — chờ khách',
  HANDOVER_COMPLETED: 'Đã hoàn tất bàn giao',
  RETURN_COMPLETED: 'Đã hoàn tất trả xe',
};

const money = (v: string | null | undefined) =>
  v === null || v === undefined ? '—' : BigInt(v).toLocaleString('vi-VN') + ' ₫';

const dt = (v: string | null | undefined) =>
  v ? new Intl.DateTimeFormat('vi-VN', {timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short'}).format(new Date(v)) : '—';

async function api<T>(path: string, body?: object, method: 'GET' | 'POST' | 'PUT' = body ? 'POST' : 'GET'): Promise<T> {
  const init: RequestInit = {
    cache: 'no-store',
    method,
    ...(body ? {
      // The browser sets the multipart boundary itself.
      headers: {...(body instanceof FormData ? {} : {'Content-Type': 'application/json'}), 'X-BonBon-Action': '1'},
      body: body instanceof FormData ? body : JSON.stringify(body),
    } : {}),
  };
  let res = await fetch('/api/rentals/' + path, init);
  if (res.status === 401 && (await loadSession()).ok) res = await fetch('/api/rentals/' + path, init);
  if (!res.ok) throw new Error(String(res.status));
  return res.json() as Promise<T>;
}

function friendly(err: unknown) {
  switch (err instanceof Error ? err.message : '') {
    case '400':
    case '413': return 'Thông tin hoặc tệp chưa hợp lệ. Tệp nhận JPG, PNG, WebP hoặc PDF, tối đa 4 MB.';
    case '403': return 'Tài khoản không có quyền thực hiện thao tác này.';
    case '404': return 'Không tìm thấy hồ sơ trong phạm vi quyền.';
    case '409': return 'Trạng thái booking, hợp đồng hoặc kiểm tra chưa cho phép thao tác này.';
    default: return 'Chưa xử lý được yêu cầu. Hãy thử lại.';
  }
}

export function OperationsQueueView({scope}: {scope: 'provider' | 'staff'}) {
  const router = useRouter();
  const [items, setItems] = useState<any[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    void api<{items: any[]}>(`${scope}/operations`)
      .then((d) => setItems(d.items))
      .catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [router, scope]);

  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading">
        <h1>{scope === 'staff' ? 'Giám sát vận hành hợp đồng & bàn giao' : 'Vận hành hợp đồng, bàn giao & trả xe'}</h1>
      </header>
      {error && <p role="alert">{error}</p>}
      {items?.length === 0 && <p>Chưa có booking nào ở trạng thái vận hành.</p>}
      <ul className="booking-list">
        {items?.map((b) => (
          <li key={b.id}>
            <div>
              <Link href={`/nha-cung-cap/van-hanh/${b.id}`}>{b.vehicleLabel}</Link>
              <p className="booking-code">{b.code} · HĐ: {b.contracts?.[0]?.status ?? 'Chưa tạo'}</p>
            </div>
            <div>
              <strong>{statusLabels[b.status] ?? b.status}</strong>
              <p className="booking-code">Giao: {b.handover?.status ?? '—'} · Trả: {b.returnRecord?.status ?? '—'}</p>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}

export function RentalLifecycleView({bookingId, mode}: {bookingId: string; mode: 'customer' | 'provider'}) {
  const router = useRouter();
  const [data, setData] = useState<any>();
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => setData(await api<any>(`bookings/${bookingId}/lifecycle`)), [bookingId]);
  useEffect(() => {
    void load().catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [load, router]);

  async function act(path: string, body: object, msg: string, method: 'POST' | 'PUT' = 'POST') {
    setError(''); setNote('');
    try { await api(path, body, method); setNote(msg); await load(); }
    catch (e) { setError(friendly(e)); }
  }

  async function submitChecklist(e: FormEvent<HTMLFormElement>, kind: 'handover' | 'return') {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const damages = String(fd.get('damages') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const accessories = String(fd.get('accessories') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    await act(
      `bookings/${bookingId}/${kind}`,
      {
        odometerKm: Number(fd.get('odometerKm')),
        fuelOrBatteryPct: Number(fd.get('fuelOrBatteryPct')),
        location: String(fd.get('location')),
        damages,
        accessories,
        notes: String(fd.get('notes') ?? ''),
      },
      kind === 'handover' ? 'Đã lưu checklist bàn giao.' : 'Đã lưu checklist trả xe & so sánh tình trạng.',
      'PUT',
    );
  }

  function evidenceForm(kind: 'handover' | 'return', id: string) {
    return (
      <form className="payment-resolve-form" onSubmit={(e) => {
        e.preventDefault();
        const values = new FormData(e.currentTarget);
        const body = new FormData();
        for (const key of ['kind', 'label', 'file']) body.append(key, values.get(key)!); // the file goes last
        void act(`${kind}s/${id}/evidence`, body, 'Đã lưu ảnh tình trạng xe.');
      }}>
        <select name="kind" aria-label="Loại ảnh" defaultValue="OVERVIEW_PHOTO">
          <option value="OVERVIEW_PHOTO">Toàn cảnh xe</option>
          <option value="KEY_AREA_PHOTO">Khu vực quan trọng</option>
          <option value={kind === 'handover' ? 'EXISTING_DAMAGE_PHOTO' : 'NEW_DAMAGE_PHOTO'}>{kind === 'handover' ? 'Hư hỏng có sẵn' : 'Hư hỏng mới'}</option>
          <option value="DOCUMENT">Giấy tờ</option>
        </select>
        <input name="label" aria-label="Tên ảnh" required minLength={3} maxLength={120} placeholder="Tên ảnh" />
        <input name="file" aria-label="Tệp ảnh" type="file" required accept="image/jpeg,image/png,image/webp,application/pdf" />
        <button type="submit">Tải ảnh tình trạng xe</button>
      </form>
    );
  }

  if (!data) return <main className="vehicle-shell"><h1>Hợp đồng &amp; Bàn giao xe</h1>{error ? <p role="alert">{error}</p> : <p role="status">Đang tải…</p>}</main>;
  const contract = data.contracts?.[0];
  const handover = data.handover;
  const ret = data.returnRecord;

  return (
    <main className="vehicle-shell">
      <Link href={mode === 'customer' ? `/yeu-cau-thue/${bookingId}` : '/nha-cung-cap/van-hanh'}>Quay lại</Link>
      <Link href={`/su-co/bao-cao?booking=${bookingId}`}>Báo sự cố</Link>
      <header className="vehicle-heading">
        <div><h1>{data.vehicleLabel}</h1><p className="booking-code">{data.bookingCode}</p></div>
        <strong>{statusLabels[data.status] ?? data.status}</strong>
      </header>
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}

      {/* 1. CONTRACT */}
      <section className="vehicle-panel">
        <h2>1. Hợp đồng thuê xe</h2>
        {!contract ? (
          mode === 'provider' && data.status === 'CONFIRMED' ? (
            <button type="submit" onClick={() => void act('contracts', {bookingId}, 'Đã phát hành hợp đồng cho khách hàng.')}>Phát hành hợp đồng thuê xe</button>
          ) : <p>Chưa có hợp đồng được phát hành.</p>
        ) : (
          <>
            <p>Mã: <strong>{contract.contractCode}</strong> (v{contract.version}) · Trạng thái: <strong>{statusLabels[contract.status] ?? contract.status}</strong></p>
            <p className="booking-code">Tiền thuê: {money(contract.snapshotJson?.rentAmountVnd)} · Đặt cọc: {money(contract.snapshotJson?.depositAmountVnd)} · Hash: {contract.snapshotHash?.slice(0, 12)}…</p>
            <p className="catalog-muted">Lưu ý pháp lý: {contract.snapshotJson?.legalNotice}</p>
            {mode === 'customer' && contract.status === 'PENDING_CUSTOMER_ACCEPTANCE' && (
              <button type="submit" onClick={() => void act(`contracts/${contract.id}/accept`, {}, 'Bạn đã chấp thuận hợp đồng.')}>Chấp thuận hợp đồng</button>
            )}
          </>
        )}
      </section>

      {/* 2. HANDOVER */}
      <section className="vehicle-panel">
        <h2>2. Bàn giao xe</h2>
        {handover && (
          <p>Mã: <strong>{handover.handoverCode}</strong> · {statusLabels[handover.status] ?? handover.status} · ODO: {handover.odometerKm} km · Nhiên liệu/Pin: {handover.fuelOrBatteryPct}%</p>
        )}
        {mode === 'provider' && contract?.status === 'ACTIVE' && handover?.status !== 'HANDOVER_COMPLETED' && (
          <>
            <form onSubmit={(e) => void submitChecklist(e, 'handover')}>
              <div className="vehicle-fields">
                <label>Số km (ODO)<input name="odometerKm" type="number" min={0} required defaultValue={handover?.odometerKm ?? 12000} /></label>
                <label>Nhiên liệu / Pin (%)<input name="fuelOrBatteryPct" type="number" min={0} max={100} required defaultValue={handover?.fuelOrBatteryPct ?? 90} /></label>
                <label>Địa điểm bàn giao<input name="location" required defaultValue={handover?.location ?? data.pickupLocation} /></label>
                <label>Vết xước có sẵn (cách nhau dấu phẩy)<input name="damages" /></label>
                <label>Phụ kiện bàn giao<input name="accessories" defaultValue="Chìa khóa, Giấy đăng ký" /></label>
              </div>
              <button type="submit">Lưu checklist bàn giao</button>
            </form>
            {handover?.status === 'DRAFT' && evidenceForm('handover', handover.id)}
            {handover?.status === 'DRAFT' && (
              <button type="button" onClick={() => void act(`handovers/${handover.id}/provider-confirm`, {}, 'Provider đã xác nhận bàn giao.')}>Xác nhận bàn giao (Provider)</button>
            )}
          </>
        )}
        {mode === 'customer' && handover?.status === 'PROVIDER_CONFIRMED' && (
          <button type="submit" onClick={() => void act(`handovers/${handover.id}/customer-confirm`, {}, 'Đã xác nhận nhận xe — chuyến thuê bắt đầu.')}>Xác nhận đã nhận xe</button>
        )}
      </section>

      {/* 3. RETURN */}
      <section className="vehicle-panel">
        <h2>3. Nhận lại xe &amp; Đối chiếu tình trạng</h2>
        {ret && (
          <>
            <p>Mã: <strong>{ret.returnCode}</strong> · {statusLabels[ret.status] ?? ret.status} · ODO trả: {ret.odometerKm} km · Nhiên liệu/Pin: {ret.fuelOrBatteryPct}%</p>
            <p className="booking-code">
              Chênh lệch ODO: {ret.comparisonJson?.odometerDeltaKm ?? '—'} km · Chênh lệch pin/xăng: {ret.comparisonJson?.fuelDeltaPct ?? '—'}% · Hư hỏng mới: {(ret.comparisonJson?.newDamages ?? []).join(', ') || 'Không'}
            </p>
          </>
        )}
        {mode === 'provider' && data.status === 'IN_PROGRESS' && ret?.status !== 'RETURN_COMPLETED' && (
          <>
            <form onSubmit={(e) => void submitChecklist(e, 'return')}>
              <div className="vehicle-fields">
                <label>Số km trả xe<input name="odometerKm" type="number" min={0} required defaultValue={ret?.odometerKm ?? (handover?.odometerKm ?? 0) + 120} /></label>
                <label>Nhiên liệu / Pin trả (%)<input name="fuelOrBatteryPct" type="number" min={0} max={100} required defaultValue={ret?.fuelOrBatteryPct ?? 80} /></label>
                <label>Địa điểm trả xe<input name="location" required defaultValue={ret?.location ?? data.pickupLocation} /></label>
                <label>Hư hỏng ghi nhận (cách nhau dấu phẩy)<input name="damages" /></label>
                <label>Phụ kiện nhận lại<input name="accessories" defaultValue="Chìa khóa, Giấy đăng ký" /></label>
              </div>
              <button type="submit">Lưu checklist trả xe</button>
            </form>
            {ret?.status === 'DRAFT' && evidenceForm('return', ret.id)}
            {ret?.status === 'DRAFT' && (
              <button type="button" onClick={() => void act(`returns/${ret.id}/provider-confirm`, {}, 'Provider đã xác nhận nhận lại xe.')}>Xác nhận nhận lại xe (Provider)</button>
            )}
          </>
        )}
        {mode === 'customer' && ret?.status === 'PROVIDER_CONFIRMED' && (
          <button type="submit" onClick={() => void act(`returns/${ret.id}/customer-confirm`, {}, 'Đã xác nhận đã trả xe.')}>Xác nhận đã trả xe</button>
        )}
      </section>

      {/* 4. COMPLETION */}
      <section className="vehicle-panel">
        <h2>4. Hoàn thành chuyến thuê &amp; Đối soát tài chính</h2>
        {data.completionEvent ? (
          <p role="status">
            Hoàn thành lúc {dt(data.completionEvent.completedAt)} ({data.completionEvent.completionCode}) · Phí nền tảng: <strong>{data.completionEvent.feeSyncStatus}</strong> · Giải ngân: <strong>{data.completionEvent.payoutSyncStatus}</strong>
          </p>
        ) : mode === 'provider' && data.status === 'RETURN_PENDING_INSPECTION' ? (
          <div className="vehicle-actions">
            <button type="submit" onClick={() => void act(`bookings/${bookingId}/complete`, {}, 'Đã xác nhận hoàn thành chuyến thuê.')}>Xác nhận hoàn thành chuyến thuê</button>
            <Link href={`/nha-cung-cap/khau-tru-tien-coc?booking=${bookingId}`}>Đề xuất khấu trừ tiền đặt cọc</Link>
          </div>
        ) : <p>Chưa hoàn thành.</p>}
      </section>
    </main>
  );
}
