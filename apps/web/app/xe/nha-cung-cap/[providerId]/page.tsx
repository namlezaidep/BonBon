import {ProviderVehicles} from '@/components/vehicle-portal';

export default async function Page({params}: {params: Promise<{providerId: string}>}) {
  const {providerId} = await params;
  return <ProviderVehicles providerId={providerId}/>;
}
