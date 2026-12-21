import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {BusinessPortal} from '@/components/business-portal';
import {ACCESS_COOKIE, REFRESH_COOKIE} from '@/lib/auth-server';

export default async function BusinessesPage() {
  const jar = await cookies();
  if (!jar.has(ACCESS_COOKIE) && !jar.has(REFRESH_COOKIE)) redirect('/dang-nhap');
  return <BusinessPortal />;
}
