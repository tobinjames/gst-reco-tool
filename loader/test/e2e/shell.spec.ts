// Browser test of the new case shell (?ui=case) on the built page: start a case, add the demo GSTN files (recognised by content),
// see the month grid, save the case file, open it again, and a second tab on the same case is read-only.
import { expect, test, type Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addStateSheets, type SavedState } from '../../src/case/state';
import { readCaseFile } from '../../src/io/casefile';
import { simpleXlsx } from '../../src/io/xlsxbook';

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

test('purchases: summary, exceptions, a decision, undo, review, saved in the case file', async ({ page }) => {
  await newCase(page);
  await page.click('[data-go=files]');
  await page.setInputFiles('#csAdd', demoFiles());
  await page.locator('select[data-slot]').first().waitFor({ timeout: 30_000 });
  await page.locator('select[data-slot]').first().selectOption('purchase-register');
  await page.click('[data-go=purchases]');
  const tile = (label: string) => page.locator('.cs-tile', { hasText: label });
  await expect(tile('Documents').locator('b')).toHaveText('25', { timeout: 30_000 });
  await expect(tile('Matched').first().locator('b')).toHaveText('23');
  await expect(page.locator('.cs-status')).toContainText('need a look');
  // an exception drills to its items
  await tile('In books, not in 2B').click();
  await expect(page.locator('#csItems tr')).toHaveCount(2); // header + the one item
  // a decision through the case: it shows in the list of decisions and the row says so; undo takes it out
  await page.locator('select[data-act]').first().selectOption('ineligible');
  await expect(page.locator('[data-undo]')).toHaveCount(1);
  await expect(page.locator('.tag', { hasText: 'ineligible' })).toBeVisible();
  await page.click('[data-undo]');
  await expect(page.locator('[data-undo]')).toHaveCount(0);
  await page.locator('select[data-act]').first().selectOption('keep-apart');
  await page.click('#pcReview');
  await expect(page.locator('.cs-status')).toContainText('Reviewed');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#csSave')]);
  const saved = (await readCaseFile(new Uint8Array(readFileSync((await dl.path())!))))!.case;
  expect(saved.decisions.filter(d => !d.undoes).map(d => d.kind)).toEqual(['ineligible', 'keep-apart']);
  expect(saved.decisions.some(d => d.undoes)).toBe(true);
  expect(saved.reviews.at(-1)?.reviewed).toBe(true);
});

test('sales: the sales register against GSTR-1, a decision, saved in the case file', async ({ page }) => {
  await newCase(page);
  await page.click('[data-go=files]');
  const dir = new URL('../../src/app/demo/revenue/', import.meta.url);
  await page.setInputFiles(
    '#csAdd',
    readdirSync(dir)
      .filter(f => /gstr1_/.test(f) || /sales_register/.test(f))
      .map(f => new URL(f, dir).pathname),
  );
  await page.locator('select[data-slot]').first().waitFor({ timeout: 30_000 });
  await page.locator('select[data-slot]').first().selectOption('sales-register');
  await page.click('[data-go=overview]');
  await expect(page.locator('.cs-grid tr', { hasText: 'GSTR-1' }).locator('td.ok').first()).toBeVisible();
  await page.click('[data-go=sales]');
  const tile = (label: string) => page.locator('.cs-tile', { hasText: label });
  await expect(tile('Documents').locator('b')).toHaveText('30', { timeout: 30_000 });
  await expect(tile('Matched').first().locator('b')).toHaveText('26');
  await expect(page.locator('.cs-status')).toContainText('need a look');
  await tile('In books, not in GSTR-1').click();
  await expect(page.locator('#csItems tr')).toHaveCount(3); // header + the two items
  // the revenue statements are on the same screen: books to GSTR-1, and a reason can be picked for a difference
  await expect(page.locator('h2', { hasText: 'Revenue statements' })).toBeVisible();
  await expect(page.locator('h3', { hasText: 'Books to GSTR-1' })).toBeVisible();
  await page.locator('select[data-act]').first().selectOption('keep-apart');
  await expect(page.locator('[data-undo]')).toHaveCount(1);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#csSave')]);
  const saved = (await readCaseFile(new Uint8Array(readFileSync((await dl.path())!))))!.case;
  expect(saved.decisions.map(d => [d.section, d.kind])).toEqual([['sales', 'keep-apart']]);
});

