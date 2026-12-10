import { readTable } from '../../src/engine/parse/register';
(window as unknown as { run: unknown }).run = async (f: File) => {
  const t0 = performance.now();
  const bytes = new Uint8Array(await f.arrayBuffer());
  const s = await readTable(f.name, bytes);
  return { rows: s[0].rows.length, ms: Math.round(performance.now() - t0) };
};
