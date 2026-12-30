'use client';

import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useRef, useState, type FormEvent} from 'react';
import {
  caseEvidenceKinds, claimStatuses, costKinds, decisionSources, incidentCategories, incidentStatuses, injuryStatuses, operationalStates,
  recoveryKinds, responsibilityStatuses, severities, shareableKinds, triState,
} from '@/lib/incident-options';
import {Action, api, dateTime, Facts, type Field, FieldInput, fileUrl, friendly, money, name, readFields, useResource} from './incident-ui';

type View = 'my' | 'provider' | 'staff' | 'finance';
const lists: Record<View, {path: string; title: string}> = {
  my: {path: 'incidents/my', title: 'Sự cố của tôi'}, provider: {path: 'provider/incidents', title: 'Sự cố trên xe của nhà cung cấp'},
  staff: {path: 'staff/incidents', title: 'Xử lý sự cố'}, finance: {path: 'finance/incidents', title: 'Đối soát chi phí sự cố'},
};

function SafetyNotice() {
  return <aside className="incident-safety" aria-label="Hướng dẫn an toàn">
    <strong>Ưu tiên an toàn của mọi người trước.</strong>
    <p>Nếu có người bị thương hoặc đang gặp nguy hiểm, hãy rời khỏi nơi nguy hiểm khi có thể và gọi 115 (cấp cứu), 113 (công an) hoặc 114 (cứu hỏa).</p>
    <p>BonBon không phải dịch vụ cứu hộ. Báo cáo này không tự động gọi cơ quan chức năng hay đơn vị bảo hiểm.</p>
  </aside>;
}

export function IncidentReportView({bookingId, vehicleId}: {bookingId?: string; vehicleId?: string}) {
  const router = useRouter();
  const requestKey = useRef('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const required: Field[] = [
    {name: 'category', label: 'Loại sự cố', type: 'select', options: incidentCategories},
    {name: 'severity', label: 'Mức độ ban đầu', type: 'select', options: severities},
    {name: 'vehicleDrivable', label: 'Xe còn chạy an toàn không?', type: 'select', options: triState, value: 'UNKNOWN'},
    {name: 'injuryStatus', label: 'Có người bị thương không?', type: 'select', value: 'UNKNOWN',
      options: [{value: 'REPORTED', label: 'Có'}, {value: 'NONE_REPORTED', label: 'Không'}, {value: 'UNKNOWN', label: 'Chưa rõ'}]},
  ];
  const extra: Field[] = [
    {name: 'occurredAt', label: 'Thời điểm xảy ra', type: 'datetime', optional: true},
    {name: 'location', label: 'Địa điểm', optional: true, max: 300},
    {name: 'authorityContacted', label: 'Đã báo cơ quan chức năng?', type: 'select', options: triState, optional: true},
    {name: 'insurerContacted', label: 'Đã báo đơn vị bảo hiểm?', type: 'select', options: triState, optional: true},
    {name: 'description', label: 'Mô tả', type: 'area', optional: true, min: 3, max: 2000},
  ];
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = readFields(event.currentTarget, [...required, ...extra]);
    setBusy(true); setError('');
    requestKey.current ||= crypto.randomUUID(); // a retry after a lost response returns the same incident
    try {
      const saved = await api('incidents', {...values, requestKey: requestKey.current, ...(bookingId ? {bookingId} : {vehicleId})});
      router.push('/su-co/' + saved.id);
    } catch (e) {
      if (e instanceof Error && e.message === '401') router.replace('/dang-nhap');
      setError(friendly(e)); setBusy(false);
    }
  }
  return <main className="vehicle-shell">
    <header className="vehicle-heading"><h1>Báo sự cố</h1><Link href="/su-co">Sự cố đã báo</Link></header>
    <SafetyNotice/>
    {!bookingId && !vehicleId ? <section className="vehicle-panel"><p>Mở chuyến thuê hoặc hồ sơ xe liên quan rồi chọn “Báo sự cố”.</p>
      <Link href="/yeu-cau-thue">Chuyến thuê của tôi</Link></section>
      : <form className="vehicle-panel" onSubmit={send}>
        <div className="vehicle-fields">{required.map((field) => <FieldInput key={field.name} field={field}/>)}</div>
        <details className="incident-action"><summary>Thêm chi tiết, có thể bổ sung sau</summary>
          <div className="vehicle-fields">{extra.map((field) => <FieldInput key={field.name} field={field}/>)}</div>
        </details>
        <p className="catalog-muted">Bạn thêm được ảnh và PDF ngay sau khi gửi. Báo cáo không phải là nhận lỗi và không tự trừ tiền cọc.</p>
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? 'Đang gửi…' : 'Gửi báo cáo sự cố'}</button>
      </form>}
  </main>;
}