test('ledgers: portal ledgers against the books ledger from the flow demo files', async ({ page }) => {
  await newCase(page);
  await page.click('[data-go=files]');
  const dir = new URL('../../src/app/demo/flow/', import.meta.url);
  await page.setInputFiles(
    '#csAdd',
    readdirSync(dir)
      .filter(f => /ledger\.csv|liability_register|tally_gl_dump/.test(f))
      .map(f => new URL(f, dir).pathname),
  );
  const slot = page.locator('select[data-slot]').first();
  await slot.waitFor({ timeout: 30_000 });
  await slot.selectOption('gl-dump');
  await page.click('[data-go=ledgers]');
  const tile = (label: string) => page.locator('.cs-tile', { hasText: label });
  await expect(tile('Reconciling items').locator('b')).toHaveText('14', { timeout: 30_000 });
  await expect(tile('Cross-checks failed').locator('b')).toBeVisible();
  await expect(page.locator('.cs-status')).toContainText('need a look');
  await expect(page.locator('select[data-act]')).toHaveCount(0); // items have no actions: lines are moved in the lines panel
  await tile('Not explained').click();
  await expect(page.locator('.cs-list').last().locator('tr').nth(1)).toBeVisible();
});

test('annual: the GSTR-9 workbook built from the other sections of the case, summary shown, workbook downloadable', async ({
  page,
}) => {
  await newCase(page);
  await page.click('[data-go=files]');
  const itc = new URL('../../src/app/demo/itc/', import.meta.url);
  const rev = new URL('../../src/app/demo/revenue/', import.meta.url);
  await page.setInputFiles('#csAdd', [
    ...readdirSync(itc)
      .filter(f => /demo_2b_|purchase_register/.test(f))
      .map(f => new URL(f, itc).pathname),
    ...readdirSync(rev)
      .filter(f => /gstr1_|sales_register/.test(f))
      .map(f => new URL(f, rev).pathname),
  ]);
  const slots = page.locator('select[data-slot]');
  await slots.first().waitFor({ timeout: 30_000 });
  // the two registers each wait for their slot; the table redraws after every choice
  for (const [name, slot] of [
    ['purchase_register', 'purchase-register'],
    ['sales_register', 'sales-register'],
  ] as const)
    await page.locator('tr', { hasText: name }).locator('select[data-slot]').selectOption(slot);
  await page.click('[data-go=annual]');
  const tile = (label: string) => page.locator('.cs-tile', { hasText: label });
  await expect(tile('Checks that pass').locator('b')).toBeVisible({ timeout: 60_000 });
  await expect(tile('Checks to clear').locator('b')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-dl="0"]')]);
  expect(dl.suggestedFilename()).toBe('GSTR9_27AABCS1234F1Z5_2025-26.xlsx');
  const bytes = readFileSync((await dl.path())!);
  expect(bytes.subarray(0, 2).toString()).toBe('PK'); // an xlsx is a zip

  // the real workflow: open the workbook and save it in a spreadsheet program (LibreOffice stands in for Excel), drop it back, get the JSON
  if (existsSync('/usr/bin/soffice')) {
    const d = mkdtempSync(join(tmpdir(), 'jjshell-'));
    writeFileSync(join(d, 'in.xlsx'), bytes);
    spawnSync('soffice', ['--headless', '--convert-to', 'xlsx', '--outdir', join(d, 'out'), join(d, 'in.xlsx')], {
      timeout: 180_000,
    });
    await page.setInputFiles('[data-tool=json]', join(d, 'out', 'in.xlsx'));
    await expect(page.locator('#csToolOut')).toContainText('GSTR-9 upload JSON', { timeout: 60_000 });
    const [j] = await Promise.all([page.waitForEvent('download'), page.click('[data-json-dl]')]);
    expect(j.suggestedFilename()).toMatch(/_GSTR9_upload\.json$/);
    const json = JSON.parse(readFileSync((await j.path())!, 'utf8')) as { gstin: string };
    expect(json.gstin).toBe('27AABCS1234F1Z5');
  }
});

