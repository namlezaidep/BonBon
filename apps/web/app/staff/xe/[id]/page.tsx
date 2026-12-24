import {VehicleWorkspace} from '@/components/vehicle-portal';

export default async function Page({params}: {params: Promise<{id: string}>}) {
  const {id} = await params;
  return <VehicleWorkspace id={id} staff/>;
}
