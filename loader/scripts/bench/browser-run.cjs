const { chromium } = require('/home/user/repo/loader/node_modules/playwright');
(async () => {
  const f = process.argv[2];
  const b = await chromium.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox']});
  const p = await b.newPage();
  p.on('crash', () => console.log('PAGE CRASHED'));
  await p.setContent('<input type=file id=f>');
  await p.addScriptTag({ path: '/home/user/scratch/b.js' });
  await p.setInputFiles('#f', f);
  const t0 = Date.now();
  try {
    const r = await Promise.race([p.evaluate(async () => { const file = document.getElementById('f').files[0]; return await window.run(file); }), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout 300s')), 300000))]);
    console.log(f, 'OK', JSON.stringify(r));
  } catch (e) { console.log(f, 'FAIL', String(e.message).slice(0, 200), Date.now() - t0 + 'ms'); }
  await b.close();
})();
