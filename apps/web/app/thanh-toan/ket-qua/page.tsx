import {PaymentReturnView} from '@/components/payment-portal';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{paymentId?: string}>;
}) {
  const {paymentId} = await searchParams;
  return <PaymentReturnView paymentId={paymentId} />;
}
