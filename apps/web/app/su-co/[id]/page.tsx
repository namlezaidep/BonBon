import {IncidentDetailView} from '@/components/incident-portal';

export default async function Page({params}: {params: Promise<{id: string}>}) {
  return <IncidentDetailView id={(await params).id}/>;
}
