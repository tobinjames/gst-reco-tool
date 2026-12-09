// S1 spike checks: what the new shell needs from the browser, run from an http origin and from a local file.
// The pickers (showSaveFilePicker, showDirectoryPicker) need a person; they are in the manual list in docs/architecture/s1-spike.md.
import { expect, test } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';

/** what spike/s1.html puts on window */
interface S1 {
  caps(): { idb: boolean; locks: boolean; secure: boolean };
  writeDraft(id: string, v: unknown): Promise<unknown>;
  readDraft(id: string): Promise<unknown>;
  takeLock(id: string): Promise<boolean>;
  releaseLock(): void;
  handleRoundTrip(): Promise<{ first: string; second: string; names: string[]; sameEntry: boolean }>;
}
const HTML = readFileSync(new URL('../../spike/s1.html', import.meta.url), 'utf8');
const FILE_URL = new URL('../../spike/s1.html', import.meta.url).href;
let server: Server;
let base = '';
test.beforeAll(async () => {
  server = createServer((_, res) => res.setHeader('content-type', 'text/html').end(HTML));
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}/`;
});
test.afterAll(() => server.close());

for (const where of ['http', 'file'] as const) {
  test.describe(where, () => {
    const url = () => (where === 'http' ? base : FILE_URL);

    test('capabilities', async ({ page }) => {
      await page.goto(url());
      const caps = await page.evaluate(() => (window as unknown as { s1: S1 }).s1.caps());
      console.log(where, JSON.stringify(caps));
      expect(caps.idb).toBe(true);
    });

    test('draft survives a reload', async ({ page }) => {
      await page.goto(url());
      let ok = true;
      try {
        await page.evaluate(() => (window as unknown as { s1: S1 }).s1.writeDraft('X', { rows: 3 }));
        await page.reload();
        const d = await page.evaluate(() => (window as unknown as { s1: S1 }).s1.readDraft('X'));
        expect(d).toEqual({ rows: 3 });
      } catch (e) {
        ok = false;
        console.log(where, 'draft: not available', String(e).split('\n')[0]);
      }
      if (where === 'http') expect(ok).toBe(true);
    });

    test('one tab per case', async ({ context }) => {
      const a = await context.newPage();
      const b = await context.newPage();
      await a.goto(url());
      await b.goto(url());
      expect(await a.evaluate(() => (window as unknown as { s1: S1 }).s1.takeLock('X'))).toBe(true);
      expect(await b.evaluate(() => (window as unknown as { s1: S1 }).s1.takeLock('X'))).toBe(false); // second tab: read-only
      expect(await b.evaluate(() => (window as unknown as { s1: S1 }).s1.takeLock('Y'))).toBe(true); // another case is free
      await a.evaluate(() => (window as unknown as { s1: S1 }).s1.releaseLock());
      expect(await b.evaluate(() => (window as unknown as { s1: S1 }).s1.takeLock('X'))).toBe(true); // freed when the first tab lets go
    });

    test('save in place through a file handle, folder handle remembered', async ({ page }) => {
      await page.goto(url());
      if (where === 'file') {
        // measured: Chromium refuses origin-private storage to a file page (SecurityError). The pickers are checked by hand.
        await expect(page.evaluate(() => (window as unknown as { s1: S1 }).s1.handleRoundTrip())).rejects.toThrow(
          /SecurityError|unsafe/,
        );
        return;
      }
      const r = await page.evaluate(() => (window as unknown as { s1: S1 }).s1.handleRoundTrip());
      expect(r.first).toBe('v1');
      expect(r.second).toBe('v2-saved-in-place'); // second write replaced the first in the same file
      expect(r.names).toEqual(expect.arrayContaining(['GST portal', '27AABCS1234F1Z5_2025-26_Case.xlsx']));
      expect(r.sameEntry).toBe(true);
    });
  });
}
