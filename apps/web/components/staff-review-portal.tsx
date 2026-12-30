'use client';

import {useCallback, useEffect, useState} from 'react';
import {useRouter} from 'next/navigation';
import Link from 'next/link';
import {
  BUSINESS_DOC_LABELS,
  HOST_DOC_LABELS,
  mapApiError,
  providerFetch,
  STATUS_LABELS,
  statusBadgeClass,
} from '@/lib/provider-browser';

interface QueueItem {
  id: string;
  version: number;
  status: string;
  submittedAt: string | null;
  decisionReason: string | null;
  _count: {documents: number};
  host?: {legalFullName: string; city: string | null};
  business?: {legalName: string; taxCode: string; representativeName: string};
}

interface ReviewDetail {
  id: string;
  version: number;
  status: string;
  decisionReason: string | null;
  documents: {id: string; kind: string; displayLabel: string; createdAt: string}[];
  history: {id: string; fromStatus: string | null; toStatus: string; reason: string | null; at: string}[];
  host?: {legalFullName: string; city: string | null; verifiedContacts: {masked: string}[]};
  business?: {legalName: string; taxCode: string; registeredAddress: string; representativeName: string};
}

export function StaffReviewPortal() {
  const router = useRouter();
  const [tab, setTab] = useState<'hosts' | 'businesses'>('hosts');
  const [items, setItems] = useState<QueueItem[]>([]);
  const [selected, setSelected] = useState<ReviewDetail | null>(null);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const endpointBase = tab === 'hosts' ? 'staff/host-verifications' : 'staff/business-verifications';

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    setSelected(null);
    try {
      const res = await providerFetch(endpointBase);
      if (res.status === 401) {
        router.replace('/dang-nhap');
        return;
      }
      if (res.status === 403) {
        router.replace('/khong-co-quyen');
        return;
      }
      if (!res.ok) throw new Error('LOAD_FAILED');
      setItems((await res.json()) as QueueItem[]);
    } catch {
      setErrorMsg('Không tải được danh sách hồ sơ chờ duyệt.');
    } finally {
      setLoading(false);
    }
  }, [endpointBase, router]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  async function openDetail(id: string) {
    setErrorMsg('');
    setStatusMsg('');
    const res = await providerFetch(`${endpointBase}/${id}`);
    if (!res.ok) {
      setErrorMsg(mapApiError(res.status));
      return;
    }
    setSelected((await res.json()) as ReviewDetail);
  }

  async function decide(action: 'review' | 'approve' | 'reject' | 'request-resubmission') {
    if (!selected) return;
    if ((action === 'reject' || action === 'request-resubmission') && reason.trim().length < 5) {
      setErrorMsg('Vui lòng nhập lý do tối thiểu 5 ký tự.');
      return;
    }
    setPending(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await providerFetch(`${endpointBase}/${selected.id}/${action}`, {
        method: 'POST',
        body: action === 'review' ? {} : {reason: reason.trim() || undefined},
      });
      if (!res.ok) {
        setErrorMsg(mapApiError(res.status));
        return;
      }
      setReason('');
      setStatusMsg('Đã ghi nhận kết quả xét duyệt và lưu audit log.');
      await loadQueue();
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Nhân viên BonBon — Xét duyệt nhà cung cấp
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Chỉ tài khoản có vai trò STAFF được quyền xem và xét duyệt. Nghiêm cấm tự duyệt hồ sơ của chính mình.
        </p>
        <Link className="mt-3 inline-block font-semibold text-emerald-800 underline" href="/staff/xe">Xét duyệt hồ sơ xe</Link>
        <Link className="ml-4 mt-3 inline-block font-semibold text-emerald-800 underline" href="/staff/chinh-sach-thue">Xét duyệt chính sách thuê</Link>
        <Link className="ml-4 mt-3 inline-block font-semibold text-emerald-800 underline" href="/staff/yeu-cau-thue">Giám sát yêu cầu thuê</Link>
      </div>

      {errorMsg && (
        <p role="alert" className="mb-4 rounded-lg border-l-4 border-rose-600 bg-rose-50 px-4 py-3 text-sm text-rose-900">
          {errorMsg}
        </p>
      )}
      {statusMsg && (
        <p role="status" className="mb-4 rounded-lg border-l-4 border-emerald-700 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {statusMsg}
        </p>
      )}

      <div className="mb-5 flex gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setTab('hosts')}
          className={`rounded-lg px-4 py-2 text-sm font-semibold ${
            tab === 'hosts' ? 'bg-emerald-700 text-white' : 'bg-white text-slate-700 hover:bg-emerald-50'
          }`}
        >
          C2C Host
        </button>
        <button
          type="button"
          onClick={() => setTab('businesses')}
          className={`rounded-lg px-4 py-2 text-sm font-semibold ${
            tab === 'businesses' ? 'bg-emerald-700 text-white' : 'bg-white text-slate-700 hover:bg-emerald-50'
          }`}
        >
          Doanh nghiệp B2C
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-2">
          <h2 className="text-base font-semibold text-slate-900">Danh sách hồ sơ ({items.length})</h2>
          {loading ? (
            <p className="mt-3 text-sm text-slate-500" role="status">Đang tải…</p>
          ) : items.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">Không có hồ sơ nào trong hàng đợi.</p>
          ) : (
            <ul className="mt-3 grid gap-2">
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => void openDetail(item.id)}
                    className={`w-full rounded-xl border p-3 text-left text-sm transition ${
                      selected?.id === item.id ? 'border-emerald-700 bg-emerald-50' : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {item.host?.legalFullName || item.business?.legalName}
                      </span>
                      <span className={statusBadgeClass(item.status)}>
                        {STATUS_LABELS[item.status] ?? item.status}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Phiên bản #{item.version} · {item._count.documents} tài liệu
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-3">
          {!selected ? (
            <p className="text-sm text-slate-500">Chọn một hồ sơ bên trái để xem chi tiết và xét duyệt.</p>
          ) : (
            <div className="grid gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-slate-900">
                  {selected.host?.legalFullName || selected.business?.legalName}
                </h2>
                <span className={statusBadgeClass(selected.status)}>
                  {STATUS_LABELS[selected.status] ?? selected.status}
                </span>
              </div>

              {selected.business && (
                <p className="text-sm text-slate-700">
                  MST: <strong>{selected.business.taxCode}</strong> · Đại diện: {selected.business.representativeName}
                  <br />
                  Địa chỉ: {selected.business.registeredAddress}
                </p>
              )}

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Tài liệu tham chiếu</h3>
                <ul className="mt-2 divide-y divide-slate-100 text-sm">
                  {selected.documents.map((d) => (
                    <li key={d.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                      <span>{d.displayLabel}</span>
                      <span className="text-xs text-slate-500">
                        {(tab === 'hosts' ? HOST_DOC_LABELS[d.kind] : BUSINESS_DOC_LABELS[d.kind]) ?? d.kind}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              {['PENDING', 'UNDER_REVIEW'].includes(selected.status) && (
                <div className="grid gap-3 border-t border-slate-100 pt-4">
                  <label className="grid gap-1 text-sm font-medium">
                    Lý do / ghi chú xét duyệt
                    <textarea
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      rows={2}
                      placeholder="Bắt buộc tối thiểu 5 ký tự khi từ chối hoặc yêu cầu bổ sung..."
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {selected.status === 'PENDING' && (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => void decide('review')}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-60"
                      >
                        Bắt đầu xét duyệt
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => void decide('approve')}
                      className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                    >
                      Duyệt hồ sơ
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => void decide('request-resubmission')}
                      className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                    >
                      Yêu cầu bổ sung
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => void decide('reject')}
                      className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
                    >
                      Từ chối
                    </button>
                  </div>
                </div>
              )}

              {selected.history.length > 0 && (
                <div className="border-t border-slate-100 pt-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Lịch sử xử lý</h3>
                  <ul className="mt-2 space-y-1 text-xs text-slate-600">
                    {selected.history.map((h) => (
                      <li key={h.id}>
                        {new Date(h.at).toLocaleString('vi-VN')}:{' '}
                        <strong>{STATUS_LABELS[h.toStatus] ?? h.toStatus}</strong>
                        {h.reason ? ` — ${h.reason}` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
