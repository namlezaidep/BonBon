'use client';

import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import Link from 'next/link';
import {
  HOST_DOC_LABELS,
  mapApiError,
  providerFetch,
  STATUS_LABELS,
  statusBadgeClass,
  syntheticSha256,
} from '@/lib/provider-browser';

interface HostDoc {
  id: string;
  kind: string;
  displayLabel: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

interface HostHistory {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  reason: string | null;
  at: string;
}

interface HostVerification {
  id: string;
  version: number;
  status: string;
  applicantNote: string | null;
  decisionReason: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  documents: HostDoc[];
  history: HostHistory[];
}

interface HostProfile {
  id: string;
  providerId: string;
  legalFullName: string;
  city: string | null;
  bio: string | null;
  registrationStatus: string;
  verificationStatus: string;
  submittedAt: string | null;
  verifiedAt: string | null;
  verifiedContacts: {kind: string; masked: string; verifiedAt: string}[];
  verifications: HostVerification[];
}

export function HostPortal() {
  const router = useRouter();
  const [host, setHost] = useState<HostProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [notRegistered, setNotRegistered] = useState(false);
  const [pending, setPending] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await providerFetch('hosts/me');
      if (res.status === 401) {
        router.replace('/dang-nhap');
        return;
      }
      if (res.status === 404) {
        setHost(null);
        setNotRegistered(true);
        return;
      }
      if (!res.ok) throw new Error('LOAD_FAILED');
      setHost((await res.json()) as HostProfile);
      setNotRegistered(false);
    } catch {
      setErrorMsg('Không tải được hồ sơ chủ xe. Vui lòng thử lại.');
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
      const res = await providerFetch('hosts/register', {
        method: 'POST',
        body: {
          legalFullName: String(data.get('legalFullName') || ''),
          city: String(data.get('city') || '') || undefined,
          bio: String(data.get('bio') || '') || undefined,
        },
      });
      if (!res.ok) {
        setErrorMsg(mapApiError(res.status));
        return;
      }
      form.reset();
      setStatusMsg('Đăng ký hồ sơ C2C Host thành công. Hãy tạo hồ sơ xác minh và bổ sung tài liệu.');
      await load();
    } catch {
      setErrorMsg('Lỗi kết nối khi đăng ký.');
    } finally {
      setPending(false);
    }
  }

  async function handleUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await providerFetch('hosts/me', {
        method: 'PATCH',
        body: {
          legalFullName: String(data.get('legalFullName') || '') || undefined,
          city: String(data.get('city') || '') || undefined,
          bio: String(data.get('bio') || '') || undefined,
        },
      });
      if (!res.ok) {
        setErrorMsg(mapApiError(res.status));
        return;
      }
      setStatusMsg('Đã cập nhật thông tin hồ sơ Host.');
      await load();
    } catch {
      setErrorMsg('Lỗi kết nối khi cập nhật.');
    } finally {
      setPending(false);
    }
  }

  async function handleCreateVerification() {
    setPending(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await providerFetch('hosts/me/verifications', {
        method: 'POST',
        body: {applicantNote: 'Gửi hồ sơ xác minh C2C Host'},
      });
      if (!res.ok) {
        setErrorMsg(mapApiError(res.status));
        return;
      }
      setStatusMsg('Đã tạo phiên bản hồ sơ xác minh mới.');
      await load();
    } catch {
      setErrorMsg('Lỗi kết nối khi tạo hồ sơ xác minh.');
    } finally {
      setPending(false);
    }
  }

  async function handleAddDocument(verificationId: string, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const kind = String(data.get('kind'));
    const displayLabel = String(data.get('displayLabel') || '').trim();
    const seed = `${verificationId}:${kind}:${Date.now()}`;
    const storageKey = `synthetic/host/${verificationId.slice(0, 8)}/${kind.toLowerCase()}-${Date.now()}.pdf`;
    setPending(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await providerFetch(`hosts/me/verifications/${verificationId}/documents`, {
        method: 'POST',
        body: {
          kind,
          displayLabel,
          storageKey,
          sha256: syntheticSha256(seed),
          mimeType: 'application/pdf',
          sizeBytes: 120000,
        },
      });
      if (!res.ok) {
        setErrorMsg(mapApiError(res.status));
        return;
      }
      form.reset();
      setStatusMsg('Đã bổ sung tài liệu tham chiếu (metadata giả lập).');
      await load();
    } catch {
      setErrorMsg('Không thể thêm tài liệu.');
    } finally {
      setPending(false);
    }
  }

  async function handleSubmitVerification(verificationId: string) {
    setPending(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await providerFetch(`hosts/me/verifications/${verificationId}/submit`, {
        method: 'POST',
        body: {},
      });
      if (!res.ok) {
        setErrorMsg(
          res.status === 400
            ? 'Cần bổ sung đủ 3 loại tài liệu bắt buộc (danh tính, đăng ký xe, quyền sở hữu/cho thuê) trước khi gửi.'
            : mapApiError(res.status),
        );
        return;
      }
      setStatusMsg('Đã gửi hồ sơ xác minh. Trạng thái hiện tại: Chờ nhân viên BonBon xét duyệt.');
      await load();
    } catch {
      setErrorMsg('Không gửi được hồ sơ xác minh.');
    } finally {
      setPending(false);
    }
  }

  const latest = host?.verifications[0] ?? null;
  const canCreateNew =
    !latest || ['REJECTED', 'NEEDS_RESUBMISSION', 'REVOKED'].includes(latest.status);

  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Chủ xe cá nhân (C2C Host)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Sử dụng chung tài khoản BonBon của bạn. Không tạo tài khoản mới và không lưu số CCCD thô.
          </p>
        </div>
        {host && (
          <div className="flex flex-wrap items-center gap-3">
            <span className={statusBadgeClass(host.verificationStatus)}>
              {STATUS_LABELS[host.verificationStatus] ?? host.verificationStatus}
            </span>
            <Link className="font-semibold text-emerald-800 underline" href={'/xe/nha-cung-cap/' + host.providerId}>Quản lý xe</Link>
            <Link className="font-semibold text-emerald-800 underline" href="/nha-cung-cap/yeu-cau-thue">Yêu cầu thuê xe</Link>
          </div>
        )}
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

      {loading && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600" role="status">
          Đang tải hồ sơ C2C Host…
        </div>
      )}

      {!loading && notRegistered && (
        <section className="rounded-2xl border border-emerald-100 bg-white p-6 shadow-xs">
          <h2 className="text-lg font-semibold text-slate-900">Đăng ký trở thành C2C Host</h2>
          <p className="mt-1 text-sm text-slate-600">
            Thông tin liên hệ sẽ được lấy từ tài khoản BonBon đã xác minh của bạn.
          </p>
          <form method="post" onSubmit={handleRegister} className="mt-5 grid gap-4">
            <label className="grid gap-1 text-sm font-medium text-slate-800">
              Họ tên theo giấy tờ
              <input
                name="legalFullName"
                required
                minLength={2}
                maxLength={120}
                placeholder="Nguyễn Văn Mẫu"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-700 focus:outline-none"
              />
            </label>
            <label className="grid gap-1 text-sm font-medium text-slate-800">
              Thành phố hoạt động
              <input
                name="city"
                maxLength={80}
                placeholder="TP. Hồ Chí Minh"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-700 focus:outline-none"
              />
            </label>
            <label className="grid gap-1 text-sm font-medium text-slate-800">
              Giới thiệu ngắn
              <textarea
                name="bio"
                rows={3}
                maxLength={500}
                placeholder="Mô tả kinh nghiệm và khu vực giao xe..."
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-700 focus:outline-none"
              />
            </label>
            <button
              type="submit"
              disabled={pending}
              className="mt-2 inline-flex min-h-11 items-center justify-center rounded-lg bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              Đăng ký làm C2C Host
            </button>
          </form>
        </section>
      )}

      {!loading && host && (
        <div className="grid gap-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-semibold text-slate-900">Thông tin hồ sơ Host</h2>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Họ tên theo giấy tờ</dt>
                <dd className="font-medium text-slate-900">{host.legalFullName}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Thành phố</dt>
                <dd className="font-medium text-slate-900">{host.city || 'Chưa cập nhật'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Liên hệ đã xác minh</dt>
                <dd className="font-medium text-slate-900">
                  {host.verifiedContacts.map((c) => c.masked).join(', ') || 'Chưa có'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Trạng thái đăng ký / xác minh</dt>
                <dd className="mt-0.5 flex flex-wrap gap-2">
                  <span className={statusBadgeClass(host.registrationStatus)}>
                    {STATUS_LABELS[host.registrationStatus] ?? host.registrationStatus}
                  </span>
                </dd>
              </div>
            </dl>
            <details className="mt-5 border-t border-slate-100 pt-4">
              <summary className="cursor-pointer text-sm font-semibold text-emerald-800">
                Cập nhật thông tin được phép
              </summary>
              <form method="post" onSubmit={handleUpdate} className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-sm font-medium">
                  Họ tên theo giấy tờ
                  <input
                    name="legalFullName"
                    defaultValue={host.legalFullName}
                    minLength={2}
                    maxLength={120}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                <label className="grid gap-1 text-sm font-medium">
                  Thành phố
                  <input
                    name="city"
                    defaultValue={host.city || ''}
                    maxLength={80}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                <label className="grid gap-1 text-sm font-medium sm:col-span-2">
                  Giới thiệu
                  <textarea
                    name="bio"
                    defaultValue={host.bio || ''}
                    rows={2}
                    maxLength={500}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={pending}
                    className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    Lưu thay đổi
                  </button>
                </div>
              </form>
            </details>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Hồ sơ xác minh C2C</h2>
                <p className="text-xs text-slate-600">
                  Bắt buộc 3 tài liệu tham chiếu trước khi gửi duyệt. Không tự động phê duyệt khi tải lên.
                </p>
              </div>
              {canCreateNew && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => void handleCreateVerification()}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {latest ? 'Tạo hồ sơ gửi lại' : 'Tạo hồ sơ xác minh'}
                </button>
              )}
            </div>

            {host.verifications.length === 0 ? (
              <p className="mt-4 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">
                Bạn chưa có hồ sơ xác minh nào. Nhấn &quot;Tạo hồ sơ xác minh&quot; để bắt đầu.
              </p>
            ) : (
              <div className="mt-4 grid gap-4">
                {host.verifications.map((verif) => (
                  <article key={verif.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold text-slate-900">Phiên bản #{verif.version}</h3>
                      <span className={statusBadgeClass(verif.status)}>
                        {STATUS_LABELS[verif.status] ?? verif.status}
                      </span>
                    </div>
                    {verif.decisionReason && (
                      <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
                        <strong>Phản hồi xét duyệt:</strong> {verif.decisionReason}
                      </p>
                    )}

                    <div className="mt-3">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Tài liệu đã đính kèm ({verif.documents.length})
                      </h4>
                      {verif.documents.length === 0 ? (
                        <p className="mt-1 text-sm text-slate-500">Chưa có tài liệu nào.</p>
                      ) : (
                        <ul className="mt-2 divide-y divide-slate-100 text-sm">
                          {verif.documents.map((doc) => (
                            <li key={doc.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                              <span className="font-medium text-slate-800">{doc.displayLabel}</span>
                              <span className="text-xs text-slate-500">
                                {HOST_DOC_LABELS[doc.kind] ?? doc.kind}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {['DRAFT', 'NEEDS_RESUBMISSION'].includes(verif.status) && (
                      <div className="mt-4 grid gap-4 border-t border-slate-100 pt-4">
                        <form
                          method="post"
                          onSubmit={(e) => void handleAddDocument(verif.id, e)}
                          className="grid gap-3 sm:grid-cols-3"
                        >
                          <select
                            name="kind"
                            required
                            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                          >
                            <option value="IDENTITY_VERIFICATION_REF">Xác minh danh tính</option>
                            <option value="VEHICLE_REGISTRATION_REF">Giấy đăng ký xe</option>
                            <option value="OWNERSHIP_OR_RIGHT_TO_RENT_REF">Quyền sở hữu / cho thuê</option>
                            <option value="SUPPORTING_EVIDENCE_REF">Tài liệu bổ sung</option>
                          </select>
                          <input
                            name="displayLabel"
                            required
                            minLength={2}
                            maxLength={160}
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
                              onClick={() => void handleSubmitVerification(verif.id)}
                              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                            >
                              Gửi hồ sơ chờ duyệt
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {verif.history.length > 0 && (
                      <details className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-600">
                        <summary className="cursor-pointer font-semibold">Lịch sử xử lý ({verif.history.length})</summary>
                        <ul className="mt-2 space-y-1">
                          {verif.history.map((h) => (
                            <li key={h.id}>
                              {new Date(h.at).toLocaleString('vi-VN')}:{' '}
                              <strong>{STATUS_LABELS[h.toStatus] ?? h.toStatus}</strong>
                              {h.reason ? ` — ${h.reason}` : ''}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
