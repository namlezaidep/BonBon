import {expect, test} from '@playwright/test';
import {randomUUID} from 'node:crypto';

test('anonymous search handles an empty result and invalid rental dates', async ({page}) => {
  await page.goto('/tim-xe');
  await page.getByLabel('Từ khóa').fill(randomUUID());
  await page.getByRole('button',{name:'Tìm xe',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Không có xe phù hợp'})).toBeVisible();
  await page.getByLabel('Ngày nhận xe').fill('2028-04-12');
  await page.getByLabel('Ngày trả xe').fill('2028-04-10');
  await page.getByRole('button',{name:'Tìm xe',exact:true}).click();
  await expect(page.getByRole('alert').filter({hasText:'Kiểm tra bộ lọc'})).toBeVisible();
});
