// 경로마다 새 페이지로 연다(앞 화면 상태가 남지 않게).
const { chromium } = require('playwright');
(async () => {
  const [base, prefix, ...routes] = process.argv.slice(2);
  const b = await chromium.launch(); const errs = [];
  for (const r of routes) {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    p.on('pageerror', e => errs.push(r + ': ' + e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(r + ': ' + m.text()); });
    await p.goto(base + r, { waitUntil: 'networkidle' }).catch(()=>{});
    await p.waitForTimeout(2500);
    await p.screenshot({ path: `/srv/shots/${prefix}-${r.replace(/^#\/?/, '').replace(/[^a-z0-9]+/gi,'_')}.png`, fullPage: true });
    await p.close();
  }
  console.log(errs.slice(0, 20).join('\n'));
  await b.close();
})();
