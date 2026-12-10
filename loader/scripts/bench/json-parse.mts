import fs from 'fs';
const f=process.argv[2]; const t0=Date.now();
const j=JSON.parse(new TextDecoder().decode(new Uint8Array(fs.readFileSync(f))));
console.log('JSON parse ok',(Date.now()-t0)+'ms','rss MB',Math.round(process.memoryUsage().rss/1e6), Object.keys(j.data.docdata.b2b).length);
