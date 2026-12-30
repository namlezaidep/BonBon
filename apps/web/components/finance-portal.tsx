'use client';

import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {loadSession} from '@/lib/auth-browser';

const money = (v: string | null | undefined) =>
  v === null || v === undefined ? '0 ₫' : BigInt(v).toLocaleString('vi-VN') + ' ₫';

const dt = (v: string | null | undefined) =>
  v
    ? new Intl.DateTimeFormat('vi-VN', {timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short'}).format(new Date(v))
    : '—';

const payoutLabels: Record<string, string> = {
  WAITING_FOR_COMPLETION: 'Chờ hoàn thành chuyến',
  PENDING_RECONCILIATION: 'Chờ đối soát',
  READY: 'Sẵn sàng giải ngân',
  PROCESSING: 'Đang chuyển tiền',
  SUCCEEDED: 'Đã giải ngân',
  FAILED: 'Thất bại',
  UNKNOWN: 'Chưa xác định kết quả',
  MANUAL_REVIEW_REQUIRED: 'Cần Finance xem xét',
  ON_HOLD: 'Đang tạm giữ',
  CANCELLED: 'Đã hủy',
};

const bankStatusLabels: Record<string, string> = {
  PENDING: 'Chờ xác minh',
  VERIFIED: 'Đã xác minh',
  REJECTED: 'Bị từ chối',
  SUSPENDED: 'Đã tạm khóa',
};

async function api<T>(path: string, body?: object, method: 'GET' | 'POST' | 'PUT' = body ? 'POST' : 'GET'): Promise<T> {
  const init: RequestInit = {
    cache: 'no-store',
    method,
    ...(body ? {headers: {'Content-Type': 'application/json', 'X-BonBon-Action': '1'}, body: JSON.stringify(body)} : {}),
  };
  let res = await fetch('/api/finance/' + path, init);
  if (res.status === 401 && (await loadSession()).ok) res = await fetch('/api/finance/' + path, init);
  if (!res.ok) throw new Error(String(res.status));
  return res.json() as Promise<T>;
}

function friendly(err: unknown) {
  switch (err instanceof Error ? err.message : '') {
    case '403':
      return 'Tài khoản không có quyền thực hiện thao tác này.';
    case '404':
      return 'Không tìm thấy dữ liệu trong phạm vi quyền.';
    case '409':
      return 'Trạng thái hồ sơ, policy phí hoặc tài khoản ngân hàng chưa đủ điều kiện.';
    default:
      return 'Chưa xử lý được yêu cầu. Hãy thử lại.';
  }
}

export function ProviderFinanceView() {
  const router = useRouter();
  const [data, setData] = useState<any>();
  const [error, setError] = useState('');
  useEffect(() => {
    void api<any>('provider/finance')
      .then(setData)
      .catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [router]);

  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading">
        <h1>Tài chính nhà cung cấp</h1>
        <Link href="/nha-cung-cap/tai-khoan-ngan-hang">Tài khoản ngân hàng</Link>
      </header>
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <section className="payment-kpis">
            <div className="vehicle-panel"><span>Đã giải ngân</span><strong>{money(data.totalPaidOut)}</strong></div>
            <div className="vehicle-panel"><span>Dự kiến chờ trả</span><strong>{money(data.pendingExpected)}</strong></div>
            <div className="vehicle-panel"><span>Phí nền tảng đã ghi nhận</span><strong>{money(data.totalPlatformFees)}</strong></div>
          </section>
          <section className="vehicle-panel">
            <h2>Lịch sử giải ngân (Payout)</h2>
            {!data.payouts?.length ? <p>Chưa có lệnh giải ngân nào.</p> : (
              <ul className="booking-list">
                {data.payouts.map((p: any) => (
                  <li key={p.id}>
                    <div><strong>{p.payoutCode}</strong> · {p.bookingCode}<p className="booking-code">Thuê: {money(p.eligibleRentalAmount)} · Phí: {money(p.platformFeeAmount)}</p></div>
                    <div><strong>{payoutLabels[p.status] ?? p.status}</strong><p>{money(p.netAmount)}</p></div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}

export function ProviderBankAccountsView() {
  const router = useRouter();
  const [items, setItems] = useState<any[]>();
  const [providerIds, setProviderIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const [banks, summary] = await Promise.all([
      api<{items: any[]}>('provider/bank-accounts'),
      api<{providerIds: string[]}>('provider/finance'),
    ]);
    setItems(banks.items);
    setProviderIds(summary.providerIds ?? []);
  }, []);
  useEffect(() => {
    void load().catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [load, router]);

  async function addBank(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setNote('');
    const fd = new FormData(e.currentTarget);
    try {
      await api('provider/bank-accounts', {
        providerId: String(fd.get('providerId')),
        bankName: String(fd.get('bankName')),
        bankCode: String(fd.get('bankCode')),
        accountNumber: String(fd.get('accountNumber')),
        accountHolder: String(fd.get('accountHolder')),
        isPrimary: fd.get('isPrimary') === 'on',
      });
      setNote('Đã lưu tài khoản ngân hàng (chờ Finance xác minh trước khi giải ngân).');
      await load();
    } catch (err) {
      setError(friendly(err));
    }
  }

  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading">
        <h1>Tài khoản ngân hàng nhận tiền</h1>
        <Link href="/nha-cung-cap/tai-chinh">Về tài chính</Link>
      </header>
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
      <section className="vehicle-panel">
        <h2>Thêm tài khoản ngân hàng</h2>
        <form onSubmit={(ev) => void addBank(ev)}>
          <div className="vehicle-fields">
            <label>Provider ID<input name="providerId" required defaultValue={providerIds[0] ?? ''} placeholder="UUID" /></label>
            <label>Ngân hàng<input name="bankName" required placeholder="Vietcombank" /></label>
            <label>Mã ngân hàng<input name="bankCode" required placeholder="VCB" /></label>
            <label>Số tài khoản<input name="accountNumber" required pattern="[0-9]{6,24}" /></label>
            <label>Chủ tài khoản<input name="accountHolder" required placeholder="NGUYEN VAN A" /></label>
          </div>
          <label><input type="checkbox" name="isPrimary" defaultChecked /> Đặt làm tài khoản chính</label>
          <button type="submit">Lưu tài khoản</button>
        </form>
      </section>
      <section className="vehicle-panel">
        <h2>Danh sách tài khoản</h2>
        {!items?.length ? <p>Chưa có tài khoản ngân hàng.</p> : (
          <ul className="booking-list">
            {items.map((a) => (
              <li key={a.id}>
                <div><strong>{a.bankName} ({a.bankCode})</strong><p className="booking-code">{a.accountNumberMasked} · {a.accountHolder}</p></div>
                <div><strong>{bankStatusLabels[a.verificationStatus] ?? a.verificationStatus}</strong><p>{a.isPrimary ? 'Tài khoản chính' : ''}</p></div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

export function FinancePlatformFeesView() {
  const router = useRouter();
  const [items, setItems] = useState<any[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    void api<{items: any[]}>('finance/platform-fees')
      .then((d) => setItems(d.items))
      .catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [router]);
  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading"><h1>Phí nền tảng đã ghi nhận</h1></header>
      {error && <p role="alert">{error}</p>}
      {items?.length === 0 && <p>Chưa có bản ghi phí nền tảng (chỉ ghi nhận khi chuyến thuê COMPLETED).</p>}
      <ul className="booking-list">
        {items?.map((s) => (
          <li key={s.id}>
            <div><strong>{s.bookingCode}</strong> ({s.providerType})<p className="booking-code">Policy {s.policyCode} v{s.policyVersion} · {s.feeRateBps} bps</p></div>
            <div><strong>{money(s.feeAmount)}</strong><p>Cơ sở thuê: {money(s.netEligibleRentalAmount)}</p></div>
          </li>
        ))}
      </ul>
    </main>
  );
}

export function FinancePayoutsView() {
  const router = useRouter();
  const [payouts, setPayouts] = useState<any[]>();
  const [banks, setBanks] = useState<any[]>();
  const [waiting, setWaiting] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const [p, b, fees] = await Promise.all([
      api<{items: any[]}>('finance/provider-payouts'),
      api<{items: any[]}>('finance/bank-accounts'),
      api<{items: any[]}>('finance/platform-fees'),
    ]);
    setPayouts(p.items);
    setBanks(b.items);
    const prepared = new Set(p.items.filter((x) => x.status !== 'CANCELLED').map((x) => x.bookingId));
    setWaiting(fees.items.filter((x) => !prepared.has(x.bookingId)));
  }, []);
  useEffect(() => {
    void load().catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [load, router]);

  async function verifyBank(id: string) {
    setError(''); setNote('');
    try {
      await api(`finance/bank-accounts/${id}/verify`, {decision: 'VERIFY', note: 'Xác minh tài khoản ngân hàng từ console Finance'});
      setNote('Đã xác minh tài khoản ngân hàng.');
      await load();
    } catch (e) { setError(friendly(e)); }
  }
  async function prepare(bookingId: string) {
    setError(''); setNote('');
    try {
      const payout = await api<any>('finance/provider-payouts/prepare', {bookingId});
      setNote(`${payout.payoutCode}: ${payoutLabels[payout.status] ?? payout.status}`);
      await load();
    } catch (e) { setError(friendly(e)); }
  }

  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading"><h1>Giải ngân nhà cung cấp (Finance)</h1></header>
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
      <section className="vehicle-panel">
        <h2>Tài khoản ngân hàng chờ xác minh</h2>
        {!banks?.length ? <p>Chưa có tài khoản.</p> : (
          <ul className="booking-list">
            {banks.map((b) => (
              <li key={b.id}>
                <div><strong>{b.bankName} ({b.bankCode})</strong><p className="booking-code">{b.accountNumberMasked} · {b.accountHolder}</p></div>
                <div>
                  <strong>{bankStatusLabels[b.verificationStatus] ?? b.verificationStatus}</strong>
                  {b.verificationStatus === 'PENDING' && (
                    <button type="button" onClick={() => void verifyBank(b.id)}>Xác minh</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="vehicle-panel">
        <h2>Chuyến đã hoàn thành, chưa có lệnh giải ngân</h2>
        {!waiting.length ? <p>Không còn chuyến nào.</p> : (
          <ul className="booking-list">
            {waiting.map((w) => (
              <li key={w.id}>
                <div><strong>{w.bookingCode}</strong><p className="booking-code">Thuê: {money(w.netEligibleRentalAmount)} · Phí: {money(w.feeAmount)}</p></div>
                <div><button type="button" onClick={() => void prepare(w.bookingId)}>Chuẩn bị giải ngân</button></div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="vehicle-panel">
        <h2>Lệnh giải ngân</h2>
        {!payouts?.length ? <p>Chưa có lệnh giải ngân nào.</p> : (
          <ul className="booking-list">
            {payouts.map((p) => (
              <li key={p.id}>
                <div><Link href={`/finance/provider-payouts/${p.id}`}>{p.payoutCode}</Link> · {p.bookingCode}<p className="booking-code">{p.holdReason ?? 'Đủ điều kiện'}</p></div>
                <div><strong>{payoutLabels[p.status] ?? p.status}</strong><p>{money(p.netAmount)}</p>
                  {['WAITING_FOR_COMPLETION', 'PENDING_RECONCILIATION', 'ON_HOLD'].includes(p.status) && (
                    <button type="button" onClick={() => void prepare(p.bookingId)}>Kiểm tra lại điều kiện</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

export function FinancePayoutDetailView({id}: {id: string}) {
  const router = useRouter();
  const [item, setItem] = useState<any>();
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const load = useCallback(async () => setItem(await api<any>(`finance/provider-payouts/${id}`)), [id]);
  useEffect(() => {
    void load().catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [load, router]);

  async function run(path: string, body: object, msg: string) {
    setError(''); setNote('');
    try { await api(path, body); setNote(msg); await load(); }
    catch (e) { setError(friendly(e)); }
  }

  if (!item) return <main className="vehicle-shell"><h1>Chi tiết giải ngân</h1>{error ? <p role="alert">{error}</p> : <p role="status">Đang tải…</p>}</main>;
  return (
    <main className="vehicle-shell">
      <Link href="/finance/provider-payouts">Về danh sách payout</Link>
      <header className="vehicle-heading">
        <div><h1>{item.payoutCode}</h1><p className="booking-code">{item.bookingCode} · {item.vehicleLabel}</p></div>
        <strong>{payoutLabels[item.status] ?? item.status}</strong>
      </header>
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
      <section className="vehicle-panel">
        <p>Tiền thuê đủ điều kiện: {money(item.eligibleRentalAmount)} · Phí nền tảng: {money(item.platformFeeAmount)} · Điều chỉnh: {money(item.adjustmentAmount)}</p>
        <p>Thực trả nhà cung cấp: <strong>{money(item.netAmount)}</strong> (BonBon chịu phí chuyển khoản: {money(item.bankTransferFeeBorneByBonbon)})</p>
        {item.status === 'READY' && (
          <div className="vehicle-actions">
            <button type="submit" onClick={() => void run(`finance/provider-payouts/${id}/execute`, {scenario: 'SUCCEED'}, 'Đã giải ngân qua Mock Gateway.')}>Thực hiện giải ngân (Mock)</button>
            <button type="button" onClick={() => void run(`finance/provider-payouts/${id}/execute`, {scenario: 'FAIL'}, 'Mô phỏng thất bại.')}>Mô phỏng thất bại</button>
          </div>
        )}
        {item.status === 'FAILED' && (
          <button type="submit" onClick={() => void run(`finance/provider-payouts/${id}/retry`, {scenario: 'SUCCEED'}, 'Đã retry giải ngân.')}>Retry giải ngân</button>
        )}
        {['UNKNOWN', 'MANUAL_REVIEW_REQUIRED'].includes(item.status) && (
          <form className="payment-resolve-form" onSubmit={(ev) => {
            ev.preventDefault();
            const fd = new FormData(ev.currentTarget);
            const externalReference = String(fd.get('externalReference')).trim();
            void run(`finance/provider-payouts/${id}/reconcile`, {resolution: fd.get('resolution'), reason: fd.get('reason'), evidenceRef: fd.get('evidenceRef'),
              ...(externalReference ? {externalReference} : {})}, 'Đã ghi kết quả đối soát.');
          }}>
            <select name="resolution" aria-label="Kết quả đối soát" defaultValue="MARK_FAILED">
              <option value="MARK_FAILED">Xác nhận tiền chưa chuyển</option>
              <option value="MARK_SUCCEEDED">Xác nhận tiền đã chuyển</option>
            </select>
            <input name="externalReference" aria-label="Mã giao dịch ngân hàng" placeholder="Mã giao dịch (khi đã chuyển)" />
            <input name="reason" aria-label="Căn cứ đối soát" required minLength={8} maxLength={300} placeholder="Căn cứ đối soát" />
            <input name="evidenceRef" aria-label="Mã chứng từ" required minLength={3} maxLength={120} placeholder="Mã chứng từ, sao kê" />
            <button type="submit">Ghi kết quả đối soát</button>
          </form>
        )}
      </section>
      <section className="vehicle-panel">
        <h2>Lịch sử sự kiện</h2>
        <ul className="policy-list">
          {item.events?.map((ev: any) => <li key={ev.id}><strong>{ev.action}</strong> ({ev.toStatus}) · {dt(ev.createdAt)} {ev.reason && <p>{ev.reason}</p>}</li>)}
        </ul>
      </section>
    </main>
  );
}

export function FinanceLedgerView({icMode}: {icMode?: boolean}) {
  const router = useRouter();
  const [data, setData] = useState<any>();
  const [error, setError] = useState('');
  useEffect(() => {
    void api<any>('finance/ledger')
      .then(setData)
      .catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [router]);
  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading"><h1>{icMode ? 'Kiểm toán tài chính (Internal Control)' : 'Sổ cái tài chính (Finance Ledger)'}</h1></header>
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <section className="vehicle-panel">
            <h2>Số dư tài khoản</h2>
            <ul className="policy-list">
              {data.accounts?.map((a: any) => (
                <li key={a.code}><strong>{a.code}</strong> · {a.name} ({a.category}) — Số dư: <strong>{money(a.balance)}</strong></li>
              ))}
            </ul>
          </section>
          <section className="vehicle-panel">
            <h2>Bút toán gần đây</h2>
            {!data.transactions?.length ? <p>Chưa có bút toán.</p> : (
              <ul className="policy-list">
                {data.transactions.map((t: any) => (
                  <li key={t.id}>
                    <strong>{t.description}</strong> · {t.sourceType} · {dt(t.postedAt)}
                    <p className="booking-code">{t.entries.map((e: any) => `${e.direction} ${e.accountCode}: ${money(e.amount)}`).join(' | ')}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}

export function FinanceReconciliationView() {
  const router = useRouter();
  const [items, setItems] = useState<any[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    void api<{items: any[]}>('finance/reconciliation')
      .then((d) => setItems(d.items))
      .catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [router]);
  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading"><h1>Đối soát tài chính</h1></header>
      {error && <p role="alert">{error}</p>}
      {items?.length === 0 && <p>Chưa có lô đối soát nào.</p>}
      <ul className="policy-list">
        {items?.map((b) => (
          <li key={b.id}><strong>{b.batchCode}</strong> · {b.kind} · {b.status} ({b.matchedItems}/{b.totalItems} khớp)</li>
        ))}
      </ul>
    </main>
  );
}

export function AdminFeePoliciesView() {
  const router = useRouter();
  const [items, setItems] = useState<any[]>();
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const load = useCallback(async () => setItems((await api<{items: any[]}>('admin/platform-fee-policies')).items), []);
  useEffect(() => {
    void load().catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [load, router]);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError(''); setNote('');
    const fd = new FormData(e.currentTarget);
    try {
      await api('admin/platform-fee-policies', {
        code: String(fd.get('code')),
        feeRateBps: Number(fd.get('feeRateBps')),
        description: String(fd.get('description')),
      });
      setNote('Đã tạo bản nháp policy (OWNER_APPROVAL_REQUIRED).');
      await load();
    } catch (err) { setError(friendly(err)); }
  }

  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading"><h1>Chính sách phí nền tảng (C2C &amp; B2C đồng nhất)</h1></header>
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
      <section className="vehicle-panel">
        <p className="catalog-muted">Tỷ lệ phí chưa được chủ dự án phê duyệt trên production. Không tự đặt tỷ lệ mặc định.</p>
        <form onSubmit={(ev) => void create(ev)}>
          <div className="vehicle-fields">
            <label>Mã policy<input name="code" required defaultValue="BONBON_FEE" /></label>
            <label>Tỷ lệ (bps, 100 = 1%)<input name="feeRateBps" type="number" min={0} max={10000} required /></label>
            <label>Mô tả<input name="description" required minLength={10} /></label>
          </div>
          <button type="submit">Tạo bản nháp</button>
        </form>
      </section>
      <ul className="policy-list">
        {items?.map((p) => (
          <li key={p.id}><strong>{p.code} v{p.version}</strong> · {p.feeRateBps} bps · {p.status} ({p.approvalStatus})</li>
        ))}
      </ul>
    </main>
  );
}

export function AdminFinancialOverviewView() {
  const router = useRouter();
  const [data, setData] = useState<any>();
  const [error, setError] = useState('');
  useEffect(() => {
    void api<any>('admin/financial-overview')
      .then(setData)
      .catch((e) => (e.message === '401' ? router.replace('/dang-nhap') : setError(friendly(e))));
  }, [router]);
  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading"><h1>Tổng quan tài chính</h1></header>
      {error && <p role="alert">{error}</p>}
      {data && (
        <section className="payment-kpis">
          <div className="vehicle-panel"><span>Thanh toán đã thu</span><strong>{money(data.collectedPayments)}</strong></div>
          <div className="vehicle-panel"><span>Tiền cọc giữ hộ (không phải doanh thu)</span><strong>{money(data.depositsHeldNotRevenue)}</strong></div>
          <div className="vehicle-panel"><span>Phí nền tảng đã ghi nhận</span><strong>{money(data.recognizedPlatformFees)}</strong></div>
        </section>
      )}
    </main>
  );
}