export function IncidentListView({view}: {view: View}) {
  const [filter, setFilter] = useState('');
  const {data, error} = useResource(`${lists[view].path}?limit=20${filter}`);
  const internal = view === 'staff' || view === 'finance';
  const fields: Field[] = [
    {name: 'status', label: 'Trạng thái', type: 'select', options: incidentStatuses, optional: true},
    {name: 'severity', label: 'Mức độ', type: 'select', options: severities, optional: true},
    {name: 'locked', label: 'Khóa an toàn', type: 'select', options: [{value: '1', label: 'Xe đang bị khóa'}], optional: true},
  ];
  return <main className="vehicle-shell">
    <header className="vehicle-heading"><h1>{lists[view].title}</h1>
      {view === 'my' && <Link href="/nha-cung-cap/su-co">Tôi là nhà cung cấp</Link>}
      {data?.viewerRole === 'STAFF' && <Link href="/staff/bao-hiem">Tài liệu bảo hiểm chờ kiểm tra</Link>}
    </header>
    {data?.viewerRole === 'INTERNAL_CONTROL' && <p className="catalog-muted">Chế độ kiểm soát nội bộ: chỉ xem, dữ liệu nhạy cảm đã được ẩn.</p>}
    {internal && <form className="vehicle-panel" onSubmit={(event) => {
      event.preventDefault();
      setFilter(Object.entries(readFields(event.currentTarget, fields)).map(([k, v]) => `&${k}=${v}`).join(''));
    }}>
      <div className="vehicle-fields">{fields.map((field) => <FieldInput key={field.name} field={field}/>)}</div>
      <button type="submit">Lọc danh sách</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p role="status">Đang tải…</p>}
    {data?.items.length === 0 && <p>Chưa có sự cố nào{filter ? ' khớp bộ lọc' : ''}.</p>}
    <ul className="booking-list">{data?.items.map((item: any) => <li key={item.id}>
      <div><Link href={'/su-co/' + item.id}>{item.incidentCode}</Link>
        <p>{name(item.category)} · {item.vehicleLabel}</p><p className="booking-code">{dateTime(item.createdAt)}{item.bookingCode && ` · ${item.bookingCode}`}</p></div>
      <div><strong>{name(item.status)}</strong><p>Mức độ: {name(item.severity)}</p>
        {item.locked && <p>Xe đang bị khóa an toàn</p>}{internal && item.escalatedAt && <p>Đã chuyển cấp xử lý</p>}</div>
    </li>)}</ul>
    {data?.next && <button onClick={() => setFilter(filter.replace(/&before=[^&]*/, '') + '&before=' + data.next)}>Xem trang tiếp</button>}
    {filter.includes('&before=') && <button onClick={() => setFilter(filter.replace(/&before=[^&]*/, ''))}>Về trang đầu</button>}
  </main>;
}

