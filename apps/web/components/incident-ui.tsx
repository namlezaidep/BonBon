'use client';

import {useRouter} from 'next/navigation';
import {useCallback, useEffect, useState, type FormEvent, type ReactNode} from 'react';
import {loadSession} from '@/lib/auth-browser';

export const labels: Record<string, string> = {
  TRAFFIC_ACCIDENT: 'Tai nạn giao thông', VEHICLE_COLLISION: 'Va chạm xe', VEHICLE_DAMAGE: 'Hư hỏng xe', MECHANICAL_FAILURE: 'Lỗi kỹ thuật',
  TIRE_OR_WHEEL_ISSUE: 'Lốp hoặc bánh xe', THEFT_OR_LOSS: 'Mất cắp hoặc thất lạc', DOCUMENT_OR_ACCESSORY_ISSUE: 'Giấy tờ hoặc phụ kiện',
  SAFETY_ISSUE: 'Nguy cơ an toàn', OTHER: 'Khác',
  LOW: 'Thấp', MEDIUM: 'Trung bình', HIGH: 'Cao', CRITICAL: 'Nghiêm trọng',
  REPORTED: 'Đã báo', ACKNOWLEDGED: 'Đã tiếp nhận', TRIAGED: 'Đã phân loại', INVESTIGATING: 'Đang xác minh', WAITING_FOR_EVIDENCE: 'Chờ bằng chứng',
  WAITING_FOR_PROVIDER: 'Chờ nhà cung cấp', WAITING_FOR_CUSTOMER: 'Chờ khách hàng', INSURANCE_REVIEW: 'Đang làm việc với bảo hiểm',
  RESOLUTION_PENDING: 'Chờ ghi nhận kết quả', RESOLVED: 'Đã có kết quả', CLOSED: 'Đã đóng', REOPENED: 'Đã mở lại', CANCELLED: 'Đã hủy',
  YES: 'Có', NO: 'Không', UNKNOWN: 'Chưa rõ', NONE_REPORTED: 'Không ghi nhận người bị thương',
  EXACT: 'Chính xác', ESTIMATED: 'Ước lượng',
  UNDER_INSPECTION: 'Đang kiểm tra', TEMPORARILY_UNAVAILABLE: 'Tạm ngừng phục vụ', REPAIRING: 'Đang sửa chữa', SAFETY_REVIEW_REQUIRED: 'Cần đánh giá an toàn',
  NOT_ASSESSED: 'Chưa đánh giá', UNDER_REVIEW: 'Đang xem xét', DETERMINED_BY_AUTHORIZED_PARTY: 'Bên có thẩm quyền đã xác định', DISPUTED: 'Đang tranh chấp',
  INSURANCE_PROVIDER: 'Đơn vị bảo hiểm', COMPETENT_AUTHORITY: 'Cơ quan có thẩm quyền', PARTY_AGREEMENT: 'Thỏa thuận giữa các bên', BONBON_CASE_CLOSURE: 'BonBon kết thúc hồ sơ',
  MANDATORY_LIABILITY: 'Trách nhiệm dân sự bắt buộc', VOLUNTARY_MOTOR: 'Vật chất xe tự nguyện',
  DRAFT: 'Bản nháp', READY_TO_SUBMIT: 'Sẵn sàng gửi', SUBMITTED: 'Đã gửi', MORE_INFORMATION_REQUIRED: 'Cần bổ sung', APPROVED: 'Được chấp thuận',
  PARTIALLY_APPROVED: 'Chấp thuận một phần', REJECTED: 'Từ chối', PAID: 'Đã nhận tiền', FINALIZED: 'Đã chốt',
  PENDING: 'Chờ kiểm tra', VERIFIED: 'Đã xác minh tài liệu', REQUIRES_REVIEW: 'Cần kiểm tra lại', EXPIRED: 'Hết hiệu lực',
  VEHICLE_PHOTO: 'Ảnh xe', DAMAGE_PHOTO: 'Ảnh hư hỏng', POLICE_REPORT: 'Biên bản cơ quan chức năng', INSURANCE_DOCUMENT: 'Tài liệu bảo hiểm',
  REPAIR_ESTIMATE: 'Báo giá sửa chữa', REPAIR_INVOICE: 'Hóa đơn sửa chữa', WITNESS_STATEMENT: 'Lời khai nhân chứng', OTHER_DOCUMENT: 'Tài liệu khác',
  TOWING: 'Chi phí kéo xe', OTHER_COST: 'Chi phí khác', CUSTOMER_PAYMENT: 'Khách hàng đã trả', PROVIDER_CONTRIBUTION: 'Nhà cung cấp đóng góp',
  INFORMATION_ADDED: 'Bổ sung thông tin', STATUS_CHANGED: 'Chuyển trạng thái', SEVERITY_CHANGED: 'Đổi mức độ', ASSIGNED: 'Phân công',
  EVIDENCE_REQUESTED: 'Yêu cầu bằng chứng', EVIDENCE_ADDED: 'Thêm bằng chứng', RESOLUTION_RECORDED: 'Ghi nhận kết quả', ESCALATED: 'Chuyển cấp xử lý',
  CLAIM_CREATED: 'Mở hồ sơ bảo hiểm', CLAIM_STATUS_CHANGED: 'Hồ sơ bảo hiểm có cập nhật', COST_RECORDED: 'Ghi nhận chi phí',
  RECOVERY_RECORDED: 'Ghi nhận khoản thu', DEDUCTION_PROPOSED: 'Đề xuất khấu trừ cọc', VEHICLE_LOCKED: 'Khóa xe', VEHICLE_STATE_CHANGED: 'Cập nhật tình trạng xe', VEHICLE_RELEASED: 'Mở khóa xe',
  CUSTOMER: 'Khách hàng', PROVIDER: 'Nhà cung cấp', STAFF: 'BonBon', FINANCE: 'Tài chính', INTERNAL_CONTROL: 'Kiểm soát nội bộ', SYSTEM: 'Hệ thống', BONBON: 'BonBon',
};
export const name = (value?: string | null) => (value ? labels[value] ?? value : '—');
export const money = (value?: string | null) => (value == null ? '—' : BigInt(value).toLocaleString('vi-VN') + ' ₫');
export const dateTime = (value?: string | null) => value
  ? new Intl.DateTimeFormat('vi-VN', {timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short'}).format(new Date(value)) : '—';
/** datetime-local values are entered in Vietnam time, whatever the device is set to. */
export const vietnamIso = (value: string) => new Date(value + ':00+07:00').toISOString();

export async function api<T = any>(path: string, body?: object | FormData, method: 'GET' | 'POST' | 'PATCH' = body ? 'POST' : 'GET'): Promise<T> {
  const form = body instanceof FormData;
  const init: RequestInit = {cache: 'no-store', method, ...(body ? {
    headers: {'X-BonBon-Action': '1', ...(form ? {} : {'Content-Type': 'application/json'})}, body: form ? body : JSON.stringify(body),
  } : {})};
  let res = await fetch('/api/incidents/' + path, init);
  if (res.status === 401 && (await loadSession()).ok) res = await fetch('/api/incidents/' + path, init);
  if (!res.ok) throw new Error(String(res.status));
  return res.json() as Promise<T>;
}

export function friendly(error: unknown) {
  switch (error instanceof Error ? error.message : '') {
    case '400': return 'Thông tin hoặc tệp chưa hợp lệ. Hãy kiểm tra lại nội dung đã nhập.';
    case '401': return 'Phiên đăng nhập đã hết. Hãy đăng nhập lại.';
    case '403': return 'Tài khoản không có quyền thực hiện thao tác này.';
    case '404': return 'Không tìm thấy hồ sơ trong phạm vi quyền của bạn.';
    case '409': return 'Hồ sơ vừa thay đổi hoặc chưa đủ điều kiện cho thao tác này. Hãy tải lại và kiểm tra.';
    case '413': return 'Tệp vượt quá 4 MB.';
    case '429': return 'Bạn thao tác quá nhanh. Hãy thử lại sau ít phút.';
    default: return 'Chưa gửi được yêu cầu. Hãy thử lại.';
  }
}

export function useResource<T = any>(path: string) {
  const router = useRouter();
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setData(await api<T>(path)); setError(''); }
    catch (e) {
      if (e instanceof Error && e.message === '401') router.replace('/dang-nhap');
      else setError(friendly(e));
    }
  }, [path, router]);
  useEffect(() => { void load(); }, [load]);
  return {data, error, load};
}

