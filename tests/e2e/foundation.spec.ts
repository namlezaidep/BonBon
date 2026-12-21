import {test,expect} from '@playwright/test';
test('development shell displays truthful readiness',async({page})=>{
 await page.goto('/');
 await expect(page.getByRole('heading',{name:'BonBon Foundation'})).toBeVisible();
 await expect(page.getByRole('status')).toHaveText('Đã kết nối');
 await expect(page.getByText('Chỉ sử dụng dữ liệu giả lập.',{exact:false})).toBeVisible();
});
