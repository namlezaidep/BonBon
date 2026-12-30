import {FinancePayoutDetailView} from '@/components/finance-portal';
export default async function Page({params}: {params: Promise<{id: string}>}) {
  const {id} = await params;
  return <FinancePayoutDetailView id={id} />;
}
