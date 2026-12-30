import {expect,test,type APIRequestContext,type Page} from '@playwright/test';
import {authSlot} from './auth-budget';
import {randomUUID} from 'node:crypto';

const password='Synthetic browser password 4837';
const replacement='Synthetic browser replacement 6340';

async function codeFor(request:APIRequestContext,contact:string,purpose:'VERIFY'|'RESET') {
 const result=await request.post('http://127.0.0.1:4100/api/v1/auth/mock-inbox',{
  headers:{'X-BonBon-Mock-Key':process.env.BONBON_MOCK_INBOX_KEY!},data:{contact,purpose},
 });
 expect(result.status()).toBe(200);
 return (await result.json()).code as string;
}

async function signIn(page:Page,contact:string,secret:string) {
 await page.goto('/dang-nhap');
 await page.getByLabel('Email hoặc số điện thoại').fill(contact);
 await page.getByLabel('Mật khẩu',{exact:true}).fill(secret);
 await authSlot('login');
 await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Tài khoản của bạn'})).toBeVisible();
}

test('browser account lifecycle verifies contact, rotates cookies, resets password and enforces access',async({page,request,context})=>{
 const contact='browser-'+randomUUID()+'@example.invalid';
 await page.goto('/tai-khoan');
 await expect(page).toHaveURL(/\/dang-nhap$/);
 await page.goto('/dang-ky');
 await page.getByLabel('Email hoặc số điện thoại').fill(contact);
 await page.getByLabel('Mật khẩu',{exact:true}).fill(password);
 const registered=page.waitForResponse(r=>r.url().endsWith('/api/account/register')&&r.request().method()==='POST');
 await authSlot('register');
 await page.getByRole('button',{name:'Tạo tài khoản'}).click();
 expect((await registered).status()).toBe(202);

 await expect(page.getByRole('heading',{name:'Xác minh liên hệ'})).toBeVisible();
 await page.getByLabel('Email hoặc số điện thoại').fill(contact);
 await page.getByLabel('Mã xác minh').fill(await codeFor(request,contact,'VERIFY'));
 await page.getByLabel('Mật khẩu',{exact:true}).fill(password);
 await page.getByRole('button',{name:'Xác minh liên hệ'}).click();
 await expect(page).toHaveURL(/\/dang-nhap$/);
 await signIn(page,contact,password);
 await expect(page.getByText(/b\*\*\*@example\.invalid/i)).toBeVisible();

 const oldCookie=(await context.cookies()).find(cookie=>cookie.name==='bonbon_refresh');
 expect(oldCookie).toMatchObject({httpOnly:true,sameSite:'Strict'});
 await page.getByRole('button',{name:'Làm mới phiên'}).click();
 await expect(page.getByText('Phiên đăng nhập đã được làm mới.')).toBeVisible();
 const rotated=(await context.cookies()).find(cookie=>cookie.name==='bonbon_refresh');
 expect(rotated?.value===oldCookie?.value).toBe(false);
 expect(await page.evaluate(()=>localStorage.length)).toBe(0);

 await page.goto('/quan-tri');
 await expect(page).toHaveURL(/\/khong-co-quyen$/);
 await expect(page.getByRole('heading',{name:'Bạn không có quyền truy cập'})).toBeVisible();
 await page.getByRole('link',{name:'Về tài khoản'}).click();
 await page.getByRole('button',{name:'Đăng xuất',exact:true}).click();
 await expect(page).toHaveURL(/\/dang-nhap$/);
 expect((await context.cookies()).some(c=>c.name==='bonbon_refresh')).toBe(false);

 await page.goto('/quen-mat-khau');
 await page.getByLabel('Email hoặc số điện thoại').fill(contact);
 await page.getByRole('button',{name:'Yêu cầu mã đặt lại'}).click();
 await expect(page.getByText(/Nếu liên hệ phù hợp/)).toBeVisible();
 await page.getByRole('link',{name:'Nhập mã đặt lại'}).click();
 await expect(page.getByRole('heading',{name:'Đặt lại mật khẩu'})).toBeVisible();
 await page.getByLabel('Email hoặc số điện thoại').fill(contact);
 await page.getByLabel('Mã đặt lại').fill(await codeFor(request,contact,'RESET'));
 await page.getByLabel('Mật khẩu mới',{exact:true}).fill(replacement);
 const reset=page.waitForResponse(r=>r.url().endsWith('/api/account/reset-confirm')&&r.request().method()==='POST');
 await page.getByRole('button',{name:'Đặt lại mật khẩu'}).click();
 expect((await reset).status()).toBe(204);
 await expect(page).toHaveURL(/\/dang-nhap$/);
 await signIn(page,contact,replacement);
});

test('browser session actions require a same-origin mutation',async({request})=>{
 const response=await request.post('/api/account/login',{
  headers:{Origin:'http://localhost:4999','X-BonBon-Action':'1'},
  data:{contact:'customer@example.invalid',password},
 });
 expect(response.status()).toBe(403);
});

test('verification form fits a narrow viewport and submits through POST',async({page})=>{
 await page.setViewportSize({width:375,height:700});
 await page.goto('/xac-minh');
 await expect(page.getByRole('heading',{name:'Xác minh liên hệ'})).toBeVisible();
 await expect(page.getByLabel('Mã xác minh')).toBeVisible();
 await expect(page.locator('main form')).toHaveAttribute('method','post');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
