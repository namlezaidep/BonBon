import {notFound} from 'next/navigation';
import {AccountForm,type FormScreen} from '@/components/account-form';

const screens:Record<string,FormScreen>={
 'dang-ky':'register',
 'dang-nhap':'login',
 'xac-minh':'verify',
 'gui-lai-ma':'verification-request',
 'quen-mat-khau':'reset-request',
 'dat-lai-mat-khau':'reset-confirm',
};

export default async function AccountPage({params}:{params:Promise<{accountPage:string}>}) {
 const {accountPage}=await params;
 if(!Object.hasOwn(screens,accountPage)) notFound();
 return <AccountForm screen={screens[accountPage]}/>;
}
