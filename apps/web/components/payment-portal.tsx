'use client';

import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {loadSession} from '@/lib/auth-browser';

const paymentStatusLabels: Record<string, string> = {
  CREATED: 'Đã khởi tạo',
  PENDING: 'Đang chờ thanh toán',
  PROCESSING: 'Đang xử lý',
  SUCCEEDED: 'Thanh toán thành công',
  FAILED: 'Thanh toán thất bại',
  EXPIRED: 'Đã hết hạn',
  PARTIALLY_PAID: 'Thanh toán một phần — cần đối soát',
  REQUIRES_RECONCILIATION: 'Chưa xác định kết quả — đang đối soát',
  REFUND_REQUIRED: 'Cần bộ phận tài chính xử lý hoàn tiền',
};

const allocationLabels: Record<string, string> = {
  RENTAL_FEE: 'Tiền thuê xe',
  DEPOSIT: 'Tiền đặt cọc (BonBon giữ hộ)',
};

const bookingStatusLabels: Record<string, string> = {
  REQUESTED: 'Chờ nhà cung cấp duyệt',
  APPROVED_AWAITING_PAYMENT: 'Chờ thanh toán',
  REJECTED: 'Bị từ chối',
  CANCELLED: 'Đã hủy',
  EXPIRED: 'Đã hết hạn thanh toán',
  CONFIRMED: 'Đã xác nhận',
  IN_PROGRESS: 'Đang thuê',
  RETURN_PENDING_INSPECTION: 'Đã trả xe, chờ kiểm tra',
  COMPLETED: 'Đã hoàn tất',
};

const exceptionLabels: Record<string, string> = {
  LATE_PAYMENT_AFTER_EXPIRY: 'Thanh toán đến sau khi hết hạn',
  PARTIAL_PAYMENT: 'Thanh toán một phần',
  AMOUNT_MISMATCH: 'Sai số tiền',
  CURRENCY_MISMATCH: 'Sai đơn vị tiền tệ',
  MERCHANT_MISMATCH: 'Sai mã merchant',
  DUPLICATE_TRANSACTION: 'Giao dịch trùng lặp',
  UNKNOWN_OUTCOME: 'Chưa xác định kết quả',
  MISSING_CALLBACK: 'Thiếu callback',
  INVALID_SIGNATURE: 'Chữ ký không hợp lệ',
  OVERPAYMENT: 'Thu thừa tiền',
  SCHEDULE_CONFLICT_ON_PAYMENT: 'Xung đột trạng thái booking',
};

const money = (value: string | null | undefined) =>
  value === null || value === undefined ? 'Chưa có cấu hình' : BigInt(value).toLocaleString('vi-VN') + ' ₫';

