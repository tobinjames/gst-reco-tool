// Browser smoke test: open the BUILT page (dist/index.html) in Chromium, press "Try with demo files" on each tab, go through
// every step with the Next button, build the workbook and check the download against the golden snapshots (test/golden).
// Run: npm run build && npm run test:e2e   (not part of npm test; CI runs it as its own job)
import { expect, test, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { dumpBook } from '../golden/dump';
import { STEPS, type TabId } from '../../src/app/wizard';

const PAGE = new URL('../../dist/index.html', import.meta.url);
const GOLDEN = new URL('../golden/snapshots/', import.meta.url);

/** the sheets of a golden snapshot, as one line per cell */
function goldenSheets(scenario: string): Record<string, string[]> {
  const snap = JSON.parse(readFileSync(new URL(`${scenario}.json`, GOLDEN), 'utf8')) as {
    workbook: { sheets: Record<string, string[]> };
  };
  return snap.workbook.sheets;
}

/**
 * The headline numbers of a sheet: every cell that holds a plain number, and every formula that holds no text. Text cells
 * (client name, "built at" time, preparer) are left out because the page fills them in from the demo files, the golden
 * runner does not.
 */
function numbers(lines: string[]): string[] {
  return lines.filter(l => /^[A-Z]+\d+ \| -?\d+(\.\d+)?$/.test(l) || (/^[A-Z]+\d+ \| =/.test(l) && !l.includes('"')));
}
/** only the plain numbers, without their cell addresses and in sorted order: the same figures wherever they sit */
const values = (lines: string[]) =>
  lines
    .filter(l => /^[A-Z]+\d+ \| -?\d+(\.\d+)?$/.test(l))
    .map(l => l.split(' | ')[1])
    .sort();

/** which button builds the workbook on each tab, which golden scenario has the same data, and what the build is called */
const TAB: Record<TabId, { build: string; golden: string; file: RegExp }> = {
  itc: { build: '#build', golden: 'itc-demo', file: /^ITC_Recon_.*\.xlsx$/ },
  flow: { build: '#flBuild', golden: 'flow-demo', file: /^GST_Flow_.*\.xlsx$/ },
  revenue: { build: '#rvBuild', golden: 'revenue-demo', file: /^Revenue_Reco_.*\.xlsx$/ },
  // The Annual tab has no golden scenario on the demo files (annual-synthetic uses other data): it is checked against
  // annual-synthetic for the sheet list and against itc-demo for the purchase numbers (same files, same engine).
  annual: { build: '#build', golden: 'annual-synthetic', file: /^GSTR9_.*\.xlsx$/ },
};

/** the demo files are read and accepted without asking: the Next button opens and no "Please check" panel appears */
async function addDemoFiles(page: Page) {
  await page.click('#wizDemo');
  await expect(page.locator('#c-files')).toContainText('demo_');
  await expect(page.locator('#wizNext'), 'demo files are accepted without a confirm click').toBeEnabled({ timeout: 20_000 });
  await expect(page.locator('button[data-confirm]')).toHaveCount(0);
}

test.beforeAll(() => {
  if (!existsSync(PAGE)) throw new Error('dist/index.html is missing. Run: npm run build');
});

for (const tab of Object.keys(TAB) as TabId[]) {
  test(`${tab}: demo files, every step, built workbook`, async ({ page }) => {
    const problems: string[] = [];
    page.on('console', m => m.type() === 'error' && problems.push(`console: ${m.text()}`));
    page.on('pageerror', e => problems.push(`page error: ${e.message}`));

    await page.goto(PAGE.href);
    await page.click(`button.home-card[data-t="${tab}"]`);
    await addDemoFiles(page);

    // a step with a `when` (the Ledger dump step) is on the page only when its condition holds: take the steps the page shows
    const shown = await page.locator('.wiz-steps .wt').allTextContents();
    const steps = STEPS[tab].filter(s => shown.includes(s.title));
    let bytes: Uint8Array | undefined;
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      await expect(page.locator('.wiz-head b')).toHaveText(`Step ${i + 1} of ${steps.length} · ${step.title}`);

      // every card the step names is in the page, and the step shows something
      const ids = [...step.cards, ...(step.sub ?? [])];
      for (const id of ids) await expect(page.locator(`#${id}`), `card #${id} of step "${step.title}"`).toHaveCount(1);
      if (!(step.sub ?? []).length) {
        await expect
          .poll(
            async () => {
              let shown = 0;
              for (const id of step.cards) if (await page.locator(`#${id}`).isVisible()) shown++;
              return shown;
            },
            { message: `step "${step.title}" shows none of its cards`, timeout: 10_000 },
          )
          .toBeGreaterThan(0);
      }
      // a step with sub-tabs: open each one, and its card shows
      for (const id of step.sub ?? []) {
        await page
          .locator('#sectabs button[data-s]')
          .nth((step.sub ?? []).indexOf(id))
          .click();
        await expect(page.locator(`#${id}`), `sub-tab #${id} of step "${step.title}"`).toBeVisible();
      }

      if (step.id === 'build') {
        const [download] = await Promise.all([page.waitForEvent('download'), page.click(TAB[tab].build)]);
        expect(download.suggestedFilename()).toMatch(TAB[tab].file);
        bytes = new Uint8Array(readFileSync(await download.path()));
      }
      if (i < steps.length - 1) await page.click('#wizNext');
      else await expect(page.locator('#wizNext')).toHaveCount(0);
    }

    expect(problems, 'errors in the browser console').toEqual([]);

    // the downloaded workbook: same sheets and headline numbers as the golden snapshot
    expect(bytes, 'no workbook was downloaded').toBeDefined();
    const book = await dumpBook(bytes!);
    const gold = goldenSheets(TAB[tab].golden);
    expect(Object.keys(book.sheets), 'sheet names').toEqual(Object.keys(gold));
    if (tab === 'annual') {
      const purchases = goldenSheets('itc-demo');
      for (const s of ['Recon_Purchases', 'Books_Purchase', 'RAW_2B'])
        expect(values(book.sheets[s]), `numbers on ${s}`).toEqual(values(purchases[s]));
      return;
    }
    for (const [name, lines] of Object.entries(gold)) {
      // the flow tab reads the portal ledger files in another order than the golden runner: same lines, other order
      if (name === 'Portal_Lines') expect(values(book.sheets[name]), `numbers on ${name}`).toEqual(values(lines));
      else expect(numbers(book.sheets[name]), `numbers on ${name}`).toEqual(numbers(lines));
    }
  });
}