export function IncidentDetailView({id}: {id: string}) {
  const {data: d, error, load} = useResource('incidents/' + id);
  const [note, setNote] = useState('');
  if (!d) return <main className="vehicle-shell"><h1>Hồ sơ sự cố</h1>{error ? <p role="alert">{error}</p> : <p role="status">Đang tải…</p>}</main>;

  const role: string = d.viewerRole;
  const staff = role === 'STAFF', provider = role === 'PROVIDER';
  const open = !['CLOSED', 'CANCELLED'].includes(d.status);
  const party = ['CUSTOMER', 'PROVIDER', 'STAFF'].includes(role);
  const back = {CUSTOMER: '/su-co', PROVIDER: '/nha-cung-cap/su-co', STAFF: '/staff/su-co', FINANCE: '/finance/su-co', INTERNAL_CONTROL: '/internal-control/su-co'}[role]!;
  const evidenceOptions = d.evidence.map((e: any) => ({value: e.id, label: `${name(e.kind)}: ${e.label}`}));
  const send = (path: string, message: string, method: 'POST' | 'PATCH' = 'POST', extra: object = {version: d.version}) =>
    async (values: Record<string, string>) => {
      setNote('');
      await api(path, {...values, ...extra}, method);
      setNote(message); await load();
    };
  const reason: Field = {name: 'reason', label: 'Lý do', type: 'area'};

  return <main className="vehicle-shell">
    <header className="vehicle-heading">
      <div><p className="booking-code">{d.incidentCode}</p><h1>{name(d.category)}</h1></div><Link href={back}>Về danh sách</Link>
    </header>
    {role === 'INTERNAL_CONTROL' && <p className="catalog-muted">Chế độ kiểm soát nội bộ: chỉ xem, dữ liệu nhạy cảm đã được ẩn.</p>}
    {open && party && ['HIGH', 'CRITICAL'].includes(d.severity) && <SafetyNotice/>}
    {note && <p role="status">{note}</p>}
    {error && <p role="alert">{error}</p>}

    <section className="vehicle-panel"><h2>{name(d.status)}</h2>
      <Facts rows={[
        ['Mức độ', name(d.severity)], ['Xe', d.vehicleLabel], ['Chuyến thuê', d.bookingCode], ['Báo lúc', dateTime(d.createdAt)], ['Người báo', name(d.reporterRole)],
        ['Xảy ra lúc', d.occurredAt ? `${dateTime(d.occurredAt)} (${name(d.occurredPrecision)})` : 'Chưa rõ'], ['Địa điểm', d.location],
        ['Xe chạy an toàn', name(d.vehicleDrivable)], ['Người bị thương', d.injuryStatus === 'REPORTED' ? 'Có' : name(d.injuryStatus)],
        ['Đã báo cơ quan chức năng', name(d.authorityContacted)], ['Đã báo bảo hiểm', name(d.insurerContacted)], ['Trách nhiệm', name(d.responsibilityStatus)],
      ]}/>
      {d.description && <p>{d.description}</p>}
      {d.vehicleLocked && <p><strong>Xe đang bị khóa an toàn</strong> và không nhận chuyến mới.</p>}
      {staff && d.escalatedAt && <p>Đã chuyển cấp lúc {dateTime(d.escalatedAt)}.</p>}
      {party && open && d.status !== 'RESOLVED' && <Action title="Bổ sung thông tin" submit="Gửi bổ sung" onSubmit={send('incidents/' + id, 'Đã bổ sung thông tin.', 'PATCH')} fields={[
        {name: 'note', label: 'Nội dung bổ sung', type: 'area', optional: true, min: 3, max: 2000}, {name: 'location', label: 'Địa điểm', optional: true, max: 300},
        {name: 'vehicleDrivable', label: 'Xe còn chạy an toàn không?', type: 'select', options: triState, optional: true},
        {name: 'injuryStatus', label: 'Người bị thương', type: 'select', options: injuryStatuses, optional: true},
        {name: 'authorityContacted', label: 'Đã báo cơ quan chức năng?', type: 'select', options: triState, optional: true},
        {name: 'insurerContacted', label: 'Đã báo bảo hiểm?', type: 'select', options: triState, optional: true},
      ]}/>}
    </section>

    {staff && <StaffActions d={d} send={send} reason={reason} evidenceOptions={evidenceOptions}/>}
    {(staff || provider) && open && <AssignAction id={id} scope={staff ? 'BONBON' : 'PROVIDER'} done={async () => {setNote('Đã phân công.'); await load();}}/>}

    <section className="vehicle-panel"><h2>Bằng chứng</h2>
      {d.evidence.length === 0 && <p>Chưa có bằng chứng.</p>}
      <ul>{d.evidence.map((e: any) => <li key={e.id}>
        <strong>{e.label}</strong> · {name(e.kind)} · {dateTime(e.createdAt)}
        {d.evidence.some((other: any) => other.supersedesId === e.id) && ' · đã có bản mới hơn'}
        <p className="booking-code">SHA-256 {e.sha256}</p>
        {e.downloadable ? <a href={fileUrl(e.id)}>Tải tệp</a> : <span className="catalog-muted">Không có quyền tải</span>}
      </li>)}</ul>
      {party && open && <Action title="Thêm ảnh hoặc PDF" submit="Tải lên" onSubmit={async (values, form) => {
        const body = new FormData();
        for (const [key, value] of Object.entries(values)) body.append(key, value);
        body.append('file', new FormData(form).get('file')!); // last, so the server knows the fields before the bytes
        await api(`incidents/${id}/evidence`, body);
        setNote('Đã lưu bằng chứng.'); await load();
      }} fields={[
        {name: 'kind', label: 'Loại bằng chứng', type: 'select', options: caseEvidenceKinds}, {name: 'label', label: 'Tên bằng chứng', min: 3, max: 120},
        {name: 'supersedesId', label: 'Thay cho bản', type: 'select', options: evidenceOptions, optional: true}, {name: 'file', label: 'Tệp', type: 'file'},
      ]}><p className="catalog-muted">Nhận JPG, PNG, WebP hoặc PDF, tối đa 4 MB. Chưa hỗ trợ video. Tệp đã tải lên không thể xóa hay sửa.</p></Action>}
    </section>

    {(staff || provider || role === 'INTERNAL_CONTROL') && <SafetyPanel d={d} send={send} reason={reason} evidenceOptions={evidenceOptions}/>}
    <ClaimPanel d={d} reload={load} setNote={setNote} evidenceOptions={evidenceOptions}/>
    {role !== 'CUSTOMER' && <MoneyPanel d={d} reload={load} setNote={setNote} evidenceOptions={evidenceOptions}/>}

    {d.resolutions.length > 0 && <section className="vehicle-panel"><h2>Kết quả đã ghi nhận</h2><ul>{d.resolutions.map((r: any) => <li key={r.id}>
      <p>{r.summary}</p><p>{name(r.decisionSource)}: {r.decidedBy} · {dateTime(r.decidedAt)}</p><p>Căn cứ: {r.basis}</p>
      <p>Trách nhiệm: {name(r.responsibilityStatus)}{r.compensationAmount && ` · Số tiền theo quyết định: ${money(r.compensationAmount)}`}</p></li>)}</ul></section>}
    {d.notifications.length > 0 && <section className="vehicle-panel"><h2>Thông báo gửi cho bạn</h2><ul>{d.notifications.map((n: any) => <li key={n.id}>
      <strong>{n.subject}</strong><p>{n.body}</p><p className="booking-code">{dateTime(n.createdAt)}</p></li>)}</ul></section>}
    <section className="vehicle-panel"><h2>Lịch sử xử lý</h2><ol>{d.events.map((e: any) => <li key={e.id}>
      <strong>{name(e.action)}</strong>{e.toStatus && e.toStatus !== e.action && ` · ${name(e.toStatus)}`} · {name(e.actorRole)}
      {e.reason && <p>{e.reason}</p>}<p className="booking-code">{dateTime(e.createdAt)}</p></li>)}</ol></section>
  </main>;
}

