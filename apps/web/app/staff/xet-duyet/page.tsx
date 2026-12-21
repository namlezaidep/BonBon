import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {StaffReviewPortal} from '@/components/staff-review-portal';
import {ACCESS_COOKIE, REFRESH_COOKIE} from '@/lib/auth-server';

export default async function StaffReviewPage() {
  const jar = await cookies();
  if (!jar.has(ACCESS_COOKIE) && !jar.has(REFRESH_COOKIE)) redirect('/dang-nhap');
  return <StaffReviewPortal />;
}
