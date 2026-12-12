import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as unknown as { __errors: string[] }).__errors = errors;
});
test.afterEach(async ({ page }) => {
  expect((page as unknown as { __errors: string[] }).__errors, 'uncaught page errors').toEqual([]);
});

test('home shows the SIMULATION badge and the three entries', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('sim-badge').first()).toBeVisible();
  await expect(page.getByTestId('entry-learn')).toBeVisible();
  await expect(page.getByTestId('entry-lab')).toBeVisible();
  await expect(page.getByTestId('entry-console')).toBeVisible();
});

test('learning center lists 30 lessons and a lesson renders all sections', async ({ page }) => {
  await page.goto('./#/learn');
  await expect(page.locator('a[data-testid^="lesson-"]')).toHaveCount(30);
  await page.goto('./#/learn/6');
  for (const title of ['技术原理', '操作命令', '自动化验证', '实验清理']) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  }
  await expect(page.getByTestId('quiz')).toBeVisible();
});

test('packet journey: AWS app reaches OCI app over the simulated private line', async ({ page }) => {
  await page.goto('./#/packet');
  await page.getByTestId('pj-src').selectOption('i-aws-app');
  await page.getByTestId('pj-dst').fill('10.20.2.10');
  await page.getByTestId('pj-proto').selectOption('tcp');
  await page.getByTestId('pj-dport').fill('8080');
  await page.getByTestId('pj-run').click();
  await expect(page.getByTestId('pj-result')).toBeVisible();
  await expect(page.getByTestId('pj-outcome')).toHaveClass(/ok/);
  await expect(page.getByTestId('pj-result')).toContainText('dx-tokyo');
});

test('packet journey: the database is not reachable from the Internet', async ({ page }) => {
  await page.goto('./#/packet');
  await page.getByTestId('pj-src').selectOption({ index: 0 });
  const srcIp = page.getByTestId('pj-src-ip');
  if (await srcIp.isVisible()) await srcIp.fill('192.0.2.50');
  await page.getByTestId('pj-dst').fill('10.10.3.10');
  await page.getByTestId('pj-proto').selectOption('tcp');
  await page.getByTestId('pj-dport').fill('5432');
  await page.getByTestId('pj-run').click();
  await expect(page.getByTestId('pj-outcome')).toHaveClass(/err/);
});

test('browser lab: starting and verifying the unsolved lab reports failure', async ({ page }) => {
  await page.goto('./#/labs/vpc-subnet-design');
  await page.getByTestId('lab-start').click();
  await page.getByTestId('lab-verify').click();
  await expect(page.getByTestId('lab-result')).toBeVisible();
  await expect(page.getByTestId('lab-result')).toContainText('✘');
});

test('troubleshooting: a simulated fault can be started and judged', async ({ page }) => {
  await page.goto('./#/troubleshooting');
  await expect(page.locator('[data-testid^="ts-"]')).toHaveCount(30);
  await page.getByTestId('ts-sg-deny').click();
  await page.getByTestId('scenario-start').click();
  await page.getByTestId('scenario-verify').click();
  await expect(page.getByTestId('scenario-result')).toContainText('✘');
});

test('terraform studio generates Kube-OVN YAML and reference HCL', async ({ page }) => {
  await page.goto('./#/terraform');
  await page.getByTestId('tf-tab-yaml').click();
  await expect(page.locator('pre').first()).toContainText('kind: Vpc');
  await page.getByTestId('tf-tab-aws').click();
  await expect(page.locator('pre').first()).toContainText('resource "aws_vpc"');
});

test('dashboard never shows fabricated live metrics', async ({ page }) => {
  await page.goto('./#/console');
  await expect(page.getByText('N/A').first()).toBeVisible();
});

test('topology renders the multi-cloud preset graph', async ({ page }) => {
  await page.goto('./#/topology');
  await expect(page.locator('.vue-flow__node').first()).toBeVisible();
  expect(await page.locator('.vue-flow__node').count()).toBeGreaterThan(20);
  expect(await page.locator('.vue-flow__edge').count()).toBeGreaterThan(10);
});

test('every main route renders without page errors', async ({ page }) => {
  for (const r of ['console', 'console/vpcs', 'console/subnets', 'console/route-tables', 'console/security-groups', 'console/network-acls',
    'console/gateways', 'console/instances', 'console/regions', 'console/provider/aws', 'console/service/kubernetes', 'mapping', 'osi',
    'labs', 'exam', 'glossary', 'progress', 'settings']) {
    await page.goto(`./#/${r}`);
    await expect(page.locator('main, .page').first()).toBeVisible();
  }
});

test('LIVE LAB page shows no data and explains why when there is no backend', async ({ page }) => {
  await page.goto('./#/live');
  await expect(page.getByTestId('live-offline')).toBeVisible();
  await expect(page.getByTestId('live-subnet')).toHaveCount(0);
  await expect(page.getByTestId('live-plan')).toHaveCount(0);
  await expect(page.getByTestId('live-faults')).toHaveCount(0);
  await expect(page.getByTestId('live-verify')).toHaveCount(0);
  await expect(page.getByTestId('live-status')).toContainText('LIVE LAB');
});

test('packet journey shows no real diagnostics without a backend', async ({ page }) => {
  await page.goto('./#/packet');
  await expect(page.getByTestId('live-probe-offline')).toBeVisible();
  // real translations, not raw i18n keys
  await expect(page.getByTestId('live-probe')).not.toContainText('live.probe.');
  await expect(page.getByTestId('probe-run')).toHaveCount(0);
  await expect(page.getByTestId('probe-result')).toHaveCount(0);
});

test('terraform studio links its plan to the LIVE LAB page', async ({ page }) => {
  await page.goto('./#/terraform');
  await page.getByTestId('studio-live-plan').click();
  await expect(page).toHaveURL(/#\/live\?source=studio/);
});