type Send = (path: string, message: string, method?: 'POST' | 'PATCH', extra?: object) => (values: Record<string, string>) => Promise<void>;
type PanelProps = {d: any; send: Send; reason: Field; evidenceOptions: {value: string; label: string}[]};

function StaffActions({d, send, reason, evidenceOptions}: PanelProps) {
  const path = `incidents/${d.id}/`;
  const triage = d.nextStatuses.includes('TRIAGED');
  const moves = d.nextStatuses.filter((s: string) => s !== 'TRIAGED');
  const asks = d.nextStatuses.some((s: string) => s.startsWith('WAITING_FOR_')) || d.status.startsWith('WAITING_FOR_');
  return <section className="vehicle-panel"><h2>Xử lý hồ sơ</h2>
    {triage && <Action title="Phân loại sự cố" submit="Lưu phân loại" onSubmit={send(path + 'triage', 'Đã phân loại sự cố.')} fields={[
      {name: 'category', label: 'Loại sự cố', type: 'select', options: incidentCategories, value: d.category},
      {name: 'severity', label: 'Mức độ', type: 'select', options: severities, value: d.severity}, reason]}/>}
    {moves.length > 0 && <Action title="Chuyển trạng thái" submit="Cập nhật trạng thái" onSubmit={send(path + 'status', 'Đã cập nhật trạng thái.')} fields={[
      {name: 'status', label: 'Trạng thái mới', type: 'select', options: moves}, reason]}/>}
    {!triage && !['CLOSED', 'CANCELLED'].includes(d.status) && <Action title="Đổi mức độ" submit="Lưu mức độ" onSubmit={send(path + 'severity', 'Đã đổi mức độ.')} fields={[
      {name: 'severity', label: 'Mức độ', type: 'select', options: severities.filter((s) => s !== d.severity)}, reason]}/>}
    {asks && <Action title="Yêu cầu bằng chứng" submit="Gửi yêu cầu" onSubmit={send(path + 'evidence-requests', 'Đã gửi yêu cầu bằng chứng.')} fields={[
      {name: 'party', label: 'Bên cần bổ sung', type: 'select', options: d.bookingId ? ['CUSTOMER', 'PROVIDER'] : ['PROVIDER']},
      {name: 'message', label: 'Nội dung cần bổ sung', type: 'area'}]}/>}
    {d.status === 'RESOLUTION_PENDING' && <Action title="Ghi nhận kết quả" submit="Lưu kết quả" onSubmit={send(path + 'resolutions', 'Đã ghi nhận kết quả.')} fields={[
      {name: 'decisionSource', label: 'Nguồn quyết định', type: 'select', options: decisionSources}, {name: 'decidedBy', label: 'Bên ra quyết định'},
      {name: 'decidedAt', label: 'Thời điểm quyết định', type: 'datetime'},
      {name: 'responsibilityStatus', label: 'Trách nhiệm theo quyết định', type: 'select', options: responsibilityStatuses, value: 'NOT_ASSESSED'},
      {name: 'evidenceId', label: 'Bằng chứng của quyết định', type: 'select', options: evidenceOptions},
      {name: 'compensationAmount', label: 'Số tiền ghi trong quyết định', type: 'amount', optional: true},
      {name: 'summary', label: 'Tóm tắt kết quả', type: 'area', max: 2000}, {name: 'basis', label: 'Căn cứ', type: 'area', max: 1000},
    ]}><p className="catalog-muted">Chỉ ghi lại quyết định đã có. BonBon không tự phân định lỗi hay đặt mức bồi thường.</p></Action>}
    {d.affectedBookings.length > 0 && <><h3>Chuyến thuê sắp tới có thể bị ảnh hưởng</h3><ul>{d.affectedBookings.map((b: any) => <li key={b.id}>{b.code} · {dateTime(b.startAt)}</li>)}</ul>
      <p className="catalog-muted">Hệ thống không tự hủy hay hoàn tiền. Cần người phụ trách liên hệ và xử lý.</p></>}
    {d.notificationDelivery.length > 0 && <p className="catalog-muted">Thông báo: {d.notificationDelivery.map((n: any) => `${n.channel} ${n.status} ${n.count}`).join(' · ')}</p>}
  </section>;
}