test('an old workpaper is opened and converted: settings, decisions and its source files come in', async ({ page }) => {
  const itc = new URL('../../src/app/demo/itc/', import.meta.url);
  const name = 'demo_2b_042025.json';
  const file = new Uint8Array(readFileSync(new URL(name, itc)));
  const state: SavedState = {
    v: 1,
    app: '0.20',
    tab: 'itc',
    gstin: '27AABCS1234F1Z5',
    fy: '2025-26',
    legal: 'Old Workpaper Co',
    savedAt: '2026-11-20T10:00:00Z',
    keys: {
      jjalias: { 'ABC TRADERS': '29AAAAA0000A1Z5' },
      'jjset:itc': { preset: 'strict' },
      'jjnote:itc:review:27AABCS1234F1Z5:2025-26': 'check March',
    },
    files: [{ p: 'f0', name, kind: 'GSTR-2B', size: file.length }],
  };
  const wb = await addStateSheets(await simpleXlsx('Sheet1', [['a'], ['b']]), {
    state,
    files: [{ name, kind: 'GSTR-2B', bytes: file }],
  });
  const d = mkdtempSync(join(tmpdir(), 'jjold-'));
  writeFileSync(join(d, 'ITC_Recon_old.xlsx'), wb);
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
  await page.goto(PAGE);
  await page.setInputFiles('#openFile', join(d, 'ITC_Recon_old.xlsx'));
  await expect(page.locator('.cs-top')).toContainText('Old Workpaper Co');
  await expect(page.locator('#csSaveState')).toHaveText('Unsaved changes'); // converted, not yet saved as a case file
  await page.click('[data-go=files]');
  await expect(page.locator('.cs-list')).toContainText(name);
  await expect(page.locator('.cs-list')).toContainText('GSTR-2B');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#csSave')]);
  const saved = (await readCaseFile(new Uint8Array(readFileSync((await dl.path())!))))!.case;
  expect(saved.decisions.map(x => [x.kind, x.key, x.value])).toEqual([['supplier-alias', 'ABC TRADERS', '29AAAAA0000A1Z5']]);
  expect(saved.setup.matching.itc).toEqual({ preset: 'strict' });
  expect(saved.notes.map(n => [n.scope, n.text])).toEqual([['itc:review', 'check March']]);
  expect(saved.files.map(f => [f.name, f.kind, f.source])).toEqual([[name, 'GSTR-2B', 'portal']]);
});

test('review & export: notes, review, decision log with undo, the ITC workbook from the case', async ({ page }) => {
  await newCase(page);
  await page.click('[data-go=files]');
  await page.setInputFiles('#csAdd', demoFiles());
  await page.locator('select[data-slot]').first().waitFor({ timeout: 30_000 });
  await page.locator('select[data-slot]').first().selectOption('purchase-register');
  await page.click('[data-go=purchases]');
  await expect(page.locator('.cs-tile', { hasText: 'Documents' }).locator('b')).toHaveText('25', { timeout: 30_000 });
  await page.click('[data-tab=invoices]');
  await page.locator('select[data-act]').first().selectOption('ineligible');
  await page.click('[data-go=review]');
  // the decision is in the log, in force, and can be undone from here
  await expect(page.locator('.cs-list tr', { hasText: 'marked ineligible' })).toContainText('in force');
  await page.click('[data-undo]');
  await expect(page.locator('.cs-list tr', { hasText: 'marked ineligible' })).toContainText('undone');
  await expect(page.locator('[data-undo]')).toHaveCount(1); // only the undo line itself can be undone (it brings the decision back)
  // a note and a review
  await page.selectOption('#rvScope', 'purchases');
  await page.fill('#rvText', 'Supplier confirmed the credit note by phone.');
  await page.click('#rvAdd');
  await expect(page.locator('.cs-list').nth(1)).toContainText('Supplier confirmed');
  await page.click('[data-review=purchases]');
  await expect(page.locator('.cs-list').first()).toContainText('Reviewed');
  // the ITC workbook comes from the case
  const [wb] = await Promise.all([page.waitForEvent('download'), page.click('#rvItc')]);
  expect(wb.suggestedFilename()).toMatch(/^ITC_Recon_27AABCS1234F1Z5_.*\.xlsx$/);
  // and the saved case carries the note and the review
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#csSave')]);
  const saved = (await readCaseFile(new Uint8Array(readFileSync((await dl.path())!))))!.case;
  expect(saved.notes.map(n => [n.scope, n.text])).toEqual([['purchases', 'Supplier confirmed the credit note by phone.']]);
  expect(saved.reviews.at(-1)).toMatchObject({ section: 'purchases', reviewed: true });
});

