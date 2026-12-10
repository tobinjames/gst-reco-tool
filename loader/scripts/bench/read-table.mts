import fs from 'fs';
import { readTable } from '../../src/engine/parse/register.ts';
const f = process.argv[2]; const t0 = Date.now(); let peak = 0;
const iv = setInterval(()=>{peak=Math.max(peak,process.memoryUsage().rss)},100);
try {
  const bytes = new Uint8Array(fs.readFileSync(f));
  const s = await readTable(f, bytes);
  console.log('OK', f, 'rows', s[0].rows.length, (Date.now()-t0)+'ms');
} catch(e:any){ console.log('FAIL', f, String(e.message||e).slice(0,150), (Date.now()-t0)+'ms'); }
clearInterval(iv); console.log('peak RSS MB', Math.round(Math.max(peak,process.memoryUsage().rss)/1e6));
