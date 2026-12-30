'use client';

import {useCallback, useEffect, useState, type FormEvent} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {
  BUSINESS_DOC_LABELS,
  mapApiError,
  POSITION_LABELS,
  providerFetch,
  STATUS_LABELS,
  statusBadgeClass,
  syntheticSha256,
} from '@/lib/provider-browser';

interface BusinessDetail {
  id: string;
  providerId: string;
  legalName: string;
  taxCode: string;
  registeredAddress: string;
  representativeName: string;
  contactEmail: string | null;
  contactPhone: string | null;
  registrationStatus: string;
  verificationStatus: string;
  myAccess: {
    employeeId: string;
    isOwner: boolean;
    assignments: {id: string; branchId: string; position: string}[];
  };
  verifications: {
    id: string;
    version: number;
    status: string;
    decisionReason: string | null;
    documents: {id: string; kind: string; displayLabel: string}[];
    history: {id: string; toStatus: string; reason: string | null; at: string}[];
  }[];
}

interface Branch {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string | null;
  status: string;
  _count?: {assignments: number};
}

interface Employee {
  id: string;
  accountId: string;
  primaryContactMasked: string | null;
  status: string;
  isOwner: boolean;
  assignments: {
    id: string;
    branchId: string;
    branchCode: string;
    branchName: string;
    position: string;
    status: string;
  }[];
}

interface RoleHistory {
  id: string;
  action: string;
  previousPosition: string | null;
  newPosition: string | null;
  reason: string | null;
  at: string;
}