test('purchases: two documents matched by hand, then separated', async ({ page }) => {
  await newCase(page);
  await page.click('[data-go=files]');
  await page.setInputFiles('#csAdd', demoFiles());
  await page.locator('select[data-slot]').first().waitFor({ timeout: 30_000 });
  await page.locator('select[data-slot]').first().selectOption('purchase-register');
  await page.click('[data-go=purchases]');
  const tile = (label: string) => page.locator('.cs-tile', { hasText: label });
  await expect(tile('Documents').locator('b')).toHaveText('25', { timeout: 30_000 });
  await page.click('[data-tab=invoices]');
  const boxes = page.locator('input[data-pair]');
  await expect(boxes).toHaveCount(2); // the one document only in the books and the one only in 2B
  await expect(page.locator('#pcPair')).toBeDisabled();
  await boxes.nth(0).check();
  await expect(page.locator('#pcPair')).toBeDisabled(); // one side only
  await boxes.nth(1).check();
  await page.click('#pcPair');
  await expect(page.locator('.cs-list tr', { hasText: 'M001' })).toBeVisible();
  await expect(boxes).toHaveCount(0); // both are matched now
  await page.locator('.cs-list tr', { hasText: 'M001' }).locator('[data-undo]').click();
  await expect(boxes).toHaveCount(2);
});

test('purchases: GSTR-9 category set for an item and taken back; an unregistered supplier', async ({ page }) => {
  await newCase(page);
  await page.click('[data-go=files]');
  await page.setInputFiles('#csAdd', demoFiles());
  await page.locator('select[data-slot]').first().waitFor({ timeout: 30_000 });
  await page.locator('select[data-slot]').first().selectOption('purchase-register');
  await page.click('[data-go=purchases]');
  await expect(page.locator('.cs-tile', { hasText: 'Documents' }).locator('b')).toHaveText('25', { timeout: 30_000 });
  await page.click('[data-tab=suppliers]');
  await page.locator('#catItem').selectOption({ index: 1 });
  await page.locator('#catTreat').selectOption({ label: 'Not taken: No ITC taken (unregistered, no RCM)' });
  await page.click('#catSet');
  await expect(page.locator('#catItem option').nth(1)).toContainText('(yours)');
  await page.locator('#catItem').selectOption({ index: 1 });
  await page.click('#catClear');
  await expect(page.locator('#catItem option').nth(1)).not.toContainText('(yours)');
  // an unregistered supplier is a decision too
  const urd = page.locator('select[data-dec*="urd"]').first();
  await urd.selectOption('URDN');
  await expect(page.locator('.cs-list tr', { hasText: 'urd' }).first()).toBeVisible();
});

test("ledgers: a books line moved to another bucket from the lines panel, taken back by choosing the tool's own", async ({
  page,
}) => {
  await newCase(page);
  await page.click('[data-go=files]');
  const dir = new URL('../../src/app/demo/flow/', import.meta.url);
  await page.setInputFiles(
    '#csAdd',
    readdirSync(dir)
      .filter(f => /ledger\.csv|liability_register|tally_gl_dump/.test(f))
      .map(f => new URL(f, dir).pathname),
  );
  const slot = page.locator('select[data-slot]').first();
  await slot.waitFor({ timeout: 30_000 });
  await slot.selectOption('gl-dump');
  await page.click('[data-go=ledgers]');
  await expect(page.locator('.cs-tile', { hasText: 'Reconciling items' }).locator('b')).toHaveText('14', { timeout: 30_000 });
  const row = page.locator('tr[data-line]').first();
  await expect(row).toBeVisible();
  await row.locator('.lnBucket').selectOption({ index: 1 });
  await expect(page.locator('tr[data-line]').first().locator('.tag', { hasText: 'changed' })).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#csSave')]);
  const saved = (await readCaseFile(new Uint8Array(readFileSync((await dl.path())!))))!.case;
  const ch = saved.decisions.filter(d => d.kind === 'line-change');
  expect(ch).toHaveLength(1);
  expect(ch[0].key).not.toMatch(/^B:/); // keyed by the line, not its row
  await page.locator('tr[data-line]').first().locator('.lnBucket').selectOption({ index: 0 });
  await expect(page.locator('tr[data-line] .tag', { hasText: 'changed' })).toHaveCount(0);
});