export type Field = {
  name: string; label: string; type?: 'text' | 'area' | 'select' | 'date' | 'datetime' | 'amount' | 'file';
  options?: readonly (string | {value: string; label: string})[]; optional?: boolean; value?: string; min?: number; max?: number;
};

export function FieldInput({field}: {field: Field}) {
  const common = {name: field.name, required: !field.optional, defaultValue: field.value};
  return <label>{field.label}{field.optional && ' (không bắt buộc)'}
    {field.type === 'select' ? <select {...common}>
      {(field.optional || field.value === undefined) && <option value="">Chọn</option>}
      {field.options?.map((o) => typeof o === 'string' ? <option key={o} value={o}>{name(o)}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
      : field.type === 'area' ? <textarea {...common} rows={3} minLength={field.min ?? 5} maxLength={field.max ?? 500}/>
      : field.type === 'file' ? <input name={field.name} type="file" required accept="image/jpeg,image/png,image/webp,application/pdf"/>
      : field.type === 'date' ? <input {...common} type="date"/>
      : field.type === 'datetime' ? <input {...common} type="datetime-local"/>
      : field.type === 'amount' ? <input {...common} inputMode="numeric" pattern="[1-9][0-9]{0,17}" title="Số tiền nguyên, đơn vị đồng"/>
      : <input {...common} type="text" minLength={field.min ?? 2} maxLength={field.max ?? 200}/>}
  </label>;
}

export function readFields(form: HTMLFormElement, fields: Field[]) {
  const data = new FormData(form);
  return Object.fromEntries(fields.filter((f) => f.type !== 'file').map((f) => {
    const value = String(data.get(f.name) ?? '').trim();
    return [f.name, value && f.type === 'datetime' ? vietnamIso(value) : value] as const;
  }).filter(([, value]) => value));
}

/** One collapsed action: its fields, a button and its own error, so a failure shows next to what failed. */
export function Action({title, fields, submit, onSubmit, children, confirm}: {
  title: string; fields: Field[]; submit: string; confirm?: string; children?: ReactNode;
  onSubmit: (values: Record<string, string>, form: HTMLFormElement) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true); setError('');
    try { await onSubmit(readFields(form, fields), form); form.reset(); }
    catch (e) { setError(friendly(e)); }
    finally { setBusy(false); }
  }
  return <details className="incident-action"><summary>{title}</summary>
    <form onSubmit={send} aria-label={title}>
      {children}
      <div className="vehicle-fields">{fields.map((field) => <FieldInput key={field.name} field={field}/>)}</div>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? 'Đang gửi…' : submit}</button>
    </form>
  </details>;
}

export function Facts({rows}: {rows: [string, ReactNode][]}) {
  return <dl className="vehicle-fields">{rows.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value || '—'}</dd></div>)}</dl>;
}
export const fileUrl = (id: string) => `/api/incidents/case-evidence/${id}/content`;
