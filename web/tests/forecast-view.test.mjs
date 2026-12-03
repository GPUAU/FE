import assert from 'node:assert/strict';
import test from 'node:test';
import { createRenderer, defineComponent, h, nextTick } from 'vue';
import { useForecast } from '../src/components/forecast/useForecast.js';
import { saveContractHandoff } from '../src/stores/contract-handoff.js';
import { chunkPlan } from '../src/components/forecast/forecast-engine.js';

test('reproduces the Spring batch schedule for every supported path count', () => {
  assert.deepEqual(chunkPlan(5000), [100,400,1000,1500,2000]);
  for(const n of [1000,2000,5000]) {
    const batches=chunkPlan(n);
    assert.equal(batches.reduce((a,b)=>a+b,0),n);
    assert.ok(batches.every(count=>count>=100&&count<=5000));
  }
});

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
  let forecast;
  const renderer=createRenderer({
    createElement:()=>({}),insert(){},remove(){},patchProp(){},parentNode:()=>null,nextSibling:()=>null,
    setText(){},setElementText(){},createText:()=>({}),createComment:()=>({}),
  });
  const app=renderer.createApp(defineComponent({
    setup(){forecast=useForecast();return ()=>h('section');}
  }));
  app.mount({});
  t.after(()=>app.unmount());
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
