import {IncidentReportView} from '@/components/incident-portal';

export default async function Page({searchParams}: {searchParams: Promise<{booking?: string; vehicle?: string}>}) {
  const {booking, vehicle} = await searchParams;
  return <IncidentReportView bookingId={booking} vehicleId={vehicle}/>;
}
