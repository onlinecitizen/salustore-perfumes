import { test, expect, type Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

const OWNER = { username: 'amina', password: 'owner-pass-123', name: 'Amina Salum' };
const EMP = { username: 'juma', password: 'employee-pass-1', name: 'Juma Ali' };
const MAMA = { username: 'mama', password: 'mama-pass-1234', name: 'Mama Salu' };

async function login(page: Page, u: { username: string; password: string }) {
  await page.context().clearCookies();
  await page.goto('/login');
  await page.locator('#username').fill(u.username);
  await page.locator('#password').fill(u.password);
  await page.locator('form button[type=submit]').click();
  await page.waitForURL(/\/(dashboard|pos)/);
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

test('first-run owner setup, Swahili default, language switch persists (23)', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/setup/);
  await expect(page.getByRole('heading', { name: 'Unda akaunti ya mmiliki' })).toBeVisible();
  await page.locator('#full_name').fill(OWNER.name);
  await page.locator('#su-username').fill(OWNER.username);
  await page.locator('#su-password').fill(OWNER.password);
  await page.locator('#su-confirm').fill(OWNER.password);
  await page.getByRole('button', { name: 'Unda mmiliki' }).click();
  await page.waitForURL(/\/dashboard/);
  await expect(page.getByTestId('role-badge')).toContainText('Mmiliki');
  await expect(page.getByRole('heading', { name: 'Dashibodi' })).toBeVisible();

  // Setup cannot be repeated.
  await page.goto('/setup');
  await expect(page).not.toHaveURL(/\/setup/);

  await page.getByTestId('lang-en').click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect(page.getByTestId('role-badge')).toContainText('Owner');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  // Saved on the profile too: survives a new session without the cookie.
  await page.context().clearCookies({ name: 'lang' });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await page.getByTestId('lang-sw').click();
  await expect(page.getByRole('heading', { name: 'Dashibodi' })).toBeVisible();
});

test('owner creates a product with opening stock and users', async ({ page }) => {
  await login(page, OWNER);
  await page.goto('/products');
  await page.getByTestId('new-product').click();
  await page.locator('#p-name').fill('Oud Royale');
  await page.locator('#p-cat').selectOption('oud');
  await page.locator('#p-vol').fill('50');
  await page.locator('#p-price').fill('85000');
  await page.locator('#p-oq').fill('10');
  await page.locator('#p-oc').fill('40000');
  await page.getByTestId('save-product').click();
  await page.waitForURL(/\/products\/[0-9a-f-]{36}/);
  await expect(page.getByRole('heading', { name: /Oud Royale/ })).toBeVisible();
  await expect(page.getByText('TSh 400,000').first()).toBeVisible();

  await page.goto('/settings');
  for (const u of [{ ...EMP, role: 'employee' }, { ...MAMA, role: 'mama' }]) {
    await page.getByTestId('new-user').click();
    await page.locator('#u-name').fill(u.name);
    await page.locator('#u-user').fill(u.username);
    await page.locator('#u-role').selectOption(u.role);
    await page.locator('#u-pw').fill(u.password);
    await page.getByRole('dialog').getByRole('button', { name: 'Hifadhi' }).click();
    await expect(page.getByText(`@${u.username}`)).toBeVisible();
  }
});