function AssignAction({id, scope, done}: {id: string; scope: string; done: () => Promise<void>}) {
  const [people, setPeople] = useState<{value: string; label: string}[]>();
  const [denied, setDenied] = useState(false);
  if (denied) return null;
  if (!people) return <button onClick={() => void api(`incidents/${id}/assignable`)
    .then((r) => setPeople(r.items.map((p: any) => ({value: p.id, label: p.self ? `Tôi (${p.label})` : p.label})))).catch(() => setDenied(true))}>Phân công người phụ trách</button>;
  return <section className="vehicle-panel"><Action title="Phân công người phụ trách" submit="Lưu phân công" onSubmit={async (values) => {
    await api(`incidents/${id}/assignments`, {...values, scope}); await done();
  }} fields={[{name: 'assigneeId', label: 'Người phụ trách', type: 'select', options: people}, {name: 'reason', label: 'Lý do phân công', type: 'area'}]}/></section>;
}

function SafetyPanel({d, send, reason, evidenceOptions}: PanelProps) {
  const active = d.safetyFlags.find((f: any) => !f.releasedAt);
  const act = d.viewerRole !== 'INTERNAL_CONTROL';
  const state: Field = {name: 'operationalState', label: 'Tình trạng xe', type: 'select', options: operationalStates};
  return <section className="vehicle-panel"><h2>An toàn xe</h2>
    {d.safetyFlags.length === 0 && <p>Sự cố này chưa khóa xe.</p>}
    <ul>{d.safetyFlags.map((f: any) => <li key={f.id}><strong>{name(f.operationalState)}</strong> · {f.releasedAt ? 'đã mở khóa' : 'đang khóa'}{f.automatic && ' · tự động'}
      <p>{f.reason}</p>{f.releaseReason && <p>Mở khóa: {f.releaseReason}</p>}<p className="booking-code">{dateTime(f.createdAt)}</p></li>)}</ul>
    {act && !active && !['CLOSED', 'CANCELLED'].includes(d.status) && <Action title="Khóa xe vì lý do an toàn" submit="Khóa xe" onSubmit={send(`incidents/${d.id}/safety-flags`, 'Đã khóa xe.', 'POST', {})} fields={[state, reason]}/>}
    {act && active && <Action title="Cập nhật tình trạng xe" submit="Lưu tình trạng" onSubmit={send(`safety-flags/${active.id}/state`, 'Đã cập nhật tình trạng xe.', 'POST', {})} fields={[state, reason]}/>}
    {d.viewerRole === 'STAFF' && active && <Action title="Mở khóa xe" submit="Xác nhận mở khóa" onSubmit={send(`safety-flags/${active.id}/release`, 'Đã mở khóa của sự cố này.', 'POST', {})}
      fields={[{name: 'evidenceId', label: 'Bằng chứng xe đã an toàn', type: 'select', options: evidenceOptions}, reason]}/>}
    {active && <p className="catalog-muted">Đóng hồ sơ sự cố không tự mở khóa xe. Chỉ nhân viên BonBon độc lập được mở khóa, kèm bằng chứng.</p>}
  </section>;
}