test('review & export: the GST ledger flow workbook from the case', async ({ page }) => {
  await newCase(page);
  await page.click('[data-go=files]');
  const dir = new URL('../../src/app/demo/flow/', import.meta.url);
  await page.setInputFiles(
    '#csAdd',
    readdirSync(dir)
      .filter(f => /ledger\.csv|liability_register|tally_gl_dump/.test(f))
      .map(f => new URL(f, dir).pathname),
  );
  const slot = page.locator('select[data-slot]').first();
  await slot.waitFor({ timeout: 30_000 });
  await slot.selectOption('gl-dump');
  await page.click('[data-go=review]');
  const [wb] = await Promise.all([page.waitForEvent('download'), page.click('#rvFlow')]);
  expect(wb.suggestedFilename()).toMatch(/^GST_Flow_27AABCS1234F1Z5_2025-26\.xlsx$/);
  expect(readFileSync((await wb.path())!).length).toBeGreaterThan(20_000);
});

test('review & export: the Revenue reconciliation workbook from the case, with a reason chosen on the Sales screen', async ({
  page,
}) => {
  await newCase(page);
  await page.click('[data-go=files]');
  const dir = new URL('../../src/app/demo/revenue/', import.meta.url);
  await page.setInputFiles(
    '#csAdd',
    readdirSync(dir)
      .filter(f => /gstr1_/.test(f) || /sales_register/.test(f))
      .map(f => new URL(f, dir).pathname),
  );
  await page.locator('select[data-slot]').first().waitFor({ timeout: 30_000 });
  await page.locator('select[data-slot]').first().selectOption('sales-register');
  await page.click('[data-go=sales]');
  await expect(page.locator('.cs-tile', { hasText: 'Documents' }).locator('b')).toHaveText('30', { timeout: 30_000 });
  const reason = page.locator('select[data-dec*="\\"kind\\":\\"reason\\""]').first();
  await reason.selectOption('CANCELLED');
  await expect(page.locator('#csItems').locator('..').locator('.cs-list', { hasText: 'reason' }).first()).toBeVisible();
  await page.click('[data-go=review]');
  await expect(page.locator('.cs-list tr', { hasText: 'reason' }).first()).toContainText('in force');
  const [wb] = await Promise.all([page.waitForEvent('download'), page.click('#rvRev')]);
  expect(wb.suggestedFilename()).toMatch(/^Revenue_Reco_27AABCS1234F1Z5_2025-26\.xlsx$/);
  expect(readFileSync((await wb.path())!).length).toBeGreaterThan(10_000);
});

test('purchases: an ITC reversal typed in, listed, and removed', async ({ page }) => {
  await newCase(page);
  await page.click('[data-go=files]');
  await page.setInputFiles('#csAdd', demoFiles());
  await page.locator('select[data-slot]').first().waitFor({ timeout: 30_000 });
  await page.locator('select[data-slot]').first().selectOption('purchase-register');
  await page.click('[data-go=purchases]');
  await expect(page.locator('.cs-tile', { hasText: 'Documents' }).locator('b')).toHaveText('25', { timeout: 30_000 });
  await page.click('[data-tab=suppliers]');
  await page.click('#rvAddLine');
  await expect(page.locator('#rvLineErr')).toContainText('needs a month');
  await page.locator('#rvMonth').selectOption({ index: 4 });
  await page.locator('#rvRule').selectOption({ index: 1 });
  await page.fill('#rvNarr', 'Rule 38 reversal');
  await page.fill('#rvAmt0', '250');
  await page.click('#rvAddLine');
  await expect(page.locator('.cs-list tr', { hasText: 'Rule 38 reversal' })).toBeVisible();
  await page.locator('.cs-list tr', { hasText: 'Rule 38 reversal' }).locator('button', { hasText: 'remove' }).click();
  await expect(page.locator('.cs-list tr', { hasText: 'Rule 38 reversal' })).toHaveCount(0);
});