export function BusinessWorkspace({businessId}: {businessId: string}) {
  const router = useRouter();
  const [biz, setBiz] = useState<BusinessDetail | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [history, setHistory] = useState<RoleHistory[]>([]);
  const [tab, setTab] = useState<'overview' | 'branches' | 'employees'>('overview');
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [lastInviteToken, setLastInviteToken] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [bRes, brRes, empRes, hRes] = await Promise.all([
        providerFetch(`businesses/${businessId}`),
        providerFetch(`businesses/${businessId}/branches`),
        providerFetch(`businesses/${businessId}/employees`),
        providerFetch(`businesses/${businessId}/employees/history`),
      ]);
      if (bRes.status === 401) {
        router.replace('/dang-nhap');
        return;
      }
      if (bRes.status === 403) {
        router.replace('/khong-co-quyen');
        return;
      }
      if (!bRes.ok) throw new Error('LOAD_FAILED');
      setBiz((await bRes.json()) as BusinessDetail);
      if (brRes.ok) setBranches((await brRes.json()) as Branch[]);
      if (empRes.ok) setEmployees((await empRes.json()) as Employee[]);
      if (hRes.ok) setHistory((await hRes.json()) as RoleHistory[]);
    } catch {
      setErrorMsg('Không tải được thông tin doanh nghiệp.');
    } finally {
      setLoading(false);
    }
  }, [businessId, router]);

  useEffect(() => {
    void load();
  }, [load]);

  const isVerified = biz?.verificationStatus === 'APPROVED';
  const latestVerif = biz?.verifications[0] ?? null;
  const canCreateVerif =
    !latestVerif || ['REJECTED', 'NEEDS_RESUBMISSION', 'REVOKED'].includes(latestVerif.status);

  async function handleCreateVerification() {
    setPending(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await providerFetch(`businesses/${businessId}/verifications`, {
        method: 'POST',
        body: {applicantNote: 'Gửi hồ sơ xác minh doanh nghiệp'},
      });
      if (!res.ok) {
        setErrorMsg(mapApiError(res.status));
        return;
      }
      setStatusMsg('Đã tạo hồ sơ xác minh doanh nghiệp.');
      await load();
    } finally {
      setPending(false);
    }
  }

  async function handleAddDoc(verificationId: string, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const kind = String(data.get('kind'));
    const displayLabel = String(data.get('displayLabel') || '').trim();
    const storageKey = `synthetic/business/${businessId.slice(0, 8)}/${kind.toLowerCase()}-${Date.now()}.pdf`;
    setPending(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await providerFetch(`businesses/${businessId}/verifications/${verificationId}/documents`, {
        method: 'POST',
        body: {
          kind,
          displayLabel,
          storageKey,
          sha256: syntheticSha256(storageKey),
          mimeType: 'application/pdf',
          sizeBytes: 150000,
        },
      });
      if (!res.ok) {
        setErrorMsg(mapApiError(res.status));
        return;
      }
      form.reset();
      setStatusMsg('Đã thêm tài liệu pháp lý tham chiếu.');
      await load();
    } finally {
      setPending(false);
    }
  }

  async function handleSubmitVerif(verificationId: string) {
    setPending(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await providerFetch(`businesses/${businessId}/verifications/${verificationId}/submit`, {
        method: 'POST',
        body: {},
      });
      if (!res.ok) {
        setErrorMsg(
          res.status === 400
            ? 'Cần đính kèm đủ 4 loại tài liệu pháp lý tham chiếu trước khi gửi duyệt.'
            : mapApiError(res.status),
        );
        return;
      }
      setStatusMsg('Đã gửi hồ sơ doanh nghiệp chờ nhân viên BonBon xét duyệt.');
      await load();
    } finally {
      setPending(false);
    }
  }

  async function handleCreateBranch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await providerFetch(`businesses/${businessId}/branches`, {
        method: 'POST',
        body: {
          code: String(data.get('code') || ''),
          name: String(data.get('name') || ''),
          address: String(data.get('address') || ''),
          phone: String(data.get('phone') || '') || undefined,
        },
      });
      if (!res.ok) {
        setErrorMsg(mapApiError(res.status));
        return;
      }
      form.reset();
      setStatusMsg('Đã tạo chi nhánh mới.');
      await load();
    } finally {
      setPending(false);
    }
  }

  async function handleDeactivateBranch(branchId: string) {
    setPending(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await providerFetch(`businesses/${businessId}/branches/${branchId}/deactivate`, {
        method: 'POST',
        body: {reason: 'Ngừng hoạt động chi nhánh từ trang quản trị'},
      });
      if (!res.ok) {
        setErrorMsg(mapApiError(res.status));
        return;
      }
      setStatusMsg('Đã chuyển chi nhánh sang trạng thái ngừng hoạt động (giữ nguyên lịch sử).');
      await load();
    } finally {
      setPending(false);
    }
  }

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setErrorMsg('');
    setStatusMsg('');
    setLastInviteToken('');
    try {
      const res = await providerFetch(`businesses/${businessId}/invitations`, {
        method: 'POST',
        body: {
          contact: String(data.get('contact') || ''),
          assignments: [
            {
              branchId: String(data.get('branchId') || ''),
              position: String(data.get('position') || ''),
            },
          ],
        },
      });
      if (!res.ok) {
        setErrorMsg(mapApiError(res.status));
        return;
      }
      const created = (await res.json()) as {devInviteToken?: string};
      if (created.devInviteToken) setLastInviteToken(created.devInviteToken);
      form.reset();
      setStatusMsg('Đã tạo lời mời nhân viên.');
      await load();
    } finally {
      setPending(false);
    }
  }

  async function handleRevokeAssignment(employeeId: string, assignmentId: string) {
    setPending(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await providerFetch(
        `businesses/${businessId}/employees/${employeeId}/assignments/${assignmentId}/revoke`,
        {method: 'POST', body: {reason: 'Thu hồi quyền tại chi nhánh theo yêu cầu quản lý'}},
      );
      if (!res.ok) {
        setErrorMsg(mapApiError(res.status));
        return;
      }
      setStatusMsg('Đã thu hồi quyền chi nhánh (có hiệu lực ngay).');
      await load();
    } finally {
      setPending(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600" role="status">
          Đang tải thông tin doanh nghiệp…
        </p>
      </main>
    );
  }

  if (!biz) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-900" role="alert">
          {errorMsg || 'Không tìm thấy doanh nghiệp.'}
        </p>
      </main>
    );
  }

  const activeBranches = branches.filter((b) => b.status === 'ACTIVE');

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-4">
        <Link href="/doanh-nghiep" className="text-sm font-medium text-emerald-800 hover:underline">
          ← Danh sách doanh nghiệp
        </Link>
      </div>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{biz.legalName}</h1>
          <Link className="font-semibold text-emerald-800 underline" href={'/xe/nha-cung-cap/' + biz.providerId}>Quản lý xe</Link>
          <Link className="ml-4 font-semibold text-emerald-800 underline" href="/nha-cung-cap/yeu-cau-thue">Yêu cầu thuê xe</Link>
          <p className="mt-1 text-sm text-slate-600">
            MST: {biz.taxCode} · Người đại diện: {biz.representativeName}
          </p>
        </div>
        <span className={statusBadgeClass(biz.verificationStatus)}>
          {STATUS_LABELS[biz.verificationStatus] ?? biz.verificationStatus}
        </span>
      </div>

      {!isVerified && (
        <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          Doanh nghiệp chưa được BonBon xác minh. Các thao tác vận hành chi nhánh và phân quyền nhân viên đang bị khóa phía backend.
        </div>
      )}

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
      {lastInviteToken && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
          <strong>Mã mời (chỉ môi trường dev giả lập):</strong>{' '}
          <code className="break-all font-mono">{lastInviteToken}</code>
        </div>
      )}

      <div role="tablist" aria-label="Quản lý doanh nghiệp" className="mb-6 flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {(
          [
            ['overview', 'Hồ sơ & xác minh'],
            ['branches', `Chi nhánh (${branches.length})`],
            ['employees', `Nhân viên (${employees.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${
              tab === key ? 'bg-emerald-700 text-white' : 'bg-white text-slate-700 hover:bg-emerald-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid gap-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-semibold text-slate-900">Thông tin pháp lý</h2>
            <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Địa chỉ đăng ký</dt>
                <dd className="font-medium">{biz.registeredAddress}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Liên hệ</dt>
                <dd className="font-medium">{[biz.contactEmail, biz.contactPhone].filter(Boolean).join(' · ') || 'Chưa có'}</dd>
              </div>
            </dl>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-slate-900">Hồ sơ xác minh doanh nghiệp</h2>
              {biz.myAccess.isOwner && canCreateVerif && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => void handleCreateVerification()}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {latestVerif ? 'Tạo hồ sơ gửi lại' : 'Tạo hồ sơ xác minh'}
                </button>
              )}
            </div>
            {biz.verifications.length === 0 ? (
              <p className="mt-3 text-sm text-slate-600">Chưa có hồ sơ xác minh nào.</p>
            ) : (
              <div className="mt-4 grid gap-4">
                {biz.verifications.map((verif) => (
                  <article key={verif.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold">Phiên bản #{verif.version}</h3>
                      <span className={statusBadgeClass(verif.status)}>
                        {STATUS_LABELS[verif.status] ?? verif.status}
                      </span>
                    </div>
                    {verif.decisionReason && (
                      <p className="mt-2 rounded bg-amber-50 px-3 py-2 text-sm text-amber-950">
                        <strong>Lý do / ghi chú duyệt:</strong> {verif.decisionReason}
                      </p>
                    )}
                    <ul className="mt-3 divide-y divide-slate-100 text-sm">
                      {verif.documents.map((doc) => (
                        <li key={doc.id} className="flex flex-wrap justify-between py-1">
                          <span>{doc.displayLabel}</span>
                          <span className="text-xs text-slate-500">{BUSINESS_DOC_LABELS[doc.kind] ?? doc.kind}</span>
                        </li>
                      ))}
                    </ul>
                    {biz.myAccess.isOwner && ['DRAFT', 'NEEDS_RESUBMISSION'].includes(verif.status) && (
                      <div className="mt-4 grid gap-3 border-t border-slate-100 pt-3">
                        <form
                          method="post"
                          onSubmit={(e) => void handleAddDoc(verif.id, e)}
                          className="grid gap-2 sm:grid-cols-3"
                        >
                          <select name="kind" required className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                            <option value="BUSINESS_REGISTRATION_REF">Đăng ký doanh nghiệp</option>
                            <option value="LEGAL_REPRESENTATIVE_REF">Người đại diện pháp luật</option>
                            <option value="BUSINESS_RIGHT_TO_OPERATE_REF">Quyền kinh doanh</option>
                            <option value="VEHICLE_EXPLOITATION_RIGHT_REF">Quyền khai thác xe</option>
                            <option value="SUPPORTING_EVIDENCE_REF">Tài liệu khác</option>
                          </select>
                          <input
                            name="displayLabel"
                            required
                            minLength={2}
                            placeholder="Tên tài liệu tham chiếu"
                            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                          />
                          <button
                            type="submit"
                            disabled={pending}
                            className="rounded-lg border border-emerald-700 px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60"
                          >
                            Thêm tài liệu
                          </button>
                        </form>
                        {verif.status === 'DRAFT' && (
                          <div>
                            <button
                              type="button"
                              disabled={pending}
                              onClick={() => void handleSubmitVerif(verif.id)}
                              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                            >
                              Gửi hồ sơ chờ duyệt
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'branches' && (
        <div className="grid gap-6">
          {isVerified && (
            <section className="rounded-2xl border border-emerald-100 bg-white p-6">
              <h2 className="text-lg font-semibold text-slate-900">Tạo chi nhánh mới</h2>
              <form method="post" onSubmit={handleCreateBranch} className="mt-4 grid gap-3 sm:grid-cols-2">
                <input name="code" required minLength={2} maxLength={32} placeholder="Mã chi nhánh (VD: CN-Q1)" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                <input name="name" required minLength={2} maxLength={120} placeholder="Tên chi nhánh" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                <input name="address" required minLength={5} maxLength={250} placeholder="Địa chỉ chi nhánh" className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-2" />
                <input name="phone" placeholder="Số điện thoại (tùy chọn)" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                <button type="submit" disabled={pending} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">
                  Tạo chi nhánh
                </button>
              </form>
            </section>
          )}

          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-semibold text-slate-900">Danh sách chi nhánh</h2>
            {branches.length === 0 ? (
              <p className="mt-3 text-sm text-slate-600">Chưa có chi nhánh nào.</p>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100">
                {branches.map((br) => (
                  <li key={br.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {br.name} <span className="text-xs font-normal text-slate-500">({br.code})</span>
                      </p>
                      <p className="text-xs text-slate-600">{br.address}{br.phone ? ` · ${br.phone}` : ''}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={statusBadgeClass(br.status)}>{STATUS_LABELS[br.status] ?? br.status}</span>
                      {isVerified && br.status === 'ACTIVE' && (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => void handleDeactivateBranch(br.id)}
                          className="rounded-lg border border-rose-300 px-3 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-60"
                        >
                          Ngừng hoạt động
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === 'employees' && (
        <div className="grid gap-6">
          {isVerified && activeBranches.length > 0 && (
            <section className="rounded-2xl border border-emerald-100 bg-white p-6">
              <h2 className="text-lg font-semibold text-slate-900">Mời nhân viên theo chi nhánh</h2>
              <p className="mt-1 text-xs text-slate-600">
                Không hỗ trợ tự tạo vai trò tùy chỉnh và không tự động cấp quyền OWNER qua lời mời.
              </p>
              <form method="post" onSubmit={handleInvite} className="mt-4 grid gap-3 sm:grid-cols-3">
                <input name="contact" required placeholder="Email hoặc SĐT nhân viên" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                <select name="branchId" required className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                  {activeBranches.map((br) => (
                    <option key={br.id} value={br.id}>{br.name} ({br.code})</option>
                  ))}
                </select>
                <select name="position" required className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                  <option value="MANAGER">MANAGER</option>
                  <option value="VEHICLE_MANAGER">VEHICLE_MANAGER</option>
                  <option value="BOOKING_STAFF">BOOKING_STAFF</option>
                  <option value="HANDOVER_STAFF">HANDOVER_STAFF</option>
                </select>
                <div className="sm:col-span-3">
                  <button type="submit" disabled={pending} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">
                    Gửi lời mời
                  </button>
                </div>
              </form>
            </section>
          )}

          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-semibold text-slate-900">Danh sách nhân viên</h2>
            <ul className="mt-4 divide-y divide-slate-100">
              {employees.map((emp) => (
                <li key={emp.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {emp.primaryContactMasked || emp.accountId.slice(0, 8)}
                      {emp.isOwner && (
                        <span className="ml-2 rounded bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900">
                          OWNER
                        </span>
                      )}
                    </span>
                    <span className={statusBadgeClass(emp.status)}>{STATUS_LABELS[emp.status] ?? emp.status}</span>
                  </div>
                  <ul className="mt-2 space-y-1 text-xs text-slate-700">
                    {emp.assignments.map((a) => (
                      <li key={a.id} className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <strong>{a.branchName}</strong>: {POSITION_LABELS[a.position] ?? a.position}{' '}
                          <span className={statusBadgeClass(a.status)}>{STATUS_LABELS[a.status] ?? a.status}</span>
                        </span>
                        {isVerified && a.status === 'ACTIVE' && (
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => void handleRevokeAssignment(emp.id, a.id)}
                            className="text-rose-700 underline hover:text-rose-900 disabled:opacity-60"
                          >
                            Thu hồi
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-semibold text-slate-900">Lịch sử phân quyền</h2>
            <ul className="mt-3 space-y-1.5 text-xs text-slate-700">
              {history.map((h) => (
                <li key={h.id}>
                  {new Date(h.at).toLocaleString('vi-VN')} · <strong>{h.action}</strong>
                  {h.previousPosition || h.newPosition
                    ? ` (${h.previousPosition || '-'} → ${h.newPosition || '-'})`
                    : ''}
                  {h.reason ? ` — ${h.reason}` : ''}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </main>
  );
}
