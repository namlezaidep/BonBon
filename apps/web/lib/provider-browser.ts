import {sendAccountAction, sessionLock} from '@/lib/auth-browser';

export const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Bản nháp',
  PENDING: 'Chờ xét duyệt',
  UNDER_REVIEW: 'Đang xét duyệt',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Đã từ chối',
  NEEDS_RESUBMISSION: 'Cần bổ sung',
  REVOKED: 'Đã thu hồi',
  SUSPENDED: 'Tạm ngừng',
  ACTIVE: 'Đang hoạt động',
  INACTIVE: 'Ngừng hoạt động',
  ACCEPTED: 'Đã chấp nhận',
  DECLINED: 'Đã từ chối',
  CANCELLED: 'Đã hủy',
  EXPIRED: 'Đã hết hạn',
};

export const POSITION_LABELS: Record<string, string> = {
  OWNER: 'Chủ doanh nghiệp (OWNER)',
  MANAGER: 'Quản lý (MANAGER)',
  VEHICLE_MANAGER: 'Quản lý xe (VEHICLE_MANAGER)',
  BOOKING_STAFF: 'Nhân viên đặt xe (BOOKING_STAFF)',
  HANDOVER_STAFF: 'Nhân viên bàn giao (HANDOVER_STAFF)',
};

export const HOST_DOC_LABELS: Record<string, string> = {
  IDENTITY_VERIFICATION_REF: 'Tham chiếu xác minh danh tính',
  VEHICLE_REGISTRATION_REF: 'Tham chiếu giấy đăng ký xe',
  OWNERSHIP_OR_RIGHT_TO_RENT_REF: 'Bằng chứng sở hữu / quyền cho thuê',
  SUPPORTING_EVIDENCE_REF: 'Tài liệu bổ sung khác',
};

export const BUSINESS_DOC_LABELS: Record<string, string> = {
  BUSINESS_REGISTRATION_REF: 'Giấy đăng ký doanh nghiệp (tham chiếu)',
  LEGAL_REPRESENTATIVE_REF: 'Hồ sơ người đại diện pháp luật',
  BUSINESS_RIGHT_TO_OPERATE_REF: 'Quyền kinh doanh vận tải / cho thuê',
  VEHICLE_EXPLOITATION_RIGHT_REF: 'Quyền khai thác xe',
  SUPPORTING_EVIDENCE_REF: 'Tài liệu bổ sung khác',
};

export function statusBadgeClass(status: string): string {
  switch (status) {
    case 'APPROVED':
    case 'ACTIVE':
    case 'ACCEPTED':
      return 'inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-900';
    case 'PENDING':
    case 'UNDER_REVIEW':
    case 'NEEDS_RESUBMISSION':
      return 'inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900';
    case 'REJECTED':
    case 'REVOKED':
    case 'SUSPENDED':
    case 'INACTIVE':
    case 'DECLINED':
    case 'EXPIRED':
      return 'inline-flex items-center rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-900';
    default:
      return 'inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800';
  }
}

export function syntheticSha256(seed: string): string {
  // Deterministic non-secret client placeholder generator only used when user submits synthetic ref metadata.
  let h1 = 0xdeadbeef ^ seed.length;
  let h2 = 0x41c6ce57 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  const part = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  return (part(h1) + part(h2)).repeat(4);
}

export async function providerFetch(
  path: string,
  options: {method?: 'GET' | 'POST' | 'PATCH'; body?: unknown} = {},
): Promise<Response> {
  const method = options.method ?? 'GET';
  const exec = () =>
    fetch('/api/providers/' + path, {
      method,
      cache: 'no-store',
      headers: {
        ...(method === 'GET' ? {} : {'X-BonBon-Action': '1'}),
        ...(options.body === undefined ? {} : {'Content-Type': 'application/json'}),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });

  const initial = await exec();
  if (initial.status !== 401) return initial;

  return sessionLock(async () => {
    const refreshed = await sendAccountAction('refresh');
    if (!refreshed.ok) return refreshed;
    return exec();
  });
}

export function mapApiError(status: number): string {
  if (status === 400) return 'Dữ liệu nhập chưa hợp lệ. Vui lòng kiểm tra lại.';
  if (status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
  if (status === 403) return 'Bạn không có quyền thực hiện thao tác này.';
  if (status === 404) return 'Không tìm thấy dữ liệu yêu cầu.';
  if (status === 409) return 'Thao tác bị xung đột với trạng thái hiện tại hoặc dữ liệu đã tồn tại.';
  return 'Không thể thực hiện thao tác lúc này. Vui lòng thử lại.';
}
