import {MockGatewayView} from '@/components/payment-portal';

export default async function Page({params}: {params: Promise<{attemptId: string}>}) {
  const {attemptId} = await params;
  return <MockGatewayView attemptId={attemptId} />;
}