test('sales: no sales register, the sales are read from a ledger dump and its revenue ledgers can be classed', async ({
  page,
}) => {
  await newCase(page);
  await page.click('[data-go=files]');
  const dir = new URL('../fixtures/revenue/', import.meta.url);
  await page.setInputFiles(
    '#csAdd',
    readdirSync(dir)
      .filter(f => /gstr1_/.test(f) || /gl_dump/.test(f))
      .map(f => new URL(f, dir).pathname),
  );
  await page.locator('select[data-slot]').first().waitFor({ timeout: 30_000 });
  await page.locator('select[data-slot]').first().selectOption('gl-dump');
  await page.click('[data-go=sales]');
  await expect(page.locator('h3', { hasText: 'Revenue ledgers' })).toBeVisible({ timeout: 30_000 });
  const cls = page.locator('select[data-dec*="revenue-class"]').first();
  await cls.selectOption('nongst');
  await expect(page.locator('.cs-list tr', { hasText: 'revenue-class' }).first()).toBeVisible();
});

test('set-up: matching rules for purchases (preset, a single rule, tolerance) are saved in the case', async ({ page }) => {
  await newCase(page);
  await page.click('[data-go=setup]');
  await expect(page.locator('#msCard .wp-badge')).toHaveText('Standard');
  await page.click('[data-ms-preset=Strict]');
  await expect(page.locator('#msCard .wp-badge')).toHaveText('Strict');
  await expect(page.locator('[data-ms-rule=digits]')).not.toBeChecked();
  await page.check('[data-ms-rule=digits]');
  await expect(page.locator('#msCard .wp-badge')).toHaveText('Custom');
  await page.fill('[data-ms=tol]', '5');
  await page.locator('[data-ms=tol]').blur();
  await expect(page.locator('[data-ms=tol]')).toHaveValue('5');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#csSave')]);
  const saved = (await readCaseFile(new Uint8Array(readFileSync((await dl.path())!))))!.case;
  const m = (saved.setup.matching.itc as { match: { tol: number; rules: { digits: boolean; exact: boolean } } }).match;
  expect(m.tol).toBe(5);
  expect(m.rules.digits).toBe(true);
  expect(m.rules.exact).toBe(true);
});

test('purchases: the register columns are shown, one is remapped and the choice is kept in the case', async ({ page }) => {
  await newCase(page);
  await page.click('[data-go=files]');
  await page.setInputFiles('#csAdd', demoFiles());
  await expect(page.locator('.cs-list tr').nth(1)).toBeVisible({ timeout: 30_000 });
  await page.locator('select[data-slot]').first().selectOption('purchase-register');
  await page.click('[data-go=purchases]');
  await page.click('[data-tab=data]');
  const card = page.locator('#rmapCard');
  await expect(card).toContainText('Data & mapping', { timeout: 30_000 });
  await expect(card).toContainText('Read automatically');
  await expect(card).toContainText('GSTR-2B file(s)');
  // take the invoice number column away: the register can no longer be read and says what is missing
  await card.locator('select[data-rmap=field][data-id=no]').selectOption('');
  await expect(card).toContainText('Needs mapping');
  await expect(card).toContainText('We could not find a column for');
  // back to automatic
  await card.locator('button[data-rmap=reset]').click();
  await expect(card).toContainText('Read automatically');
  await page.click('[data-tab=invoices]');
  await expect(page.locator('#csItems')).toBeVisible({ timeout: 30_000 });
  await page.click('[data-tab=data]');
  // a changed ITC type default is kept in the saved case
  await card.locator('select[data-k=itcType]').selectOption('Capital Goods');
  await expect(card).toContainText('Changed by you');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#csSave')]);
  const saved = (await readCaseFile(new Uint8Array(readFileSync((await dl.path())!))))!.case;
  const m = Object.values(saved.setup.mapping ?? {});
  expect(m.length).toBe(1);
  expect(m[0].defaults?.itcType).toBe('Capital Goods');
});

