'use client';

import Link from 'next/link';
import {useState} from 'react';
import {insuranceTypes} from '@/lib/incident-options';
import {Action, api, dateTime, Facts, type Field, fileUrl, name, useResource} from './incident-ui';

const policyFields = (p?: any): Field[] => [
  {name: 'insurerName', label: 'Đơn vị bảo hiểm', value: p?.insurerName, max: 160}, {name: 'policyNumber', label: 'Số hợp đồng bảo hiểm', value: p?.policyNumber, min: 3, max: 80},
  {name: 'insuranceType', label: 'Loại bảo hiểm', type: 'select', options: insuranceTypes, value: p?.insuranceType},
  {name: 'insuredParty', label: 'Bên được bảo hiểm', value: p?.insuredParty, max: 160},
  {name: 'effectiveDate', label: 'Ngày hiệu lực', type: 'date', value: p?.effectiveDate}, {name: 'expirationDate', label: 'Ngày hết hạn', type: 'date', value: p?.expirationDate},
  {name: 'coverageSummary', label: 'Phạm vi ghi trên tài liệu', type: 'area', optional: true, min: 3, max: 2000, value: p?.coverageSummary ?? undefined},
];

function PolicyCard({p, role, done}: {p: any; role: string; done: (message: string) => Promise<void>}) {
  return <article className="vehicle-panel" aria-label={'Tài liệu ' + p.policyNumber}><h3>{p.insurerName} · {name(p.status)}</h3>
    {p.vehicleLabel && <p>{p.vehicleLabel}</p>}
    <Facts rows={[['Số hợp đồng', p.policyNumber], ['Loại', name(p.insuranceType)], ['Bên được bảo hiểm', p.insuredParty], ['Hiệu lực', `${p.effectiveDate} đến ${p.expirationDate}`]]}/>
    {p.coverageSummary && <p>{p.coverageSummary}</p>}{p.reviewNote && <p>Ghi chú kiểm tra: {p.reviewNote}</p>}
    <ul>{p.evidence.map((e: any) => <li key={e.id}>{e.label} · {dateTime(e.createdAt)} {e.downloadable && <a href={fileUrl(e.id)}>Tải tệp</a>}</li>)}</ul>
    {role === 'PROVIDER' && p.status !== 'REJECTED' && <>
      <Action title="Thêm tài liệu" submit="Tải tài liệu lên" fields={[{name: 'label', label: 'Tên tài liệu', min: 3, max: 120}, {name: 'file', label: 'Tệp ảnh hoặc PDF, tối đa 4 MB', type: 'file'}]}
        onSubmit={async (values, form) => {
          const body = new FormData(); body.append('label', values.label); body.append('file', new FormData(form).get('file')!);
          await api(`insurance-policies/${p.id}/documents`, body); await done('Đã lưu tài liệu bảo hiểm.');
        }}/>
      <Action title="Sửa thông tin" submit="Lưu thông tin" fields={policyFields(p)}
        onSubmit={async (values) => {await api('insurance-policies/' + p.id, {...values, version: p.version}, 'PATCH'); await done('Đã lưu. Tài liệu cần được kiểm tra lại.');}}/>
    </>}
    {role === 'STAFF' && p.status !== 'REJECTED' && <Action title="Kiểm tra tài liệu" submit="Lưu kết quả kiểm tra" fields={[
      {name: 'status', label: 'Kết quả', type: 'select', options: ['VERIFIED', 'REQUIRES_REVIEW', 'REJECTED'].filter((s) => s !== p.status)}, {name: 'note', label: 'Ghi chú', type: 'area'}]}
      onSubmit={async (values) => {await api(`insurance-policies/${p.id}/review`, {...values, version: p.version}); await done('Đã lưu kết quả kiểm tra.');}}/>}
  </article>;
}

const disclaimer = 'Xác minh chỉ có nghĩa tài liệu đã được đối chiếu. BonBon không xác nhận phạm vi hay mức bồi thường; quyết định thuộc về đơn vị bảo hiểm.';

export function VehicleSafetyView({vehicleId}: {vehicleId: string}) {
  const history = useResource(`vehicles/${vehicleId}/incidents`);
  const policies = useResource(`vehicles/${vehicleId}/insurance-policies`);
  const [note, setNote] = useState('');
  const done = async (message: string) => {setNote(message); await policies.load();};
  return <main className="vehicle-shell">
    <header className="vehicle-heading"><h1>An toàn, sự cố và bảo hiểm</h1><Link href={'/su-co/bao-cao?vehicle=' + vehicleId}>Báo sự cố cho xe này</Link></header>
    <Link href={'/xe/ho-so/' + vehicleId}>Về hồ sơ xe</Link>
    {note && <p role="status">{note}</p>}
    <section className="vehicle-panel"><h2>Sự cố của xe</h2>
      {history.error && <p role="alert">{history.error}</p>}
      {history.data?.locked && <p><strong>Xe đang bị khóa an toàn</strong> và không nhận chuyến mới.</p>}
      {history.data?.incidents.length === 0 && <p>Chưa có sự cố nào.</p>}
      <ul>{history.data?.incidents.map((i: any) => <li key={i.id}><Link href={'/su-co/' + i.id}>{i.incidentCode}</Link> · {name(i.category)} · {name(i.status)} · {dateTime(i.createdAt)}</li>)}</ul>
    </section>
    <section><h2>Tài liệu bảo hiểm</h2><p className="catalog-muted">{disclaimer}</p>
      {policies.error && <p role="alert">{policies.error}</p>}
      {policies.data?.items.length === 0 && <p>Chưa có tài liệu bảo hiểm.</p>}
      {policies.data?.items.map((p: any) => <PolicyCard key={p.id + p.version} p={p} role={policies.data.viewerRole} done={done}/>)}
      {policies.data?.viewerRole === 'PROVIDER' && <Action title="Thêm hợp đồng bảo hiểm" submit="Lưu hợp đồng bảo hiểm" fields={policyFields()}
        onSubmit={async (values) => {await api(`vehicles/${vehicleId}/insurance-policies`, values); await done('Đã lưu hợp đồng bảo hiểm. Hãy tải tài liệu lên để BonBon kiểm tra.');}}/>}
    </section>
  </main>;
}

export function PolicyQueueView() {
  const {data, error, load} = useResource('insurance-policies');
  const [note, setNote] = useState('');
  return <main className="vehicle-shell">
    <header className="vehicle-heading"><h1>Tài liệu bảo hiểm chờ kiểm tra</h1><Link href="/staff/su-co">Xử lý sự cố</Link></header>
    <p className="catalog-muted">{disclaimer}</p>
    {note && <p role="status">{note}</p>}{error && <p role="alert">{error}</p>}
    {!data && !error && <p role="status">Đang tải…</p>}
    {data?.items.length === 0 && <p>Không có tài liệu nào chờ kiểm tra.</p>}
    {data?.items.map((p: any) => <PolicyCard key={p.id + p.version} p={p} role={data.viewerRole} done={async (message) => {setNote(message); await load();}}/>)}
  </main>;
}
