import {PaymentStatusView} from '@/components/payment-portal';

export default async function Page({params}: {params: Promise<{paymentId: string}>}) {
  const {paymentId} = await params;
  return <PaymentStatusView paymentId={paymentId} />;
}
