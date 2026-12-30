import {RentalLifecycleView} from '@/components/rental-ops-portal';
export default async function Page({params}: {params: Promise<{id: string}>}) {
  const {id} = await params;
  return <RentalLifecycleView bookingId={id} mode="customer" />;
}
