import assert from 'node:assert/strict';
import test from 'node:test';
import { createRenderer, defineComponent, h, nextTick } from 'vue';
import { useForecast } from '../src/components/forecast/useForecast.js';
import { saveContractHandoff } from '../src/stores/contract-handoff.js';
import { fxState, setManualFx } from '../src/stores/fx.js';
import { chunkPlan } from '../src/components/forecast/forecast-engine.js';

test('reproduces the Spring batch schedule for every supported path count', () => {
  assert.deepEqual(chunkPlan(5000), [100,400,1000,1500,2000]);
  for(const n of [1000,2000,5000]) {
    const batches=chunkPlan(n);
    assert.equal(batches.reduce((a,b)=>a+b,0),n);
    assert.ok(batches.every(count=>count>=100&&count<=5000));
  }
});

function mountForecast() {
  let forecast;
  const renderer=createRenderer({
    createElement:()=>({}),insert(){},remove(){},patchProp(){},parentNode:()=>null,nextSibling:()=>null,
    setText(){},setElementText(){},createText:()=>({}),createComment:()=>({}),
  });
  const app=renderer.createApp(defineComponent({
    setup(){forecast=useForecast();return ()=>h('section');}
  }));
  app.mount({});
  return { forecast, app };
}

test('a report handoff feeds both terms and all tiers, and editing clears old results', async t => {
  const requests=[];
  const envelope=data=>new Response(JSON.stringify({isSuccess:true,result:data}));
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(url==='/api/v1/catalog') return envelope({models:[]});
    if(url!=='/api/v1/contract-price-scenarios') return envelope({});
    const body=JSON.parse(options.body);
    requests.push(body);
    const prices=[body.basePrice,...Array(body.termMonths).fill(3)];
    return envelope({paths:Array.from({length:body.nPaths},()=>({prices,dropMonth:1})),metadata:{modelCode:body.model,algorithmVersion:'fixture'}});
  });
  saveContractHandoff({model:'H100',years:5,priceUsd:4,gpuCount:8,utilization:50,priceSource:'review'});
  const { forecast, app } = mountForecast();
  t.after(() => app.unmount());
  assert.equal(forecast.ctx.value.MODEL,'H100');
  assert.equal(forecast.ctx.value.M,60);
  assert.equal(forecast.ctx.value.CONTRACT,4);
  assert.equal(forecast.ctx.value.HOURS,730*8*.5);
  forecast.form.value.count=1000;
  forecast.closeTour();
  await forecast.run();
  assert.equal(forecast.error.value,false,forecast.message.value);
  assert.equal(forecast.acc.value.sim.n,1000);
  assert.equal(forecast.acc.value.sim.g50,60*730*8*.5);
  assert.equal(forecast.acc.value.sim.win,1);
  assert.equal(forecast.acc.value.sim.years.length,5);
  assert.equal(Object.keys(forecast.results.value).length,5);
  assert.deepEqual(Object.keys(forecast.periods.value),['36','60']);
  assert.ok(requests.every(body=>body.model==='H100'));
  assert.equal(forecast.ctx.value.META.algorithmVersion,'fixture');
  assert.match(forecast.analysis.value.summary(),/H100 5년 고정가 검토/);
  forecast.form.value.price=0;
  await nextTick();
  assert.equal(forecast.acc.value,undefined);
  const before=requests.length;
  await forecast.run();
  assert.equal(requests.length,before);
  assert.match(forecast.message.value,/제안가/);
});

test('simulation keeps updating across navigation and resets only when the incoming conditions require it', async t => {
  const envelope = data => new Response(JSON.stringify({ isSuccess: true, result: data }));
  let release, waiting;
  const secondRequest = new Promise(resolve => { waiting = resolve; });
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url !== '/api/v1/contract-price-scenarios') return envelope({});
    if (++requests === 2) {
      waiting();
      await new Promise(resolve => { release = resolve; });
    }
    const { nPaths, termMonths, basePrice } = JSON.parse(options.body);
    const prices = Array(termMonths + 1).fill(basePrice);
    return envelope({ paths: Array.from({ length: nPaths }, () => ({ prices, dropMonth: 1 })) });
  });
  const payload = { source: 'decision', model: 'H100', years: 4, priceUsd: 6, gpuCount: 3, utilization: 80,
    irr: { initial: 77000, opex: 13000, salvage: 4500, target: 9 } };
  saveContractHandoff(payload);
  const first = mountForecast();
  const { forecast } = first;
  assert.equal(forecast.ctx.value.MODEL, 'H100');
  assert.match(forecast.from.value, /가동률·가격 검토/);
  assert.match(forecast.message.value, /4년은 지원하지 않아/);
  assert.deepEqual(forecast.ctx.value.IRR_IN, { inv: 77000, opex: 13000, salv: 4500, tgt: 0.09 });
  assert.equal(forecast.form.value.exampleCost, false);
  forecast.form.value.count = 1000;
  const pending = forecast.run();
  await secondRequest;
  assert.match(forecast.message.value, /시나리오 계산 중 · 제안가 수준/);
  assert.equal(forecast.progress.value, 100);
  first.app.unmount();
  const returned = mountForecast();
  assert.equal(returned.forecast.running.value, true);
  assert.equal(returned.forecast.progress.value, 100);
  release();
  await pending;
  returned.app.unmount();
  const completed = mountForecast();
  assert.equal(completed.forecast.progress.value, 1000);
  assert.equal(completed.forecast.acc.value.sim.n, 1000);
  assert.match(completed.forecast.message.value, /완료 · 시나리오 1,000개/);
  completed.app.unmount();

  saveContractHandoff(payload);
  const { forecast: next, app } = mountForecast();
  t.after(() => app.unmount());
  assert.equal(next.acc.value, undefined);
  assert.equal(next.progress.value, 0);
  next.tier.value = 'hyper';
  next.select('H100', next.form.value.months === 36 ? 60 : 36);
  assert.equal(next.tier.value, 'hyper');
  next.select('B300', next.form.value.months);
  assert.equal(next.tier.value, 'gpuaas');
});


test('forecast uses the active display rate and a new quote cannot reuse a previous project IRR', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ isSuccess: true, result: {} })));
  const first = mountForecast();
  const previous = first.forecast.form.value;
  Object.assign(previous, { exampleCost: false, inv: 700000, opex: 80000, target: 15, salvage: 0 });
  first.app.unmount();
  saveContractHandoff({ model: 'B300', years: 3, priceUsd: 4, gpuCount: 8, utilization: 75 });
  const { forecast, app } = mountForecast();
  t.after(() => { setManualFx(null); app.unmount(); });
  assert.equal(forecast.ctx.value.IRR_IN.inv, null);
  assert.equal(forecast.ctx.value.IRR_IN.opex, null);
  assert.equal(forecast.ctx.value.IRR_IN.tgt, null);
  fxState.fx = { status: 'available', rate: { rate: 1300, reference_date: '2026-12-01' } };
  setManualFx(1500);
  assert.equal(forecast.ctx.value.fxRate(), 1500);
  assert.match(forecast.ctx.value.fxNote(), /사용자 입력/);
  setManualFx(null);
  assert.equal(forecast.ctx.value.fxRate(), 1300);
});