function ClaimPanel({d, reload, setNote, evidenceOptions}: {d: any; reload: () => Promise<void>; setNote: (s: string) => void; evidenceOptions: PanelProps['evidenceOptions']}) {
  const staff = d.viewerRole === 'STAFF';
  const [policies, setPolicies] = useState<any[]>();
  const [error, setError] = useState('');
  const key = useRef('');
  const canOpen = staff && !['REPORTED', 'ACKNOWLEDGED', 'RESOLVED', 'CLOSED', 'CANCELLED'].includes(d.status);
  if (!d.claims.length && !canOpen) return null;
  return <section className="vehicle-panel"><h2>Hồ sơ bảo hiểm</h2>
    <p className="catalog-muted">BonBon chỉ ghi nhận trao đổi với đơn vị bảo hiểm. Quyền lợi bảo hiểm do đơn vị bảo hiểm quyết định.</p>
    {d.claims.map((claim: any) => staff ? <StaffClaim key={claim.id + claim.version} id={claim.id} documents={d.evidence.filter((e: any) => e.kind === 'INSURANCE_DOCUMENT')}
      done={async () => {setNote('Đã cập nhật hồ sơ bảo hiểm.'); await reload();}}/>
      : <div key={claim.id}><strong>{claim.claimCode}</strong> · {name(claim.status)}
        {claim.version && <p>Yêu cầu {money(claim.claimedAmount)} · Chấp thuận {money(claim.confirmedAmount)} · Đã nhận {money(claim.receivedAmount)}</p>}</div>)}
    {error && <p role="alert">{error}</p>}
    {canOpen && !policies && <button onClick={() => void api(`vehicles/${d.vehicleId}/insurance-policies`).then((r) => setPolicies(r.items)).catch((e) => setError(friendly(e)))}>Mở hồ sơ bảo hiểm mới</button>}
    {canOpen && policies && (policies.some((p) => p.verifiedAt) ? <Action title="Hồ sơ bảo hiểm mới" submit="Tạo hồ sơ" onSubmit={async (values) => {
      key.current ||= crypto.randomUUID();
      await api(`incidents/${d.id}/claims`, {...values, requestKey: key.current});
      key.current = ''; setNote('Đã tạo hồ sơ bảo hiểm.'); await reload();
    }} fields={[
      {name: 'policyId', label: 'Tài liệu bảo hiểm đã xác minh', type: 'select', options: policies.filter((p) => p.verifiedAt)
        .map((p) => ({value: p.id, label: `${p.insurerName} · ${p.policyNumber} · ${p.effectiveDate} đến ${p.expirationDate}`}))},
      {name: 'claimedAmount', label: 'Số tiền yêu cầu', type: 'amount', optional: true}, {name: 'notes', label: 'Ghi chú', type: 'area', optional: true, min: 3, max: 1000},
    ]}/> : <p>Xe chưa có tài liệu bảo hiểm đã xác minh.</p>)}
    {canOpen && evidenceOptions.length === 0 && <p className="catalog-muted">Cần ít nhất một bằng chứng trước khi gửi hồ sơ bảo hiểm.</p>}
  </section>;
}

