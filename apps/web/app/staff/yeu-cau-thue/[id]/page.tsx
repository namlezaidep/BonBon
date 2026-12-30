import {BookingWorkspace} from '@/components/booking-portal';

export default async function Page({params}:{params:Promise<{id:string}>}) {
  return <BookingWorkspace view="staff" id={(await params).id}/>;
}