const dateTime = (value: string | null | undefined) =>
  value
    ? new Intl.DateTimeFormat('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    : '—';

async function paymentApi<T>(path: string, body?: object): Promise<T> {
  const init: RequestInit = {
    cache: 'no-store',
    ...(body
      ? {
          method: 'POST',
          headers: {'Content-Type': 'application/json', 'X-BonBon-Action': '1'},
          body: JSON.stringify(body),
        }
      : {}),
  };
  let response = await fetch('/api/payments/' + path, init);
  if (response.status === 401 && (await loadSession()).ok) {
    response = await fetch('/api/payments/' + path, init);
  }
  if (!response.ok) throw new Error(String(response.status));
  return response.json() as Promise<T>;
}

function friendlyError(error: unknown) {
  switch (error instanceof Error ? error.message : '') {
    case '403':
      return 'Tài khoản không có quyền thực hiện thao tác này.';
    case '404':
      return 'Không tìm thấy giao dịch trong phạm vi của bạn.';
    case '409':
      return 'Trạng thái booking, thời hạn thanh toán hoặc chính sách tiền cọc không cho phép thao tác này.';
    case '503':
      return 'Cổng thanh toán hiện chưa được cấu hình.';
    default:
      return 'Chưa xử lý được yêu cầu thanh toán. Hãy thử lại.';
  }
}

type Allocation = {
  componentType: string;
  expectedAmount: string;
  paidAmount: string;
  status: string;
  paidAt?: string | null;
};

type PaymentRecord = {
  id: string;
  paymentCode: string;
  bookingId?: string;
  bookingCode?: string;
  bookingStatus?: string;
  vehicleLabel?: string;
  gateway: string;
  status: string;
  currency: string;
  totalAmount: string;
  paidAmount: string;
  expiresAt: string;
  paidAt: string | null;
  expiredAt?: string | null;
  createdAt?: string;
  serverNow?: string;
  allocations: Allocation[];
  attempts?: {
    id: string;
    attemptNumber: number;
    gatewayOrderId: string;
    status: string;
    responseCode: string | null;
    createdAt: string;
    completedAt: string | null;
  }[];
};

type BookingPaymentsPayload = {
  bookingId: string;
  bookingCode: string;
  bookingStatus: string;
  vehicleLabel: string;
  paymentExpiresAt: string | null;
  serverNow: string;
  currency: string;
  rentAmount: string;
  depositAmount: string | null;
  totalAmount: string | null;
  depositStatus: 'APPROVED' | 'OWNER_APPROVAL_REQUIRED';
  checkoutAllowed: boolean;
  blockReason: string | null;
  availableGateways: {
    mockEnabled: boolean;
    vnpayConfigured: boolean;
    vnpayStatus: {environment: string; productionEnabled: boolean};
  };
  payments: PaymentRecord[];
};

const blockMessages: Record<string, string> = {
  OWNER_APPROVAL_REQUIRED:
    'Chưa có mức tiền đặt cọc được chủ dự án phê duyệt trong snapshot booking. Thanh toán bị khóa cho đến khi có cấu hình hợp lệ.',
  BOOKING_NOT_AWAITING_PAYMENT: 'Booking hiện không ở trạng thái chờ thanh toán.',
  PAYMENT_DEADLINE_EXPIRED: 'Đã quá thời hạn thanh toán 30 phút. Lịch giữ xe đã hết hiệu lực.',
  RESERVATION_NOT_ACTIVE: 'Lịch giữ xe không còn hiệu lực.',
  PAYMENT_ALREADY_RECORDED: 'Booking đã có giao dịch thanh toán hoặc đang chờ đối soát.',
  DEADLINE_NOT_READY: 'Hệ thống đang xác minh thời hạn thanh toán.',
  PRICE_SNAPSHOT_MISSING: 'Thiếu snapshot giá thuê của booking.',
};

export function PaymentCheckoutView({bookingId}: {bookingId: string}) {
  const router = useRouter();
  const [data, setData] = useState<BookingPaymentsPayload>();
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [gateway, setGateway] = useState<'MOCK' | 'VNPAY'>('MOCK');
  const [elapsed, setElapsed] = useState(0);
  const idempotencyKey = useRef<string | null>(null);

  const load = useCallback(async () => {
    const result = await paymentApi<BookingPaymentsPayload>(`bookings/${bookingId}/payments`);
    setData(result);
    setElapsed(0);
    setError('');
    if (!result.availableGateways.mockEnabled && result.availableGateways.vnpayConfigured) {
      setGateway('VNPAY');
    }
  }, [bookingId]);

  useEffect(() => {
    void load().catch((err) => {
      if (err.message === '401') router.replace('/dang-nhap');
      else setError(friendlyError(err));
    });
  }, [load, router]);

  useEffect(() => {
    if (!data?.paymentExpiresAt || data.bookingStatus !== 'APPROVED_AWAITING_PAYMENT') return;
    const received = Date.now();
    const timer = setInterval(() => setElapsed(Date.now() - received), 1000);
    return () => clearInterval(timer);
  }, [data?.bookingStatus, data?.paymentExpiresAt]);

  async function startCheckout(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setActionError('');
    idempotencyKey.current ??= globalThis.crypto.randomUUID();
    try {
      const result = await paymentApi<{paymentId: string; paymentUrl: string | null}>(
        `bookings/${bookingId}/checkout`,
        {idempotencyKey: idempotencyKey.current, gateway, locale: 'vn'},
      );
      if (result.paymentUrl) {
        const target = new URL(result.paymentUrl, window.location.origin);
        if (target.origin === window.location.origin || target.pathname.startsWith('/thanh-toan/mock/')) {
          router.push(target.pathname + target.search);
        } else {
          window.location.assign(target.toString());
        }
      } else {
        router.push(`/thanh-toan/${result.paymentId}`);
      }
    } catch (err) {
      setActionError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <main className="vehicle-shell">
        <h1>Thanh toán đơn thuê xe</h1>
        {error ? <p role="alert">{error}</p> : <p role="status">Đang tải thông tin thanh toán…</p>}
      </main>
    );
  }

  const remaining = data.paymentExpiresAt
    ? Math.max(0, Math.ceil((+new Date(data.paymentExpiresAt) - +new Date(data.serverNow) - elapsed) / 1000))
    : 0;
  const formattedRemaining =
    String(Math.floor(remaining / 60)).padStart(2, '0') + ':' + String(remaining % 60).padStart(2, '0');

  return (
    <main className="vehicle-shell">
      <Link href={`/yeu-cau-thue/${bookingId}`}>Về chi tiết yêu cầu thuê</Link>
      <header className="vehicle-heading">
        <div>
          <h1>Xác nhận thanh toán</h1>
          <p className="booking-code">
            {data.vehicleLabel} · {data.bookingCode}
          </p>
        </div>
        <strong>{bookingStatusLabels[data.bookingStatus] ?? data.bookingStatus}</strong>
      </header>

      {error && <p role="alert">{error}</p>}
      {actionError && <p role="alert">{actionError}</p>}

      <div className="booking-summary">
        <section className="vehicle-panel">
          <h2>Chi tiết khoản thanh toán (Snapshot cố định)</h2>
          <dl className="payment-breakdown">
            <div>
              <dt>Tiền thuê xe</dt>
              <dd>{money(data.rentAmount)}</dd>
            </div>
            <div>
              <dt>Tiền đặt cọc (BonBon giữ hộ, không phải doanh thu)</dt>
              <dd>{money(data.depositAmount)}</dd>
            </div>
            <div className="payment-total-row">
              <dt>Tổng cộng cần thanh toán</dt>
              <dd>{money(data.totalAmount)}</dd>
            </div>
          </dl>
          <p className="catalog-muted">
            Số tiền được khóa từ Booking Snapshot phía máy chủ (VND nguyên). Không thể chỉnh sửa từ trình duyệt.
          </p>
        </section>

        <section className="vehicle-panel">
          <h2>Thời hạn thanh toán</h2>
          {data.paymentExpiresAt && data.bookingStatus === 'APPROVED_AWAITING_PAYMENT' ? (
            <div className="booking-clock">
              <p>Hạn chót: {dateTime(data.paymentExpiresAt)}</p>
              <p role="timer" aria-label="Thời gian thanh toán còn lại">
                {formattedRemaining}
              </p>
            </div>
          ) : (
            <p>Không trong cửa sổ chờ thanh toán.</p>
          )}

          {data.blockReason && (
            <p role="alert">
              {blockMessages[data.blockReason] ?? 'Hiện chưa thể thực hiện thanh toán.'}
            </p>
          )}

          {data.checkoutAllowed && (
            <form onSubmit={startCheckout}>
              <label>
                Cổng thanh toán
                <select value={gateway} onChange={(e) => setGateway(e.target.value as 'MOCK' | 'VNPAY')}>
                  {data.availableGateways.mockEnabled && (
                    <option value="MOCK">Mock Gateway (Môi trường dev/test nội bộ)</option>
                  )}
                  <option value="VNPAY" disabled={!data.availableGateways.vnpayConfigured}>
                    VNPay ({data.availableGateways.vnpayConfigured ? data.availableGateways.vnpayStatus.environment : 'Chưa cấu hình'})
                  </option>
                </select>
              </label>
              <button type="submit" disabled={busy || remaining === 0}>
                {busy ? 'Đang tạo giao dịch…' : 'Thanh toán tiền thuê & đặt cọc'}
              </button>
            </form>
          )}
        </section>
      </div>

      <section className="vehicle-panel">
        <h2>Lịch sử thanh toán của booking</h2>
        {!data.payments.length ? (
          <p>Chưa có giao dịch thanh toán nào.</p>
        ) : (
          <ul className="booking-list">
            {data.payments.map((payment) => (
              <li key={payment.id}>
                <div>
                  <Link href={`/thanh-toan/${payment.id}`}>{payment.paymentCode}</Link>
                  <p className="booking-code">
                    {payment.gateway} · {dateTime(payment.createdAt)}
                  </p>
                </div>
                <div>
                  <strong>{paymentStatusLabels[payment.status] ?? payment.status}</strong>
                  <p>
                    {money(payment.paidAmount)} / {money(payment.totalAmount)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

export function PaymentStatusView({paymentId}: {paymentId: string}) {
  const router = useRouter();
  const [payment, setPayment] = useState<PaymentRecord>();
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const data = await paymentApi<PaymentRecord>(`payments/${paymentId}`);
    setPayment(data);
    setError('');
  }, [paymentId]);

  useEffect(() => {
    void load().catch((err) => {
      if (err.message === '401') router.replace('/dang-nhap');
      else setError(friendlyError(err));
    });
  }, [load, router]);

  useEffect(() => {
    if (!payment || !['CREATED', 'PENDING', 'PROCESSING'].includes(payment.status)) return;
    const timer = setInterval(() => {
      void load().catch(() => undefined);
    }, 3000);
    return () => clearInterval(timer);
  }, [load, payment]);

  if (!payment) {
    return (
      <main className="vehicle-shell">
        <h1>Trạng thái thanh toán</h1>
        {error ? <p role="alert">{error}</p> : <p role="status">Đang xác minh kết quả từ máy chủ BonBon…</p>}
      </main>
    );
  }

  return (
    <main className="vehicle-shell">
      <Link href={`/yeu-cau-thue/${payment.bookingId}`}>Về chi tiết yêu cầu thuê</Link>
      <header className="vehicle-heading">
        <div>
          <h1>{paymentStatusLabels[payment.status] ?? payment.status}</h1>
          <p className="booking-code">
            {payment.paymentCode} · {payment.bookingCode} · {payment.gateway}
          </p>
        </div>
        <strong>{bookingStatusLabels[payment.bookingStatus ?? ''] ?? payment.bookingStatus}</strong>
      </header>

      {['CREATED', 'PENDING', 'PROCESSING'].includes(payment.status) && (
        <p role="status">
          Đang chờ xác minh từ máy chủ cổng thanh toán (IPN). Không đóng trình duyệt cho đến khi có kết quả chính thức.
        </p>
      )}
      {payment.status === 'SUCCEEDED' && (
        <p role="status">
          BonBon đã xác minh đủ cả tiền thuê và tiền đặt cọc. Booking của bạn đã chuyển sang trạng thái Đã xác nhận.
        </p>
      )}
      {payment.status === 'PARTIALLY_PAID' && (
        <p role="alert">
          Chỉ một phần khoản thanh toán thành công. Booking CHƯA được xác nhận và đang chờ bộ phận tài chính đối soát.
        </p>
      )}
      {payment.status === 'REQUIRES_RECONCILIATION' && (
        <p role="alert">
          Chưa xác định được kết quả cuối cùng từ cổng thanh toán. Hệ thống đã ghi nhận để đối soát an toàn.
        </p>
      )}
      {payment.status === 'REFUND_REQUIRED' && (
        <p role="alert">
          Khoản tiền đã được ghi nhận nhưng booking không thể xác nhận (ví dụ đến sau khi hết hạn). Bộ phận tài chính sẽ xử lý theo quy trình hoàn tiền.
        </p>
      )}
      {payment.status === 'FAILED' && (
        <p role="alert">
          Giao dịch không thành công. Bạn có thể quay lại trang thanh toán để thử lại nếu booking còn trong thời hạn.
        </p>
      )}

      <section className="vehicle-panel">
        <h2>Phân bổ khoản thu</h2>
        <ul className="policy-list">
          {payment.allocations.map((alloc) => (
            <li key={alloc.componentType}>
              <strong>{allocationLabels[alloc.componentType] ?? alloc.componentType}</strong>
              <p>
                Đã thu: {money(alloc.paidAmount)} / {money(alloc.expectedAmount)} ·{' '}
                <span>{paymentStatusLabels[alloc.status] ?? alloc.status}</span>
              </p>
            </li>
          ))}
        </ul>
      </section>

      <div className="vehicle-actions">
        <button type="button" onClick={() => void load()}>
          Cập nhật trạng thái
        </button>
        {payment.status === 'FAILED' && payment.bookingStatus === 'APPROVED_AWAITING_PAYMENT' && (
          <Link href={`/yeu-cau-thue/${payment.bookingId}/thanh-toan`}>Thử thanh toán lại</Link>
        )}
      </div>
    </main>
  );
}

export function PaymentReturnView({paymentId}: {paymentId?: string}) {
  if (!paymentId) {
    return (
      <main className="vehicle-shell">
        <h1>Đang xác minh thanh toán</h1>
        <p role="status">
          Trình duyệt quay về từ cổng thanh toán. BonBon chỉ xác nhận giao dịch sau khi nhận thông báo IPN hợp lệ từ máy chủ cổng thanh toán.
        </p>
        <Link href="/yeu-cau-thue">Xem danh sách yêu cầu thuê</Link>
      </main>
    );
  }
  return <PaymentStatusView paymentId={paymentId} />;
}

type MockAttemptPayload = {
  attemptId: string;
  paymentId: string;
  bookingId: string;
  bookingCode: string;
  bookingStatus: string;
  vehicleLabel: string;
  gatewayOrderId: string;
  amount: string;
  currency: string;
  status: string;
  paymentStatus: string;
  expiresAt: string;
  allocations: {componentType: string; expectedAmount: string; status: string}[];
};

export function MockGatewayView({attemptId}: {attemptId: string}) {
  const router = useRouter();
  const [attempt, setAttempt] = useState<MockAttemptPayload>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void paymentApi<MockAttemptPayload>(`payments/mock/${attemptId}`)
      .then(setAttempt)
      .catch((err) => {
        if (err.message === '401') router.replace('/dang-nhap');
        else setError(friendlyError(err));
      });
  }, [attemptId, router]);

  async function simulate(
    scenario: 'SUCCEED' | 'FAIL' | 'PARTIAL_RENT_ONLY' | 'PARTIAL_DEPOSIT_ONLY' | 'TIMEOUT',
  ) {
    setBusy(true);
    setError('');
    try {
      const result = await paymentApi<{paymentId: string}>(`payments/mock/${attemptId}/simulate`, {
        scenario,
      });
      router.push(`/thanh-toan/${result.paymentId}`);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  if (!attempt) {
    return (
      <main className="vehicle-shell">
        <h1>Mock Gateway (Nội bộ dev/test)</h1>
        {error ? <p role="alert">{error}</p> : <p role="status">Đang tải phiên thanh toán…</p>}
      </main>
    );
  }

  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading">
        <div>
          <h1>Cổng thanh toán mô phỏng (Mock Gateway)</h1>
          <p className="booking-code">
            {attempt.bookingCode} · {attempt.gatewayOrderId}
          </p>
        </div>
        <strong>{money(attempt.amount)}</strong>
      </header>
      <p role="status">
        Môi trường phát triển nội bộ. Mỗi nút sẽ ký HMAC và gửi IPN qua đúng pipeline xác minh phía máy chủ BonBon.
      </p>
      {error && <p role="alert">{error}</p>}

      <section className="vehicle-panel">
        <h2>Chi tiết lệnh thu</h2>
        <ul className="policy-list">
          {attempt.allocations.map((alloc) => (
            <li key={alloc.componentType}>
              <strong>{allocationLabels[alloc.componentType] ?? alloc.componentType}</strong>:{' '}
              {money(alloc.expectedAmount)}
            </li>
          ))}
        </ul>
        <div className="vehicle-actions">
          <button type="submit" disabled={busy} onClick={() => void simulate('SUCCEED')}>
            Mô phỏng thanh toán thành công đủ 2 khoản
          </button>
          <button type="button" disabled={busy} onClick={() => void simulate('PARTIAL_RENT_ONLY')}>
            Chỉ tiền thuê thành công
          </button>
          <button type="button" disabled={busy} onClick={() => void simulate('PARTIAL_DEPOSIT_ONLY')}>
            Chỉ tiền cọc thành công
          </button>
          <button type="button" disabled={busy} onClick={() => void simulate('FAIL')}>
            Mô phỏng thất bại
          </button>
          <button type="button" disabled={busy} onClick={() => void simulate('TIMEOUT')}>
            Mô phỏng timeout / chưa rõ kết quả
          </button>
        </div>
      </section>
    </main>
  );
}

type ReconOverview = {
  summary: {
    requiresReconciliation: number;
    overdueMissingCallback: number;
    partiallyPaid: number;
    refundRequired: number;
    openExceptions: number;
  };
  recentLogs: {
    id: string;
    paymentCode: string;
    action: string;
    reason: string;
    evidenceRef: string | null;
    createdAt: string;
  }[];
};

type ExceptionRow = {
  id: string;
  paymentId: string | null;
  paymentCode: string | null;
  bookingCode: string | null;
  exceptionType: string;
  status: string;
  expectedAmount: string | null;
  receivedAmount: string | null;
  summary: string;
  createdAt: string;
};

export function StaffPaymentsView() {
  const router = useRouter();
  const [overview, setOverview] = useState<ReconOverview>();
  const [payments, setPayments] = useState<PaymentRecord[]>();
  const [exceptions, setExceptions] = useState<ExceptionRow[]>();
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const [ov, pay, exc] = await Promise.all([
      paymentApi<ReconOverview>('staff/payment-reconciliation'),
      paymentApi<{items: PaymentRecord[]}>('staff/payments?limit=25'),
      paymentApi<{items: ExceptionRow[]}>('staff/payment-exceptions?limit=25'),
    ]);
    setOverview(ov);
    setPayments(pay.items);
    setExceptions(exc.items);
    setError('');
  }, []);

  useEffect(() => {
    void load().catch((err) => {
      if (err.message === '401') router.replace('/dang-nhap');
      else setError(friendlyError(err));
    });
  }, [load, router]);

  async function resolveException(event: FormEvent<HTMLFormElement>, exc: ExceptionRow) {
    event.preventDefault();
    if (!exc.paymentId) return;
    const fd = new FormData(event.currentTarget);
    setNote('');
    setError('');
    try {
      await paymentApi(`staff/payment-reconciliation/${exc.paymentId}/resolve`, {
        exceptionId: exc.id,
        resolution: fd.get('resolution'),
        reason: fd.get('reason'),
        evidenceRef: fd.get('evidenceRef'),
      });
      setNote('Đã ghi nhận xử lý đối soát và audit log.');
      await load();
    } catch (err) {
      setError(friendlyError(err));
    }
  }

  return (
    <main className="vehicle-shell">
      <header className="vehicle-heading">
        <h1>Giám sát thanh toán &amp; Đối soát</h1>
        <button type="button" onClick={() => void load()}>
          Làm mới
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}

      {overview && (
        <section className="payment-kpis" aria-label="Tổng quan đối soát">
          <div className="vehicle-panel">
            <span>Cần đối soát</span>
            <strong>{overview.summary.requiresReconciliation}</strong>
          </div>
          <div className="vehicle-panel">
            <span>Thanh toán một phần</span>
            <strong>{overview.summary.partiallyPaid}</strong>
          </div>
          <div className="vehicle-panel">
            <span>Cần hoàn tiền</span>
            <strong>{overview.summary.refundRequired}</strong>
          </div>
          <div className="vehicle-panel">
            <span>Thiếu callback quá hạn</span>
            <strong>{overview.summary.overdueMissingCallback}</strong>
          </div>
          <div className="vehicle-panel">
            <span>Ngoại lệ đang mở</span>
            <strong>{overview.summary.openExceptions}</strong>
          </div>
        </section>
      )}

      <section className="vehicle-panel">
        <h2>Ngoại lệ thanh toán</h2>
        {!exceptions?.length ? (
          <p>Chưa có ngoại lệ thanh toán.</p>
        ) : (
          <ul className="policy-list">
            {exceptions.map((exc) => (
              <li key={exc.id}>
                <strong>
                  {exceptionLabels[exc.exceptionType] ?? exc.exceptionType} · {exc.status}
                </strong>
                <p className="booking-code">
                  {exc.paymentCode ?? '—'} · {exc.bookingCode ?? '—'} · {dateTime(exc.createdAt)}
                </p>
                <p>{exc.summary}</p>
                {(exc.expectedAmount || exc.receivedAmount) && (
                  <p>
                    Yêu cầu: {money(exc.expectedAmount)} · Nhận: {money(exc.receivedAmount)}
                  </p>
                )}
                {exc.paymentId && exc.status !== 'RESOLVED' && (
                  <form className="payment-resolve-form" onSubmit={(e) => void resolveException(e, exc)}>
                    <select name="resolution" defaultValue="KEEP_INVESTIGATING">
                      <option value="KEEP_INVESTIGATING">Tiếp tục điều tra</option>
                      <option value="MARK_REFUND_REQUIRED">Chuyển cần hoàn tiền</option>
                      <option value="MARK_FAILED">Đánh dấu thất bại</option>
                      <option value="RESOLVE_EXCEPTION">Đóng ngoại lệ</option>
                    </select>
                    <input name="evidenceRef" required minLength={3} maxLength={120} placeholder="Mã bằng chứng" />
                    <input name="reason" required minLength={8} maxLength={500} placeholder="Lý do xử lý" />
                    <button type="submit">Ghi nhận đối soát</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="vehicle-panel">
        <h2>Danh sách giao dịch thanh toán</h2>
        {!payments?.length ? (
          <p>Chưa có giao dịch thanh toán.</p>
        ) : (
          <ul className="booking-list">
            {payments.map((payment) => (
              <li key={payment.id}>
                <div>
                  <strong>{payment.paymentCode}</strong>
                  <p className="booking-code">
                    {payment.bookingCode} · {payment.gateway} · {dateTime(payment.createdAt)}
                  </p>
                </div>
                <div>
                  <strong>{paymentStatusLabels[payment.status] ?? payment.status}</strong>
                  <p>
                    {money(payment.paidAmount)} / {money(payment.totalAmount)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {overview && overview.recentLogs.length > 0 && (
        <section className="vehicle-panel">
          <h2>Nhật ký đối soát gần đây</h2>
          <ul className="policy-list">
            {overview.recentLogs.map((log) => (
              <li key={log.id}>
                <strong>
                  {log.paymentCode} · {log.action}
                </strong>
                <p>
                  {log.reason} {log.evidenceRef ? `· ${log.evidenceRef}` : ''} · {dateTime(log.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
