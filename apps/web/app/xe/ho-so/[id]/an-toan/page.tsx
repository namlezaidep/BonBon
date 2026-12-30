import {VehicleSafetyView} from '@/components/insurance-portal';

export default async function Page({params}: {params: Promise<{id: string}>}) {
  return <VehicleSafetyView vehicleId={(await params).id}/>;
}
