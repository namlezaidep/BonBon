import {test, expect, type Browser, type Page} from '@playwright/test';
import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {authSlot} from './auth-budget';

if (existsSync(path.resolve('.env'))) process.loadEnvFile(path.resolve('.env'));
if (new URL(process.env.DATABASE_URL!).pathname !== '/bonbon_test') throw Error('Run this suite against bonbon_test');
const load = createRequire(path.resolve('tests/e2e/security.spec.ts'));
const db = new PrismaClient({adapter: new PrismaPg({connectionString: process.env.DATABASE_URL})});
const fx = load(path.resolve('apps/api/test/incident-fixture.cjs'))({getHttpServer: () => 'http://127.0.0.1:4100'}, db, () => authSlot('login'));
test.afterAll(() => db.$disconnect());

async function open(browser: Browser, contact: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/dang-nhap');
  await page.getByLabel('Email hoặc số điện thoại').fill(contact);
  await page.getByLabel('Mật khẩu').fill(fx.password);
  await authSlot('login');
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  await expect(page).toHaveURL(/\/tai-khoan/);
  return page;
}
/** Sends the file from the signed-in browser, so cookies, Origin and the BFF rules all apply. */
const send = (page: Page, url: string, kind: string, file: Buffer, {name = 'a.png', type = 'image/png', action = '1', pad = 0} = {}) =>
  page.evaluate(async ({url, kind, bytes, name, type, action, pad}) => {
    const body = new FormData();
    body.set('kind', kind);
    body.set('label', 'Bằng chứng');
    body.set('file', new File([new Uint8Array(bytes), new Uint8Array(pad)], name, {type}));
    return (await fetch(url, {method: 'POST', headers: {'X-BonBon-Action': action}, body})).status;
  }, {url, kind, bytes: [...file], name, type, action, pad});

test('evidence of handover and deduction goes through the web proxy with every check in place', async ({browser}) => {
  const f = await fx.c2c({start: false});
  const deduction = (await fx.post('provider/deposit-deductions', f.host, {bookingId: f.trip.id, proposedAmount: '1000', reason: 'Trầy xước cản trước'})).body;
  const [host, customer, outsider] = [await open(browser, f.host.contact), await open(browser, f.customer.contact), await open(browser, f.outsider.contact)];
  const png: Buffer = await fx.png();
  // The customer may read the handover (403) but does not know about a draft deduction (404).
  for (const [url, kind, asCustomer] of [[`/api/rentals/handovers/${f.handover.id}/evidence`, 'OVERVIEW_PHOTO', 403], [`/api/aftercare/deposit-deductions/${deduction.id}/evidence`, 'DAMAGE_PHOTO', 404]] as const) {
    expect(await send(host, url, kind, png)).toBe(201);
    expect(await send(host, url, kind, Buffer.from('<html><script>1</script></html>'))).toBe(400);
    expect(await send(host, url, kind, png, {name: 'a.exe'})).toBe(400);
    expect(await send(host, url, kind, png, {pad: 5 * 1024 * 1024})).toBe(413);
    expect(await send(host, url, kind, png, {action: ''})).toBe(403);
    expect(await send(customer, url, kind, png)).toBe(asCustomer);
    expect(await send(outsider, url, kind, png)).toBe(404);
    expect(await host.evaluate(async (to) => (await fetch(to, {method: 'POST', headers: {'X-BonBon-Action': '1', 'Content-Type': 'application/json'}, body: '{}'})).status, url)).toBe(415);
  }
});

test('pages send protective headers and cannot be framed', async ({request, page}) => {
  for (const url of ['/', '/dang-nhap', '/api/session']) {
    const headers = (await request.get(url)).headers();
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['x-powered-by']).toBeUndefined();
  }
  const [first, second] = [await request.get('/dang-nhap'), await request.get('/dang-nhap')].map((r) => /script-src [^;]*'nonce-([^']+)'/.exec(r.headers()['content-security-policy']!)?.[1]);
  expect(first).toBeTruthy();
  expect(first).not.toBe(second);

  // Next's own scripts run; a script that was injected into the page does not.
  const blocked: string[] = [];
  page.on('console', (m) => {if (/Content Security Policy/i.test(m.text())) blocked.push(m.text());});
  await page.goto('/dang-nhap');
  await expect(page.getByRole('button', {name: 'Đăng nhập'})).toBeEnabled();
  expect(blocked).toEqual([]);
  expect(await page.evaluate(() => {
    const div = document.createElement('div');
    div.innerHTML = '<img src="x" onerror="window.injected = 1">';
    document.body.append(div, Object.assign(document.createElement('p'), {textContent: 'x'}));
    return new Promise((done) => setTimeout(() => done('injected' in window), 1000));
  })).toBe(false);
  expect(blocked.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => Object.keys(localStorage).length + Object.keys(sessionStorage).filter((k) => /token|bonbon/i.test(k)).length)).toBe(0);
  expect(await page.evaluate(() => document.cookie)).not.toContain('bonbon_');
});
