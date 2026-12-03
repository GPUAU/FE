// 같은 조작을 옛/새 화면에서 하고 화면을 찍는다.  node interact.cjs <name> <oldurl> <newurl> <steps.json>
const { chromium } = require('playwright');
(async () => {
  const [name, oldUrl, newUrl, stepsJson] = process.argv.slice(2);
  const steps = JSON.parse(stepsJson);
  const b = await chromium.launch(); const errs = [];
  for (const [prefix, url] of [['old', oldUrl], ['new', newUrl]]) {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    p.on('pageerror', e => errs.push(prefix + ': ' + e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(prefix + ': ' + m.text()); });
    await p.goto(url, { waitUntil: 'networkidle' }).catch(()=>{});
    await p.waitForTimeout(2000);
    for (const [kind, sel, value] of steps) {
      if (kind === 'click') await p.click(sel);
      else if (kind === 'select') await p.selectOption(sel, value);
      else if (kind === 'fill') await p.fill(sel, value);
      else if (kind === 'press') await p.keyboard.press(sel);
      else if (kind === 'top') await p.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
      else if (kind === 'type') { await p.focus(sel); await p.keyboard.type(value); }
      else if (kind === 'eval') await p.evaluate(sel);
      else if (kind === 'reload') await p.reload({ waitUntil: 'networkidle' }).catch(()=>{});
      else if (kind === 'upload') await p.setInputFiles(sel, value);
      await p.waitForTimeout(value && kind==='wait' ? +value : 1200);
    }
    await p.screenshot({ path: `/srv/shots/${prefix}-${name}.png`, fullPage: steps.at(-1)?.[0] !== 'viewport' });
    await p.close();
  }
  console.log(errs.filter(e=>!e.includes('502')).slice(0, 20).join('\n'));
  await b.close();
})();
