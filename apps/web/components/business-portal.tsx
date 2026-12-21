'use client';

import {useCallback, useEffect, useState, type FormEvent} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {
  mapApiError,
  POSITION_LABELS,
  providerFetch,
  STATUS_LABELS,
  statusBadgeClass,
} from '@/lib/provider-browser';

interface BusinessItem {
  id: string;
  legalName: string;
  taxCode: string;
  registeredAddress: string;
  representativeName: string;
  registrationStatus: string;
  verificationStatus: string;
  _count: {branches: number; employees: number};
  membership: {
    employeeId: string;
    isOwner: boolean;
    assignments: {id: string; branchId: string; position: string}[];
  };
}

interface InvitationItem {
  id: string;
  businessId: string;
  proposedAssignments: {branchId: string; position: string}[];
  status: string;
  expiresAt: string;
  business: {id: string; legalName: string; taxCode: string; verificationStatus: string};
}

export function BusinessPortal() {
  const router = useRouter();
  const [businesses, setBusinesses] = useState<BusinessItem[]>([]);
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [bizRes, invRes] = await Promise.all([
        providerFetch('businesses'),
        providerFetch('invitations/me'),
      ]);
      if (bizRes.status === 401 || invRes.status === 401) {
        router.replace('/dang-nhap');
        return;
      }
      if (!bizRes.ok || !invRes.ok) throw new Error('LOAD_FAILED');
      setBusinesses((await bizRes.json()) as BusinessItem[]);
      setInvitations((await invRes.json()) as InvitationItem[]);
    } catch {
      setErrorMsg('Không tải được danh sách doanh nghiệp.');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await providerFetch('businesses', {
        method: 'POST',
        body: {
          legalName: String(data.get('legalName') || ''),
          taxCode: String(data.get('taxCode') || ''),
          registeredAddress: String(data.get('registeredAddress') || ''),
          representativeName: String(data.get('representativeName') || ''),
          contactEmail: String(data.get('contactEmail') || '') || undefined,
          contactPhone: String(data.get('contactPhone') || '') || undefined,
        },
      });
      if (!res.ok) {
        setErrorMsg(mapApiError(res.status));
        return;
      }
      const created = (await res.json()) as {id: string};
      form.reset();
      router.push(`/doanh-nghiep/${created.id}`);
    } catch {
      setErrorMsg('Không thể đăng ký doanh nghiệp lúc này.');
    } finally {
      setPending(false);
    }
  }

  async function handleRespond(invitationId: string, decision: 'accept' | 'decline', event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const token = String(data.get('token') || '').trim();
    setPending(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await providerFetch(`invitations/${invitationId}/${decision}`, {
        method: 'POST',
        body: {token},
      });
      if (!res.ok) {
        setErrorMsg(mapApiError(res.status));
        return;
      }
      setStatusMsg(decision === 'accept' ? 'Bạn đã chấp nhận lời mời tham gia doanh nghiệp.' : 'Đã từ chối lời mời.');
      await load();
    } catch {
      setErrorMsg('Không thể phản hồi lời mời.');
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Doanh nghiệp cho thuê xe (B2C)
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Doanh nghiệp phải được BonBon xác minh trước khi vận hành chi nhánh, phân quyền nhân viên và khai thác xe.
        </p>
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

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600" role="status">
          Đang tải dữ liệu doanh nghiệp…
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-5">
          <div className="grid gap-6 lg:col-span-3">
            <section className="rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="text-lg font-semibold text-slate-900">Doanh nghiệp bạn tham gia ({businesses.length})</h2>
              {businesses.length === 0 ? (
                <p className="mt-3 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">
                  Bạn chưa tham gia doanh nghiệp nào. Hãy đăng ký doanh nghiệp mới hoặc chấp nhận lời mời từ quản lý.
                </p>
              ) : (
                <ul className="mt-4 grid gap-3">
                  {businesses.map((biz) => (
                    <li key={biz.id} className="rounded-xl border border-slate-200 p-4 transition hover:border-emerald-300">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <Link
                            href={`/doanh-nghiep/${biz.id}`}
                            className="text-base font-semibold text-emerald-800 hover:underline"
                          >
                            {biz.legalName}
                          </Link>
                          <p className="text-xs text-slate-500">MST: {biz.taxCode} · Đại diện: {biz.representativeName}</p>
                        </div>
                        <span className={statusBadgeClass(biz.verificationStatus)}>
                          {STATUS_LABELS[biz.verificationStatus] ?? biz.verificationStatus}
                        </span>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span>{biz._count.branches} chi nhánh</span>
                        <span>{biz._count.employees} nhân viên</span>
                        <span>
                          Vai trò:{' '}
                          {biz.membership.isOwner
                            ? POSITION_LABELS.OWNER
                            : biz.membership.assignments.map((a) => a.position).join(', ') || 'Chưa phân chi nhánh'}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {invitations.length > 0 && (
              <section className="rounded-2xl border border-slate-200 bg-white p-6">
                <h2 className="text-lg font-semibold text-slate-900">Lời mời nhân viên</h2>
                <ul className="mt-3 grid gap-3">
                  {invitations.map((inv) => (
                    <li key={inv.id} className="rounded-xl border border-slate-200 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{inv.business.legalName}</span>
                        <span className={statusBadgeClass(inv.status)}>
                          {STATUS_LABELS[inv.status] ?? inv.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600">
                        Vị trí đề xuất: {inv.proposedAssignments.map((p) => p.position).join(', ')}
                      </p>
                      {inv.status === 'PENDING' && (
                        <form
                          method="post"
                          onSubmit={(e) => void handleRespond(inv.id, 'accept', e)}
                          className="mt-3 flex flex-wrap gap-2"
                        >
                          <input
                            name="token"
                            required
                            placeholder="Nhập mã xác nhận lời mời"
                            className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                          />
                          <button
                            type="submit"
                            disabled={pending}
                            className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                          >
                            Chấp nhận
                          </button>
                        </form>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          <section className="rounded-2xl border border-emerald-100 bg-white p-6 lg:col-span-2">
            <h2 className="text-lg font-semibold text-slate-900">Đăng ký doanh nghiệp mới</h2>
            <form method="post" onSubmit={handleRegister} className="mt-4 grid gap-3">
              <label className="grid gap-1 text-sm font-medium">
                Tên doanh nghiệp
                <input
                  name="legalName"
                  required
                  minLength={2}
                  maxLength={160}
                  placeholder="Công ty TNHH Thuê Xe Mẫu"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="grid gap-1 text-sm font-medium">
                Mã số doanh nghiệp / MST
                <input
                  name="taxCode"
                  required
                  minLength={8}
                  maxLength={20}
                  placeholder="0312345678"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="grid gap-1 text-sm font-medium">
                Địa chỉ đăng ký
                <input
                  name="registeredAddress"
                  required
                  minLength={5}
                  maxLength={250}
                  placeholder="123 Đường Mẫu, Quận 1, TP.HCM"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="grid gap-1 text-sm font-medium">
                Người đại diện
                <input
                  name="representativeName"
                  required
                  minLength={2}
                  maxLength={120}
                  placeholder="Trần Thị Đại Diện"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="grid gap-1 text-sm font-medium">
                Email liên hệ
                <input
                  name="contactEmail"
                  type="email"
                  placeholder="contact@example.invalid"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="grid gap-1 text-sm font-medium">
                Số điện thoại liên hệ
                <input
                  name="contactPhone"
                  placeholder="0901234567"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <button
                type="submit"
                disabled={pending}
                className="mt-2 min-h-11 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                Gửi đăng ký doanh nghiệp
              </button>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