function StaffClaim({id, documents, done}: {id: string; documents: any[]; done: () => Promise<void>}) {
  const {data: c, error} = useResource('insurance-claims/' + id);
  if (!c) return error ? <p role="alert">{error}</p> : <p role="status">Đang tải…</p>;
  return <article aria-label={'Hồ sơ ' + c.claimCode}><h3>{c.claimCode} · {name(c.status)}</h3>
    <Facts rows={[['Đơn vị bảo hiểm', c.policy.insurerName], ['Số hợp đồng', c.policy.policyNumber], ['Mã tham chiếu', c.insurerReference],
      ['Số tiền yêu cầu', money(c.claimedAmount)], ['Bảo hiểm chấp thuận', money(c.confirmedAmount)], ['Đã nhận', money(c.receivedAmount)],
      ['Thời điểm trong hạn ghi trên tài liệu', c.policy.incidentWithinPolicyDates === null ? 'Chưa rõ thời điểm xảy ra' : c.policy.incidentWithinPolicyDates ? 'Có' : 'Không']]}/>
    {['DRAFT', 'MORE_INFORMATION_REQUIRED'].includes(c.status) && <Action title="Sửa số tiền yêu cầu hoặc ghi chú" submit="Lưu hồ sơ" fields={[
      {name: 'claimedAmount', label: 'Số tiền yêu cầu', type: 'amount', optional: true, value: c.claimedAmount ?? ''}, {name: 'notes', label: 'Ghi chú', type: 'area', optional: true, min: 3, max: 1000}]}
      onSubmit={async (values) => {await api('insurance-claims/' + id, {...values, version: c.version}, 'PATCH'); await done();}}/>}
    {c.nextStatuses.length > 0 && <Action title="Cập nhật hồ sơ bảo hiểm" submit="Lưu cập nhật" onSubmit={async (values) => {
      await api(`insurance-claims/${id}/status`, {...values, version: c.version}); await done();
    }} fields={[
      {name: 'status', label: 'Trạng thái bảo hiểm', type: 'select', options: claimStatuses.filter((s) => c.nextStatuses.includes(s))},
      {name: 'insurerReference', label: 'Mã tham chiếu của bảo hiểm', optional: true, max: 120},
      {name: 'confirmedAmount', label: 'Số tiền bảo hiểm chấp thuận', type: 'amount', optional: true}, {name: 'receivedAmount', label: 'Số tiền đã nhận', type: 'amount', optional: true},
      {name: 'evidenceId', label: 'Văn bản của bảo hiểm', type: 'select', options: documents.map((e) => ({value: e.id, label: e.label})), optional: true},
      {name: 'reason', label: 'Nội dung cập nhật', type: 'area'},
    ]}><p className="catalog-muted">Kết quả và khoản tiền phải kèm văn bản của đơn vị bảo hiểm.</p></Action>}
  </article>;
}

