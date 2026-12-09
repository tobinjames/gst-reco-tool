// Browser test of the new case shell (?ui=case) on the built page: start a case, add the demo GSTN files (recognised by content),
// see the month grid, save the case file, open it again, and a second tab on the same case is read-only.
import { expect, test, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { readCaseFile } from '../../src/io/casefile';

const PAGE = new URL('../../dist/index.html', import.meta.url).href + '?ui=case';
const DEMO = new URL('../../src/app/demo/itc/', import.meta.url);
const demoFiles = () =>
  readdirSync(DEMO)
    .filter(f => /^demo_2b_.*\.json$/.test(f) || /purchase_register/.test(f))
    .map(f => new URL(f, DEMO).pathname);

async function newCase(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined; // force the download route: no dialog in a test
  });
  await page.goto(PAGE);
  await page.fill('#ncName', 'Demo Traders');
  await page.fill('#ncGstin', '27AABCS1234F1Z5');
  await page.fill('#ncFy', '2025-26');
  await page.click('#ncGo');
  await expect(page.locator('.cs-top')).toContainText('Demo Traders');
}

test('start screen refuses a bad GSTIN', async ({ page }) => {
  await page.goto(PAGE);
  await page.fill('#ncGstin', '123');
  await page.click('#ncGo');
  await expect(page.locator('#ncErr')).toContainText('not a valid GSTIN');
});

test('new case, add files, save, reopen', async ({ page }) => {
  await newCase(page);
  await expect(page.locator('#csSaveState')).toHaveText('Not saved yet');
  await page.click('[data-go=files]');
  await page.setInputFiles('#csAdd', demoFiles());
  await expect(page.locator('.cs-list tr').nth(1)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#csSaveState')).toHaveText('Unsaved changes');
  // the 2B files are recognised as portal files; the register waits for the person to say where it belongs
  await expect(page.locator('.cs-list')).toContainText('GSTR-2B');
  const slot = page.locator('select[data-slot]').first();
  await expect(slot).toBeVisible();
  await slot.selectOption('purchase-register');
  await page.click('[data-go=overview]');
  await expect(page.locator('.cs-grid td.ok').first()).toBeVisible();
  await page.click('[data-go=setup]');
  await page.selectOption('#suFreq', 'quarterly');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#csSave')]);
  expect(dl.suggestedFilename()).toBe('27AABCS1234F1Z5_2025-26_Case.xlsx');
  const path = await dl.path();
  await expect(page.locator('#csSaveState')).toContainText('Saved');
  const saved = (await readCaseFile(new Uint8Array(readFileSync(path))))!.case;
  expect(saved.client.frequency).toBe('quarterly');
  expect(saved.files.some(f => f.source === 'purchase-register' && f.status === 'confirmed')).toBe(true);
  expect(saved.files.filter(f => f.source === 'portal').length).toBeGreaterThan(3);
  // close and open the saved file again
  await page.click('#csClose');
  await page.setInputFiles('#openFile', path);
  await expect(page.locator('.cs-top')).toContainText('Demo Traders');
  await expect(page.locator('#csSaveState')).toContainText('Saved');
  await expect(page.locator('.cs-grid td.ok').first()).toBeVisible();
});

test('a second tab on the same case is read-only', async ({ context }) => {
  const a = await context.newPage();
  await newCase(a);
  const b = await context.newPage();
  await newCase(b);
  await expect(b.locator('#csSaveState')).toContainText('Read-only');
  await expect(b.locator('#csSave')).toBeDisabled();
  await expect(a.locator('#csSave')).toBeEnabled();
});
