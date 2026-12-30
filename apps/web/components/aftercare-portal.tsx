'use client';

import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {loadSession} from '@/lib/auth-browser';

const money = (v: string | null | undefined) =>
  v === null || v === undefined ? '—' : BigInt(v).toLocaleString('vi-VN') + ' ₫';

const dt = (v: string | null | undefined) =>
  v
    ? new Intl.DateTimeFormat('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(v))
    : '—';

const refundLabels: Record<string, string> = {
  REQUESTED: 'Đã yêu cầu',
  PENDING_REVIEW: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Từ chối',
  PROCESSING: 'Đang xử lý',
  SUCCEEDED: 'Hoàn tiền thành công',
  FAILED: 'Thất bại',
  REQUIRES_RECONCILIATION: 'Cần đối soát',
  CANCELLED: 'Đã hủy',
};

const deductionLabels: Record<string, string> = {
  DRAFT: 'Bản nháp',
  SUBMITTED: 'Đã gửi BonBon',
  UNDER_REVIEW: 'Đang xem xét',
  APPROVED: 'Chấp nhận toàn bộ',
  PARTIALLY_APPROVED: 'Chấp nhận một phần',
  REJECTED: 'Bị từ chối',
  DISPUTED: 'Đang khiếu nại',
  FINALIZED: 'Đã chốt',
};

const disputeLabels: Record<string, string> = {
  OPEN: 'Mới mở',
  UNDER_REVIEW: 'Đang xử lý',
  WAITING_FOR_EVIDENCE: 'Chờ bằng chứng',
  ESCALATED: 'Đã chuyển cấp',
  RESOLVED: 'Đã giải quyết',
  CLOSED: 'Đã đóng',
  SERIOUSLY_OVERDUE: 'Quá hạn nghiêm trọng',
};

async function api<T>(path: string, body?: object, root = '/api/aftercare/'): Promise<T> {
  const init: RequestInit = {
    cache: 'no-store',
    ...(body
      ? {
          method: 'POST',
          // The browser sets the multipart boundary itself.
          headers: {...(body instanceof FormData ? {} : {'Content-Type': 'application/json'}), 'X-BonBon-Action': '1'},
          body: body instanceof FormData ? body : JSON.stringify(body),
        }
      : {}),
  };
  let res = await fetch(root + path, init);
  if (res.status === 401 && (await loadSession()).ok) res = await fetch(root + path, init);
  if (!res.ok) throw new Error(String(res.status));
  return res.json() as Promise<T>;
}

function friendly(err: unknown) {
  switch (err instanceof Error ? err.message : '') {
    case '400':
    case '413':
      return 'Thông tin hoặc tệp chưa hợp lệ. Tệp nhận JPG, PNG, WebP hoặc PDF, tối đa 4 MB.';
    case '403':
      return 'Tài khoản không có quyền thực hiện thao tác này.';
    case '404':
      return 'Không tìm thấy hồ sơ trong phạm vi của bạn.';
    case '409':
      return 'Trạng thái hồ sơ, hạn khiếu nại hoặc số tiền vượt giới hạn cho phép.';
    default:
      return 'Chưa xử lý được yêu cầu. Hãy thử lại.';
  }
}

export function CustomerRefundsView() {
  const router = useRouter();
  const [items, setItems] = useState<any[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    void api<{items: any[]}>('refunds/my')
      .then((d) => setItems(d.items))
      .catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [router]);
  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading"><h1>Lịch sử hoàn tiền</h1></header>
      {error && <p role="alert">{error}</p>}
      {!items && !error && <p role="status">Đang tải dữ liệu…</p>}
      {items?.length === 0 && <p>Chưa có yêu cầu hoàn tiền nào.</p>}
      <ul className="booking-list">
        {items?.map((r) => (
          <li key={r.id}>
            <div>
              <Link href={`/tai-khoan/hoan-tien/${r.id}`}>{r.refundCode}</Link>
              <p className="booking-code">{r.bookingCode} · {r.refundType}</p>
            </div>
            <div>
              <strong>{refundLabels[r.status] ?? r.status}</strong>
              <p>{money(r.amount)}</p>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}

export function CustomerRefundDetailView({id}: {id: string}) {
  const router = useRouter();
  const [item, setItem] = useState<any>();
  const [error, setError] = useState('');
  useEffect(() => {
    void api<any>(`refunds/${id}`)
      .then(setItem)
      .catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [id, router]);
  if (!item) return <main className="vehicle-shell"><h1>Chi tiết hoàn tiền</h1>{error ? <p role="alert">{error}</p> : <p role="status">Đang tải…</p>}</main>;
  return (
    <main className="vehicle-shell">
      <Link href="/tai-khoan/hoan-tien">Về danh sách hoàn tiền</Link>
      <header className="vehicle-heading">
        <div><h1>{item.refundCode}</h1><p className="booking-code">{item.bookingCode} · {item.refundType}</p></div>
        <strong>{refundLabels[item.status] ?? item.status}</strong>
      </header>
      <section className="vehicle-panel">
        <p>Số tiền: <strong>{money(item.amount)}</strong></p>
        <p>Lý do: {item.reason}</p>
        <p>Mã giao dịch cổng: {item.gatewayReference ?? 'Chưa có'}</p>
      </section>
      <section className="vehicle-panel">
        <h2>Lịch sử xử lý</h2>
        <ul className="policy-list">
          {item.events?.map((ev: any) => (
            <li key={ev.id}><strong>{ev.action}</strong> ({ev.toStatus}) · {dt(ev.createdAt)} {ev.reason && <p>{ev.reason}</p>}</li>
          ))}
        </ul>
      </section>
    </main>
  );
}

export function CustomerDeductionsView() {
  const router = useRouter();
  const [items, setItems] = useState<any[]>();
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const load = useCallback(async () => {
    const d = await api<{items: any[]}>('deposit-deductions/my');
    setItems(d.items);
  }, []);
  useEffect(() => {
    void load().catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [load, router]);

  async function accept(id: string) {
    setError(''); setNote('');
    try { await api(`deposit-deductions/${id}/accept`, {}); setNote('Đã đồng ý mức khấu trừ.'); await load(); }
    catch (e) { setError(friendly(e)); }
  }
  async function dispute(e: FormEvent<HTMLFormElement>, id: string) {
    e.preventDefault(); setError(''); setNote('');
    const reason = String(new FormData(e.currentTarget).get('reason') ?? '');
    try {
      const res = await api<any>(`deposit-deductions/${id}/dispute`, {reason});
      router.push(`/tai-khoan/tranh-chap/${res.id}`);
    } catch (err) { setError(friendly(err)); }
  }

  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading"><h1>Đề xuất khấu trừ tiền đặt cọc</h1></header>
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
      {!items && !error && <p role="status">Đang tải…</p>}
      {items?.length === 0 && <p>Không có đề xuất khấu trừ nào.</p>}
      {items?.map((d) => (
        <section key={d.id} className="vehicle-panel">
          <div className="vehicle-heading">
            <div><h2>{d.deductionCode} · {d.vehicleLabel}</h2><p className="booking-code">{d.bookingCode}</p></div>
            <strong>{deductionLabels[d.status] ?? d.status}</strong>
          </div>
          <p>Tiền cọc giữ: {money(d.depositHeldAmount)} · Đề xuất: {money(d.proposedAmount)} · BonBon duyệt: <strong>{money(d.approvedAmount)}</strong></p>
          <p>Lý do: {d.reason}</p>
          {d.disputeDeadlineAt && <p>Hạn khiếu nại (24 giờ): <strong>{dt(d.disputeDeadlineAt)}</strong></p>}
          {d.dispute && <p><Link href={`/tai-khoan/tranh-chap/${d.dispute.id}`}>Xem khiếu nại {d.dispute.disputeCode} ({disputeLabels[d.dispute.status] ?? d.dispute.status})</Link></p>}
          {['APPROVED', 'PARTIALLY_APPROVED'].includes(d.status) && !d.dispute && (
            <div className="vehicle-actions">
              <button type="button" onClick={() => void accept(d.id)}>Đồng ý mức khấu trừ</button>
              <form className="payment-resolve-form" onSubmit={(ev) => void dispute(ev, d.id)}>
                <input name="reason" required minLength={10} maxLength={1000} placeholder="Lý do khiếu nại (tối thiểu 10 ký tự)" />
                <button type="submit">Gửi khiếu nại</button>
              </form>
            </div>
          )}
        </section>
      ))}
    </main>
  );
}

export function DisputeDetailView({id, staffMode}: {id: string; staffMode?: boolean}) {
  const router = useRouter();
  const [item, setItem] = useState<any>();
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const load = useCallback(async () => {
    setItem(await api<any>(`disputes/${id}`));
  }, [id]);
  useEffect(() => {
    void load().catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [load, router]);

  async function resolve(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError(''); setNote('');
    const fd = new FormData(e.currentTarget);
    try {
      await api(`staff/disputes/${id}/resolve`, {
        resolutionAmount: String(fd.get('resolutionAmount')),
        resolutionNote: String(fd.get('resolutionNote')),
      });
      setNote('Đã giải quyết khiếu nại và tạo yêu cầu hoàn tiền phần cọc còn lại (nếu có).');
      await load();
    } catch (err) { setError(friendly(err)); }
  }

  if (!item) return <main className="vehicle-shell"><h1>Chi tiết khiếu nại</h1>{error ? <p role="alert">{error}</p> : <p role="status">Đang tải…</p>}</main>;
  return (
    <main className="vehicle-shell">
      <Link href={staffMode ? '/staff/tranh-chap' : '/tai-khoan/khau-tru-tien-coc'}>Quay lại</Link>
      <header className="vehicle-heading">
        <div><h1>{item.disputeCode}</h1><p className="booking-code">{item.bookingCode} · Cấp {item.escalationLevel} · SLA đến {dt(item.currentSlaDueAt)}</p></div>
        <strong>{disputeLabels[item.status] ?? item.status}</strong>
      </header>
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
      <section className="vehicle-panel">
        <p>Tiền cọc giữ: {money(item.deduction?.depositHeldAmount)} · Mức BonBon duyệt trước đó: {money(item.deduction?.approvedAmount)}</p>
        <p>Lý do khiếu nại: {item.reason}</p>
        {item.resolutionAmount !== null && <p>Chốt khấu trừ cuối cùng: <strong>{money(item.resolutionAmount)}</strong> — {item.resolutionNote}</p>}
      </section>
      {staffMode && !['RESOLVED', 'CLOSED'].includes(item.status) && (
        <section className="vehicle-panel">
          <h2>Giải quyết khiếu nại</h2>
          <form onSubmit={(ev) => void resolve(ev)}>
            <label>Số tiền khấu trừ cuối cùng (VND)<input name="resolutionAmount" required pattern="\d+" defaultValue="0" /></label>
            <label>Ghi chú quyết định<input name="resolutionNote" required minLength={8} maxLength={500} /></label>
            <button type="submit">Chốt giải quyết tranh chấp</button>
          </form>
        </section>
      )}
      <section className="vehicle-panel">
        <h2>Lịch sử &amp; Escalation</h2>
        <ul className="policy-list">
          {item.events?.map((ev: any) => <li key={ev.id}><strong>{ev.action}</strong> ({ev.toStatus}) · {dt(ev.createdAt)} {ev.reason && <p>{ev.reason}</p>}</li>)}
        </ul>
      </section>
    </main>
  );
}

export function ProviderDeductionsView() {
  const router = useRouter();
  const [items, setItems] = useState<any[]>();
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [bookingId, setBookingId] = useState('');
  const load = useCallback(async () => setItems((await api<{items: any[]}>('provider/deposit-deductions')).items), []);
  useEffect(() => setBookingId(new URLSearchParams(window.location.search).get('booking') ?? ''), []);
  useEffect(() => {
    void load().catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [load, router]);

  async function propose(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError(''); setNote('');
    const fd = new FormData(e.currentTarget);
    try {
      await api('provider/deposit-deductions', {
        bookingId: String(fd.get('bookingId')),
        proposedAmount: String(fd.get('proposedAmount')),
        reason: String(fd.get('reason')),
      });
      setNote('Đã tạo đề xuất nháp. Hãy đính kèm bằng chứng và gửi cho BonBon.');
      await load();
    } catch (err) { setError(friendly(err)); }
  }
  async function act(path: string, body: object, msg: string) {
    setError(''); setNote('');
    try { await api(path, body); setNote(msg); await load(); }
    catch (err) { setError(friendly(err)); }
  }
  function attach(e: FormEvent<HTMLFormElement>, id: string) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    const body = new FormData();
    for (const key of ['kind', 'label', 'file']) body.append(key, values.get(key)!); // the file goes last
    void act(`deposit-deductions/${id}/evidence`, body, 'Đã lưu bằng chứng.');
  }

  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading"><h1>Đề xuất khấu trừ tiền đặt cọc (Nhà cung cấp)</h1></header>
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
      <section className="vehicle-panel">
        <h2>Tạo đề xuất mới</h2>
        <p className="catalog-muted">Nhà cung cấp không được tự ý trừ tiền cọc. Đề xuất phải có bằng chứng và chờ BonBon quyết định độc lập.</p>
        <form onSubmit={(ev) => void propose(ev)}>
          <label>Booking ID<input name="bookingId" required placeholder="UUID" value={bookingId} onChange={(ev) => setBookingId(ev.target.value.trim())} /></label>
          <label>Số tiền đề xuất (VND)<input name="proposedAmount" required pattern="[1-9]\d*" /></label>
          <label>Lý do<input name="reason" required minLength={5} maxLength={500} /></label>
          <button type="submit">Tạo đề xuất nháp</button>
        </form>
      </section>
      <ul className="booking-list">
        {items?.map((d) => (
          <li key={d.id}>
            <div><strong>{d.deductionCode}</strong> · {d.bookingCode}<p>{d.reason}</p>
              {d.status === 'DRAFT' && <>
                <p>Bằng chứng đã đính kèm: {d.evidence?.length ?? 0}</p>
                <form className="payment-resolve-form" onSubmit={(ev) => attach(ev, d.id)}>
                  <select name="kind" aria-label="Loại bằng chứng" defaultValue="DAMAGE_PHOTO">
                    <option value="DAMAGE_PHOTO">Ảnh hư hỏng</option>
                    <option value="BEFORE_HANDOVER_PHOTO">Ảnh trước bàn giao</option>
                    <option value="AFTER_RETURN_PHOTO">Ảnh sau khi trả xe</option>
                    <option value="HANDOVER_MINUTES">Biên bản bàn giao</option>
                    <option value="INSPECTION_NOTE">Biên bản kiểm tra</option>
                  </select>
                  <input name="label" aria-label="Tên bằng chứng" required minLength={3} maxLength={120} placeholder="Tên bằng chứng" />
                  <input name="file" aria-label="Tệp bằng chứng" type="file" required accept="image/jpeg,image/png,image/webp,application/pdf" />
                  <button type="submit">Tải bằng chứng</button>
                </form>
                <button type="button" disabled={!d.evidence?.length} onClick={() => void act(`provider/deposit-deductions/${d.id}/submit`, {}, 'Đã gửi đề xuất cho BonBon xem xét.')}>Gửi BonBon xét duyệt</button>
              </>}
            </div>
            <div><strong>{deductionLabels[d.status] ?? d.status}</strong><p>{money(d.proposedAmount)}</p></div>
          </li>
        ))}
      </ul>
    </main>
  );
}

export function StaffDeductionsView() {
  const router = useRouter();
  const [items, setItems] = useState<any[]>();
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const load = useCallback(async () => setItems((await api<{items: any[]}>('staff/deposit-deductions')).items), []);
  useEffect(() => {
    void load().catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [load, router]);

  async function review(e: FormEvent<HTMLFormElement>, id: string) {
    e.preventDefault(); setError(''); setNote('');
    const fd = new FormData(e.currentTarget);
    const decision = String(fd.get('decision'));
    const approvedAmount = String(fd.get('approvedAmount') ?? '').trim();
    try {
      await api(`staff/deposit-deductions/${id}/review`, {
        decision,
        ...(decision === 'PARTIALLY_APPROVE' ? {approvedAmount} : {}),
        reviewNote: String(fd.get('reviewNote')),
      });
      setNote('Đã quyết định và gửi thông báo xác nhận bắt đầu thời hạn 24 giờ cho khách.');
      await load();
    } catch (err) { setError(friendly(err)); }
  }

  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading"><h1>Xét duyệt khấu trừ tiền đặt cọc</h1></header>
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
      {items?.map((d) => (
        <section key={d.id} className="vehicle-panel">
          <div className="vehicle-heading">
            <div><h2>{d.deductionCode} · {d.bookingCode}</h2><p>{d.reason}</p></div>
            <strong>{deductionLabels[d.status] ?? d.status}</strong>
          </div>
          <p>Đề xuất: {money(d.proposedAmount)} / Cọc giữ: {money(d.depositHeldAmount)} · Bằng chứng: {d.evidence?.length ?? 0}</p>
          {['SUBMITTED', 'UNDER_REVIEW'].includes(d.status) && (
            <form className="payment-resolve-form" onSubmit={(ev) => void review(ev, d.id)}>
              <select name="decision" defaultValue="PARTIALLY_APPROVE">
                <option value="APPROVE">Chấp nhận toàn bộ</option>
                <option value="PARTIALLY_APPROVE">Chấp nhận một phần</option>
                <option value="REJECT">Từ chối</option>
              </select>
              <input name="approvedAmount" placeholder="Số tiền duyệt (nếu 1 phần)" />
              <input name="reviewNote" required minLength={5} maxLength={500} placeholder="Lý do quyết định" />
              <button type="submit">Xác nhận quyết định</button>
            </form>
          )}
        </section>
      ))}
    </main>
  );
}

export function StaffDisputesView({icMode}: {icMode?: boolean}) {
  const router = useRouter();
  const [items, setItems] = useState<any[]>();
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const load = useCallback(async () => setItems((await api<{items: any[]}>('staff/disputes')).items), []);
  useEffect(() => {
    void load().catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [load, router]);

  async function addNote(e: FormEvent<HTMLFormElement>, id: string) {
    e.preventDefault(); setError(''); setNote('');
    const fd = new FormData(e.currentTarget);
    try {
      await api(`internal-control/disputes/${id}/notes`, {
        noteType: String(fd.get('noteType')),
        content: String(fd.get('content')),
      });
      setNote('Đã ghi nhận kiến nghị Kiểm soát nội bộ.');
      await load();
    } catch (err) { setError(friendly(err)); }
  }

  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading"><h1>{icMode ? 'Giám sát tranh chấp (Internal Control)' : 'Quản lý tranh chấp khách hàng'}</h1></header>
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
      {items?.length === 0 && <p>Chưa có tranh chấp nào.</p>}
      {items?.map((d) => (
        <section key={d.id} className="vehicle-panel">
          <div className="vehicle-heading">
            <div>
              <h2><Link href={`/staff/tranh-chap/${d.id}`}>{d.disputeCode}</Link> · {d.bookingCode}</h2>
              <p className="booking-code">KH (che): {d.customerIdMasked} · Cấp {d.escalationLevel} · SLA: {dt(d.currentSlaDueAt)}</p>
            </div>
            <strong>{disputeLabels[d.status] ?? d.status}</strong>
          </div>
          <p>{d.reason}</p>
          {icMode && (
            <form className="payment-resolve-form" onSubmit={(ev) => void addNote(ev, d.id)}>
              <select name="noteType" defaultValue="DELAY_CAUSE">
                <option value="DELAY_CAUSE">Ghi nhận nguyên nhân trễ</option>
                <option value="EXPLANATION_REQUEST">Yêu cầu giải trình</option>
                <option value="RECOMMENDATION">Kiến nghị</option>
              </select>
              <input name="content" required minLength={8} maxLength={500} placeholder="Nội dung ghi nhận" />
              <button type="submit">Lưu ghi nhận</button>
            </form>
          )}
        </section>
      ))}
    </main>
  );
}

export function StaffRefundsView({financeMode}: {financeMode?: boolean}) {
  const router = useRouter();
  const [recon, setRecon] = useState<any>();
  const [refunds, setRefunds] = useState<any[]>();
  const [payments, setPayments] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const [r, list] = await Promise.all([
      api<any>('finance/refunds/reconciliation'),
      api<{items: any[]}>('staff/refunds?limit=50'),
    ]);
    setRecon(r);
    setRefunds(list.items);
    if (financeMode) setPayments((await api<{items: any[]}>('staff/payments?status=SUCCEEDED&limit=50', undefined, '/api/payments/')).items);
  }, [financeMode]);
  useEffect(() => {
    void load().catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [load, router]);

  async function action(path: string, body: object, msg: string) {
    setError(''); setNote('');
    try { await api(path, body); setNote(msg); await load(); }
    catch (err) { setError(friendly(err)); }
  }

  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading"><h1>{financeMode ? 'Quản lý & Đối soát Hoàn tiền (Finance)' : 'Danh sách hoàn tiền'}</h1></header>
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
      {recon && (
        <section className="payment-kpis">
          <div className="vehicle-panel"><span>Chờ duyệt</span><strong>{recon.summary.pendingReview}</strong></div>
          <div className="vehicle-panel"><span>Đã duyệt</span><strong>{recon.summary.approved}</strong></div>
          <div className="vehicle-panel"><span>Cần đối soát</span><strong>{recon.summary.requiresReconciliation}</strong></div>
          <div className="vehicle-panel"><span>Thành công</span><strong>{recon.summary.succeeded}</strong></div>
          <div className="vehicle-panel"><span>Thất bại</span><strong>{recon.summary.failed}</strong></div>
        </section>
      )}
      {financeMode && (
        <section className="vehicle-panel">
          <h2>Tạo yêu cầu hoàn tiền</h2>
          <p className="catalog-muted">Yêu cầu mới ở trạng thái chờ duyệt. Tổng hoàn không vượt quá số tiền đã thu.</p>
          <form className="payment-resolve-form" onSubmit={(ev) => {
            ev.preventDefault();
            void action('finance/refunds', Object.fromEntries(new FormData(ev.currentTarget)), 'Đã tạo yêu cầu hoàn tiền.');
          }}>
            <select name="paymentId" aria-label="Khoản thanh toán" required defaultValue="">
              <option value="" disabled>Chọn khoản đã thu</option>
              {payments.map((p) => <option key={p.id} value={p.id}>{p.bookingCode} · {p.paymentCode} · {money(p.paidAmount)}</option>)}
            </select>
            <select name="refundType" aria-label="Loại hoàn tiền" defaultValue="DEPOSIT_REFUND">
              <option value="DEPOSIT_REFUND">Hoàn tiền đặt cọc</option>
              <option value="RENTAL_FEE_REFUND">Hoàn tiền thuê</option>
              <option value="POST_COMPLETION_REFUND">Hoàn sau khi hoàn thành chuyến</option>
            </select>
            <input name="amount" aria-label="Số tiền hoàn (VND)" required pattern="[1-9][0-9]*" inputMode="numeric" placeholder="Số tiền hoàn (VND)" />
            <input name="reason" aria-label="Lý do hoàn tiền" required minLength={5} maxLength={500} placeholder="Lý do hoàn tiền" />
            <button type="submit">Tạo yêu cầu</button>
          </form>
        </section>
      )}
      <section className="vehicle-panel">
        <h2>Yêu cầu hoàn tiền</h2>
        {!refunds?.length ? <p>Chưa có yêu cầu hoàn tiền.</p> : (
          <ul className="policy-list">
            {refunds.map((r) => (
              <li key={r.id}>
                <strong>{r.refundCode} · {money(r.amount)} · {refundLabels[r.status] ?? r.status}</strong>
                <p className="booking-code">{r.bookingCode} · {r.paymentCode} · {r.refundType}</p>
                <p>{r.reason}</p>
                {financeMode && r.status === 'PENDING_REVIEW' && (
                  <div className="vehicle-actions">
                    <button type="button" onClick={() => void action(`finance/refunds/${r.id}/review`, {action: 'APPROVE', note: 'Duyệt hoàn tiền từ console Finance'}, 'Đã duyệt hoàn tiền.')}>Duyệt</button>
                    <button type="button" onClick={() => void action(`finance/refunds/${r.id}/review`, {action: 'REJECT', note: 'Từ chối từ console Finance'}, 'Đã từ chối hoàn tiền.')}>Từ chối</button>
                  </div>
                )}
                {financeMode && r.status === 'APPROVED' && (
                  <div className="vehicle-actions">
                    <button type="submit" onClick={() => void action(`finance/refunds/${r.id}/execute`, {scenario: 'SUCCEED'}, 'Đã thực hiện hoàn tiền qua Mock Gateway.')}>Thực hiện hoàn tiền (Mock)</button>
                  </div>
                )}
                {financeMode && r.status === 'REQUIRES_RECONCILIATION' && (
                  <form className="payment-resolve-form" onSubmit={(ev) => {
                    ev.preventDefault();
                    const fd = new FormData(ev.currentTarget);
                    const gatewayReference = String(fd.get('gatewayReference')).trim();
                    void action(`finance/refunds/${r.id}/reconcile`, {resolution: fd.get('resolution'), reason: fd.get('reason'), ...(gatewayReference ? {gatewayReference} : {})}, 'Đã ghi kết quả đối soát.');
                  }}>
                    <select name="resolution" aria-label="Kết quả đối soát" defaultValue="MARK_FAILED">
                      <option value="MARK_FAILED">Xác nhận tiền chưa chuyển</option>
                      <option value="MARK_SUCCEEDED">Xác nhận tiền đã chuyển</option>
                    </select>
                    <input name="gatewayReference" aria-label="Mã giao dịch cổng" placeholder="Mã giao dịch (khi đã chuyển)" />
                    <input name="reason" aria-label="Căn cứ đối soát" required minLength={8} maxLength={500} placeholder="Căn cứ đối soát" />
                    <button type="submit">Ghi kết quả đối soát</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

export function InternalControlSlaView() {
  const router = useRouter();
  const [summary, setSummary] = useState<any>();
  const [error, setError] = useState('');
  useEffect(() => {
    void api<any>('internal-control/sla')
      .then(setSummary)
      .catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [router]);
  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading"><h1>Giám sát SLA tranh chấp (Internal Control)</h1></header>
      {error && <p role="alert">{error}</p>}
      {summary && (
        <section className="payment-kpis">
          <div className="vehicle-panel"><span>Cấp 1 (48h)</span><strong>{summary.level1}</strong></div>
          <div className="vehicle-panel"><span>Cấp 2 (+24h)</span><strong>{summary.level2}</strong></div>
          <div className="vehicle-panel"><span>Cấp 3 (+24h)</span><strong>{summary.level3}</strong></div>
          <div className="vehicle-panel"><span>Quá hạn nghiêm trọng</span><strong>{summary.seriouslyOverdue}</strong></div>
          <div className="vehicle-panel"><span>Email lỗi/retry</span><strong>{summary.failedOrRetryingEmails}</strong></div>
        </section>
      )}
      <p><Link href="/internal-control/tranh-chap">Xem danh sách tranh chấp &amp; ghi nhận giải trình</Link></p>
    </main>
  );
}
