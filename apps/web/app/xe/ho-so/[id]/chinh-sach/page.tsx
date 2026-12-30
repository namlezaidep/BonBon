import {PolicyWorkspace} from '@/components/policy-workspace';

export default async function Page({params}:{params:Promise<{id:string}>}) {
  const {id}=await params;
  return <PolicyWorkspace vehicleId={id}/>;
}