function MoneyPanel({d, reload, setNote, evidenceOptions}: {d: any; reload: () => Promise<void>; setNote: (s: string) => void; evidenceOptions: PanelProps['evidenceOptions']}) {
  const {data: f, error, load} = useResource(`incidents/${d.id}/financials`);
  const role: string = d.viewerRole;
  if (!f) return <section className="vehicle-panel"><h2>Chi phí và khoản bù đắp</h2>{error ? <p role="alert">{error}</p> : <p role="status">Đang tải…</p>}</section>;
  const s = f.summary, open = !['CLOSED', 'CANCELLED'].includes(d.status);
  const shareable = d.evidence.filter((e: any) => shareableKinds.includes(e.kind));
  const after = async (message: string) => {setNote(message); await Promise.all([reload(), load()]);};
  return <section className="vehicle-panel"><h2>Chi phí và khoản bù đắp</h2>
    <Facts rows={[['Thiệt hại có chứng từ', money(s.documentedLoss)], ['Bảo hiểm đã trả', money(s.insuranceReceived)], ['Khấu trừ cọc đã chốt', money(s.depositFinal)],
      ['Khấu trừ cọc đang chờ', money(s.depositPending)], ['Khách hàng đã trả', money(s.customerPayments)], ['Nhà cung cấp đóng góp', money(s.providerContributions)], ['Còn lại', money(s.remaining)]]}/>
    {(s.overRecovered || s.overCommitted) && <p role="alert">Tổng khoản bù đắp đang vượt thiệt hại có chứng từ. Cần FINANCE đối soát.</p>}
    {f.unlinkedDeductions > 0 && <p>Chuyến thuê còn {f.unlinkedDeductions} đề xuất khấu trừ không gắn với sự cố này. Hãy kiểm tra để tránh thu trùng.</p>}
    <ul>{f.costs.map((c: any) => <li key={c.id}><strong>{money(c.amount)}</strong> · {name(c.kind)}{!c.active && ' · đã được thay thế'}<p>{c.description}</p></li>)}
      {f.deductions.map((x: any) => <li key={x.id}>{x.deductionCode} · {name(x.status)} · đề xuất {money(x.proposedAmount)}</li>)}</ul>
    <p className="catalog-muted">{f.notice}</p>
    {open && role !== 'INTERNAL_CONTROL' && <Action title={role === 'FINANCE' ? 'Ghi nhận chi phí hoặc khoản thu' : 'Ghi nhận chi phí'} submit="Lưu khoản tiền" onSubmit={async (values) => {
      await api(`incidents/${d.id}/costs`, values); await after('Đã ghi nhận khoản tiền.');
    }} fields={[
      {name: 'kind', label: 'Loại khoản tiền', type: 'select', options: role === 'FINANCE' ? [...costKinds, ...recoveryKinds] : costKinds},
      {name: 'amount', label: 'Số tiền', type: 'amount'}, {name: 'evidenceId', label: 'Chứng từ', type: 'select', options: evidenceOptions},
      {name: 'supersedesId', label: 'Thay cho khoản', type: 'select', optional: true, options: f.costs.filter((c: any) => c.active).map((c: any) => ({value: c.id, label: `${name(c.kind)} ${money(c.amount)}`}))},
      ...(role === 'FINANCE' ? [{name: 'ledgerTransactionId', label: 'Giao dịch sổ cái', type: 'select', optional: true,
        options: f.ledgerTransactions.map((t: any) => ({value: t.id, label: `${t.description ?? t.sourceType} · ${dateTime(t.postedAt)}`}))} as Field] : []),
      {name: 'description', label: 'Diễn giải', type: 'area'},
    ]}/>}
    {open && role === 'PROVIDER' && d.bookingId && <Action title="Đề xuất khấu trừ tiền cọc" submit="Tạo bản nháp" onSubmit={async (values, form) => {
      await api(`incidents/${d.id}/deduction-proposals`, {...values, evidenceIds: new FormData(form).getAll('evidenceIds')});
      await after('Đã tạo bản nháp. Gửi duyệt trong mục khấu trừ tiền cọc.');
    }} fields={[{name: 'proposedAmount', label: 'Số tiền đề xuất', type: 'amount'}, {name: 'reason', label: 'Lý do đề xuất', type: 'area'}]}>
      <p className="catalog-muted">Không có khoản nào bị trừ ngay. BonBon xem xét và khách hàng có quyền khiếu nại.</p>
      <fieldset><legend>Bằng chứng gửi kèm, tối đa 5</legend>{shareable.map((e: any) => <label key={e.id} className="incident-check">
        <input type="checkbox" name="evidenceIds" value={e.id}/>{e.label}</label>)}</fieldset>
    </Action>}
    {role === 'PROVIDER' && f.deductions.length > 0 && <Link href="/nha-cung-cap/khau-tru-tien-coc">Mở mục khấu trừ tiền cọc</Link>}
  </section>;
}
