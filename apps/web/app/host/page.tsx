import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {HostPortal} from '@/components/host-portal';
import {ACCESS_COOKIE, REFRESH_COOKIE} from '@/lib/auth-server';

export default async function HostPage() {
  const jar = await cookies();
  if (!jar.has(ACCESS_COOKIE) && !jar.has(REFRESH_COOKIE)) redirect('/dang-nhap');
  return <HostPortal />;
}