test('purchases: no register, the books are built from a ledger dump and an account role can be changed', async ({ page }) => {
  await newCase(page);
  await page.click('[data-go=files]');
  const dir = new URL('../../src/app/demo/flow/', import.meta.url);
  await page.setInputFiles(
    '#csAdd',
    readdirSync(dir)
      .filter(f => /demo_2b_/.test(f) || /tally_gl_dump/.test(f))
      .map(f => new URL(f, dir).pathname),
  );
  await page.locator('select[data-slot]').first().waitFor({ timeout: 30_000 });
  await page.locator('select[data-slot]').first().selectOption('gl-dump');
  await page.click('[data-go=purchases]');
  await page.click('[data-tab=data]');
  await expect(page.locator('#srcCard [data-source=ledger].is-selected')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#glCard')).toContainText('Purchases built from the ledger dump', { timeout: 30_000 });
  await expect(page.locator('#glCard')).toContainText('limits');
  await page.click('[data-tab=invoices]');
  await expect(page.locator('#csItems')).toBeVisible();
  await page.click('[data-tab=data]');
  const sel = page.locator('#glLedgers select[data-dec*="ledger-role"]').first();
  await sel.selectOption('ignore');
  await expect(page.locator('.cs-list tr', { hasText: 'ledger-role' }).first()).toBeVisible();
});

test('purchases: books and 2B at a glance, with totals, a supplier breakup and a month filter', async ({ page }) => {
  await newCase(page);
  await page.click('[data-go=files]');
  await page.setInputFiles('#csAdd', demoFiles());
  await page.locator('select[data-slot]').first().waitFor({ timeout: 30_000 });
  await page.locator('select[data-slot]').first().selectOption('purchase-register');
  await page.click('[data-go=purchases]');
  await page.click('[data-tab=summary]');
  const card = page.locator('#sumCard');
  await expect(card).toContainText('Books and GSTR-2B at a glance', { timeout: 30_000 });
  await expect(card.locator('#sumTotals')).toContainText('Total tax');
  await expect(card.locator('#sumSuppliers tr')).not.toHaveCount(1);
  const whole = await card.locator('#sumTotals tr').nth(1).innerText();
  await page.locator('#pcMonth').selectOption({ index: 1 });
  await expect(page.locator('#sumCard h3')).toContainText('·');
  expect(await page.locator('#sumTotals tr').nth(1).innerText()).not.toBe(whole);
});

test('purchases: filter as you type, sort, select all and one action for the selected rows, then take it back', async ({
  page,
}) => {
  await newCase(page);
  await page.click('[data-go=files]');
  await page.setInputFiles('#csAdd', demoFiles());
  await page.locator('select[data-slot]').first().waitFor({ timeout: 30_000 });
  await page.locator('select[data-slot]').first().selectOption('purchase-register');
  await page.click('[data-go=purchases]');
  await expect(page.locator('.cs-tile', { hasText: 'Documents' }).locator('b')).toHaveText('25', { timeout: 30_000 });
  await page.click('[data-tab=invoices]');
  const rows = page.locator('#csItems tr');
  const all = (await rows.count()) - 1;
  expect(all).toBeGreaterThan(10);
  // the filter works while typing, with no Enter and no click away
  await page.locator('#pcSearch').click();
  await page.keyboard.type('zzzznothing');
  await expect(rows).toHaveCount(2); // header + "No items."
  await page.locator('#pcSearch').fill('');
  await expect(rows).toHaveCount(all + 1);
  // a status filter and a sort
  const statusSel = page.locator('#pcStatus');
  await statusSel.selectOption({ index: 1 });
  expect((await rows.count()) - 1).toBeLessThan(all);
  await statusSel.selectOption('');
  await page.locator('[data-sort="0"]').click();
  await expect(page.locator('[data-sort="0"]')).toContainText('▲');
  // select all, then one action for all of them
  await page.locator('#selAll').check();
  await expect(page.locator('#bulkBar')).toContainText(`${all} selected`);
  await page.selectOption('#bulkAct', { label: 'Keep apart (never match)' });
  await page.click('#bulkGo');
  await expect(page.locator('.cs-list [data-undo]')).toHaveCount(all);
  await expect(page.locator('#bulkBar')).toBeHidden();
  // take them all back in one go
  await page.locator('#selAll').check();
  await page.selectOption('#bulkAct', '__take-back');
  await page.click('#bulkGo');
  await expect(page.locator('.cs-list [data-undo]')).toHaveCount(0);
});

test('purchases: invoice filters, then the GSTR-9 category set for all selected rows at once, and cleared', async ({ page }) => {
  await newCase(page);
  await page.click('[data-go=files]');
  await page.setInputFiles('#csAdd', demoFiles());
  await page.locator('select[data-slot]').first().waitFor({ timeout: 30_000 });
  await page.locator('select[data-slot]').first().selectOption('purchase-register');
  await page.click('[data-go=purchases]');
  await expect(page.locator('.cs-tile', { hasText: 'Documents' }).locator('b')).toHaveText('25', { timeout: 30_000 });
  await page.click('[data-tab=invoices]');
  const rows = page.locator('#csItems tr');
  const all = (await rows.count()) - 1;
  // filters: needs a look (not matched) leaves fewer rows; clear brings them back
  await page.locator('input[data-xf=look]').click();
  expect((await rows.count()) - 1).toBeLessThan(all);
  expect((await rows.count()) - 1).toBeGreaterThan(0);
  await page.click('#xfClear');
  await expect(rows).toHaveCount(all + 1);
  await page.locator('input[data-xf=diffOnly]').click();
  expect((await rows.count()) - 1).toBeLessThan(all);
  await page.click('#xfClear');
  // a category for all selected rows
  await page.locator('#selAll').check();
  await page.selectOption('#bulkAct', { label: 'Set GSTR-9 category…' });
  await expect(page.locator('#bulkCat')).toBeVisible();
  await page.selectOption('#bulkTreat', { label: 'No ITC taken (unregistered, no RCM)' });
  await page.click('#bulkGo');
  await expect(page.locator('.cs-list [data-undo]')).toHaveCount(all);
  // and cleared again for all of them
  await page.locator('#selAll').check();
  await page.selectOption('#bulkAct', { label: 'Clear GSTR-9 category' });
  await page.click('#bulkGo');
  await expect(page.locator('.cs-list [data-undo]')).toHaveCount(0);
});

test('purchases: the Suppliers tab lists every supplier, opens its invoices, and marks the selected ones unregistered', async ({
  page,
}) => {
  await newCase(page);
  await page.click('[data-go=files]');
  await page.setInputFiles('#csAdd', demoFiles());
  await page.locator('select[data-slot]').first().waitFor({ timeout: 30_000 });
  await page.locator('select[data-slot]').first().selectOption('purchase-register');
  await page.click('[data-go=purchases]');
  await expect(page.locator('.cs-tile', { hasText: 'Documents' }).locator('b')).toHaveText('25', { timeout: 30_000 });
  await page.click('[data-tab=suppliers]');
  const rows = page.locator('#supTable tr');
  const n = (await rows.count()) - 1;
  expect(n).toBeGreaterThan(1);
  // a filter by status leaves fewer, then goes
  await page.locator('select[data-xf=sup_status]').selectOption('Agrees');
  expect((await rows.count()) - 1).toBeLessThan(n);
  await page.click('#supClear');
  await expect(rows).toHaveCount(n + 1);
  // open the invoices of the first supplier: the Invoices tab is filtered to it
  await page.locator('[data-opensup]').first().click();
  await expect(page.locator('#xfBar')).toContainText('Supplier:');
  const total = await page.locator('#csItems tr').count();
  expect(total - 1).toBeLessThan(25);
  await page.click('#xfClear');
  // select all suppliers and mark them unregistered: one decision for each supplier
  await page.click('[data-tab=suppliers]');
  await page.locator('#supAll').check();
  await page.selectOption('#supAct', 'URDN');
  await page.click('#supGo');
  await expect(page.locator('.cs-list [data-undo]')).toHaveCount(n);
});

test('purchases: shift-click ticks a range of rows', async ({ page }) => {
  await newCase(page);
  await page.click('[data-go=files]');
  await page.setInputFiles('#csAdd', demoFiles());
  await page.locator('select[data-slot]').first().waitFor({ timeout: 30_000 });
  await page.locator('select[data-slot]').first().selectOption('purchase-register');
  await page.click('[data-go=purchases]');
  await expect(page.locator('.cs-tile', { hasText: 'Documents' }).locator('b')).toHaveText('25', { timeout: 30_000 });
  await page.click('[data-tab=invoices]');
  const boxes = page.locator('#csItems input[data-sel]');
  await boxes.nth(1).click();
  await boxes.nth(5).click({ modifiers: ['Shift'] });
  await expect(page.locator('#bulkBar')).toContainText('5 selected');
});
