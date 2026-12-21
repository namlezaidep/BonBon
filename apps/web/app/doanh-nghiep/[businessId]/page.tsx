import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {BusinessWorkspace} from '@/components/business-workspace';
import {ACCESS_COOKIE, REFRESH_COOKIE} from '@/lib/auth-server';

export default async function BusinessDetailPage({
  params,
}: {
  params: Promise<{businessId: string}>;
}) {
  const jar = await cookies();
  if (!jar.has(ACCESS_COOKIE) && !jar.has(REFRESH_COOKIE)) redirect('/dang-nhap');
  const {businessId} = await params;
  return <BusinessWorkspace businessId={businessId} />;
}
