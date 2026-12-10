import fs from 'fs';
import { addStateSheets } from '../../src/case/state.ts';
import { simpleXlsx } from '../../src/io/xlsxbook.ts';
const f = process.argv[2]; const t0 = Date.now(); let peak=0;
const iv=setInterval(()=>{peak=Math.max(peak,process.memoryUsage().rss)},100);
try {
  const bytes = new Uint8Array(fs.readFileSync(f));
  const base = await simpleXlsx('x',[[1]]);
  const out = await addStateSheets(base, { state: { files:[{p:'001_a',name:f,kind:'x',size:bytes.length}] } as any, files:[{name:f,kind:'x',bytes} as any] });
  console.log('SAVE OK out MB', Math.round(out.length/1e6), (Date.now()-t0)+'ms');
} catch(e:any){ console.log('SAVE FAIL', String(e.message||e).slice(0,150), (Date.now()-t0)+'ms'); }
clearInterval(iv); console.log('peak RSS MB', Math.round(Math.max(peak,process.memoryUsage().rss)/1e6));