test('employee: mobile checkout, receipt sharing, restricted elsewhere (18, 24)', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, EMP);
  await expect(page).toHaveURL(/\/pos/);
  await expect(page.getByTestId('role-badge')).toContainText('Mfanyakazi');
  await expectNoHorizontalOverflow(page);

  await page.getByTestId('pos-product').filter({ hasText: 'Oud Royale' }).click();
  await page.getByTestId('pos-product').filter({ hasText: 'Oud Royale' }).click();
  await page.getByTestId('open-cart').click();
  const cart = page.getByTestId('cart');
  await expect(cart).toContainText('TSh 170,000');
  await page.getByTestId('pay-cash').click();
  await page.getByTestId('tendered').fill('200000');
  await expect(cart).toContainText('TSh 30,000'); // change
  await expectNoHorizontalOverflow(page);
  // Double-click must still create one sale.
  await page.getByTestId('charge').dblclick();
  await page.waitForURL(/\/receipt\//);
  const receipt = page.getByTestId('receipt');
  await expect(receipt).toContainText('SP-000001');
  await expect(receipt).toContainText('Oud Royale');
  await expect(receipt).toContainText('TSh 170,000');
  await expect(receipt).toContainText(EMP.name);
  const wa = await page.getByTestId('share-whatsapp').getAttribute('href');
  expect(wa).toMatch(/^https:\/\/wa\.me\/\?text=/);
  expect(decodeURIComponent(wa!)).toContain('SP-000001');
  expect(await page.getByTestId('share-sms').getAttribute('href')).toMatch(/^sms:\?body=/);
  await expectNoHorizontalOverflow(page);

  // Restricted screens redirect back to the POS.
  for (const path of ['/dashboard', '/expenses', '/reports', '/settings', '/products', '/customers']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/pos/);
  }
  // And the API refuses even when called directly.
  const res = await page.request.post('/api/rpc/products.create', { data: { name: 'Hack', category: 'men', price: 1 }, headers: { origin: 'http://localhost:3100' } });
  expect(res.status()).toBe(403);
  const exp = await page.request.get('/api/export/sales');
  expect(exp.status()).toBe(403);
  const bk = await page.request.get('/api/backup');
  expect(bk.status()).toBe(403);

  // Own sales list shows exactly one sale (double-click was deduplicated).
  await page.goto('/sales');
  await expect(page.getByTestId('sales-table').locator('li')).toHaveCount(1);
});

test('mama: read-only access (19)', async ({ page }) => {
  await login(page, MAMA);
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByTestId('role-badge')).toContainText('Mama');
  await expect(page.getByTestId('kpis')).toContainText('TSh 170,000');
  await expect(page.getByRole('link', { name: /Uza sasa/ })).toHaveCount(0);
  await page.goto('/products');
  await expect(page.getByTestId('new-product')).toHaveCount(0);
  await page.goto('/expenses');
  await expect(page.getByTestId('new-expense')).toHaveCount(0);
  await page.goto('/pos');
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto('/settings');
  await expect(page).toHaveURL(/\/dashboard/);
  const res = await page.request.post('/api/rpc/expenses.create', {
    data: { description: 'x', category: 'rent', amount: 1, expense_date: '2026-01-01' }, headers: { origin: 'http://localhost:3100' },
  });
  expect(res.status()).toBe(403);
});

test('owner: void restores stock, reports reflect it; responsive layouts (10, 24)', async ({ page }) => {
  await login(page, OWNER);
  await page.goto('/sales');
  await page.getByTestId('sales-table').getByRole('link', { name: 'SP-000001' }).first().click();
  await page.getByTestId('void-sale').click();
  await page.locator('#confirm-reason').fill('Mteja amerudisha');
  await page.getByTestId('confirm-btn').click();
  await expect(page.getByText('Mteja amerudisha')).toBeVisible();
  await page.goto('/products');
  await expect(page.getByTestId('products-table')).toContainText('10');

  await page.goto('/reports?preset=today');
  await expect(page.getByTestId('reports')).toBeVisible();

  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/dashboard', '/pos', '/products', '/sales', '/customers', '/expenses', '/reports', '/settings']) {
      await page.goto(path);
      await expectNoHorizontalOverflow(page);
    }
  }
});

test('appearance: personal theme and text size persist; others unaffected', async ({ page }) => {
  await login(page, EMP);
  await page.setViewportSize({ width: 1280, height: 900 });
  const primary800 = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--color-plum-800').trim());
  const before = await primary800();
  await page.getByTestId('appearance-btn').click();
  await page.getByTestId('theme-ocean').click();
  await page.getByTestId('text-large').click();
  await page.getByTestId('theme-save').click();
  await expect.poll(primary800).not.toBe(before);
  await page.reload();
  const ocean = await primary800();
  expect(ocean).not.toBe(before);
  expect(await page.evaluate(() => document.documentElement.style.fontSize)).toBe('112.5%');
  await page.goto('/pos');
  await expect(page.locator('html')).toHaveAttribute('style', /--color-plum-800/);
  // Another user still sees the store default.
  await login(page, MAMA);
  expect(await primary800()).toBe(before);
});
