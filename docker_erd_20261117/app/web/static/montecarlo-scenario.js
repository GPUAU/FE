/* 장기 계약 제안가 vs 향후 시장 단가 (몬테카를로). 시장 단가 경로는 Spring /api/v1/contract-price-scenarios에서 묶음으로 받아 화면에서 집계한다. */
(() => {
 const $=id=>document.getElementById(id);
 let BASE=5.51,CONTRACT=5.51,M=36,YR=3,GPUS=64,UTIL=0.75,HOURS=730*UTIL*GPUS,USER_PRICE=null; const F60=6.50/7.45;
 const SIZES=[0.35,0.42,0.49],TIMES=[3,6,12];
 // ── 수집 시세 이력: 팀이 수집한 선택 모델 약정가(/api/v1/market/price-histories)를 주 단위 중앙값으로 모아 차트 왼쪽에 그린다 ──
 // 약정 기간이 다른 상품은 비교표와 같은 비율로 계약 기간 기준가로 환산한다(온디맨드는 장기계약가와 섞지 않는다).
 const TO36={12:4.65/5.45,24:4.65/5.05,36:1,48:7.45/7.00,60:7.45/6.50};
 const HIST={pts:[],offers:0,providers:[],status:'idle',term:null,from:null,to:null,teamProviders:[]};
 // 수집 이력은 출발점(GPUaaS 여러 곳 중앙값)과 비교할 수 있도록 사업자가 이 수 이상일 때만 쓴다
const HIST_DAYS=120,HIST_WEEKS=12,HIST_MIN_PROVIDERS=3;
 const weekStart=d=>{const x=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()));x.setUTCDate(x.getUTCDate()-((x.getUTCDay()+6)%7));return x;};
 async function getJson(url){const r=await fetch(url);if(!r.ok)throw Error(String(r.status));const j=await r.json();if(j&&j.isSuccess===false)throw Error(j.message||'fail');return j.result??j;}
 async function loadHistory(){const term=M,mdl=MODEL;if((HIST.status==='loading'&&HIST.model===mdl)||(HIST.status!=='idle'&&HIST.term===term&&HIST.model===mdl))return;HIST.status='loading';HIST.term=term;HIST.model=mdl;
  try{const cat=await getJson('/api/v1/catalog');const model=(cat.models||[]).find(m=>String(m.name).toUpperCase()===MODEL);if(!model)throw Error('no-model');
   const to=new Date(Date.now()+864e5),from=new Date(to-HIST_DAYS*864e5),iso=d=>d.toISOString().slice(0,10)+'T00:00:00Z';
   const series=[];let cursor=null;for(let page=0;page<10;page++){const qs=new URLSearchParams({modelId:model.id,from:iso(from),to:iso(to),limit:'100'});if(cursor)qs.set('cursor',cursor);const res=await getJson('/api/v1/market/price-histories?'+qs);series.push(...(res.series||[]));cursor=res.nextCursor;if(!cursor)break;}
   if(MODEL!==mdl)return;const weeks=new Map(),used=new Set(),provs=new Set();
   for(const sr of series){const c=Number(sr.commitmentMonths);if(!(c>0)||!(c in TO36))continue;const f=TO36[c]*(term===60?F60:1);const byWeek=new Map();
    for(const pt of sr.points||[]){const v=Number(pt.effectiveUsdGpuHour);if(pt.status!=='OK'||!(v>0))continue;const w=weekStart(new Date(pt.collectedAt)).getTime();(byWeek.get(w)||byWeek.set(w,[]).get(w)).push(v*f);}
    for(const [w,vs] of byWeek){(weeks.get(w)||weeks.set(w,[]).get(w)).push(vs.reduce((a,b)=>a+b,0)/vs.length);used.add(sr.offerId);provs.add(sr.providerName);}}
   const pts=[...weeks.entries()].sort((a,b)=>a[0]-b[0]).slice(-HIST_WEEKS).map(([w,vs])=>{const d=new Date(w);return {label:`${d.getUTCFullYear()}.${pad(d.getUTCMonth()+1)}.${pad(d.getUTCDate())}`,v:+q(vs,.5).toFixed(4),n:vs.length};});
   Object.assign(HIST,{pts,offers:used.size,providers:[...provs],teamProviders:[...provs],status:!pts.length?'empty':provs.size<HIST_MIN_PROVIDERS?'thin':'ok',from:iso(from).slice(0,10),to:iso(to).slice(0,10)});
  }catch{if(MODEL!==mdl)return;Object.assign(HIST,{pts:[],offers:0,providers:[],teamProviders:[],status:'error'});}
  if(MODEL!==mdl)return;
  if(HIST.status!=='ok'){HIST.reason=HIST.status;usePublicHistory();}
  if(HIST.term===M&&document.getElementById('mfsMain')){draw();if(SIM)update();histNote();}}
 // ── 수익성(IRR): 원가·IRR 화면과 같은 연 단위 현금흐름(0년차 −투자금, 매년 매출−운영비, 마지막 해 +잔존가치) ──
 const IRR_IN={inv:null,opex:null,salv:0,tgt:null};
 // 예시값: 원가·제안가 시뮬레이션 기본 가정(lease-cost-model.mjs BASE, 현대차증권 28쪽 재계산)을 GPU 1장당으로 환산해 수량만큼 곱한다
 const LEASE={gpuCount:500,gpuKw:2,gpuPrice:38000,contractKw:1000,fx:1450,rent:350000,tariff:183,pue:1.3,powerLoad:100,ops:1800000000,residual:0};
 const EX_PER_GPU={inv:LEASE.gpuPrice,opex:(LEASE.contractKw*LEASE.rent*12+LEASE.gpuCount*LEASE.gpuKw*LEASE.pue*LEASE.powerLoad/100*8760*LEASE.tariff+LEASE.ops*LEASE.contractKw/1000)/LEASE.gpuCount/LEASE.fx};
 const EX_TGT=0.12;let IRR_EX=true;
 function irrExample(){IRR_IN.inv=Math.round(EX_PER_GPU.inv*GPUS);IRR_IN.opex=Math.round(EX_PER_GPU.opex*GPUS);IRR_IN.salv=LEASE.residual;IRR_IN.tgt=EX_TGT;}
 irrExample();
 const irrOn=()=>IRR_IN.inv!=null&&IRR_IN.opex!=null&&IRR_IN.tgt!=null;
 function irrOf(flows){if(window.GpuV02?.irr){const r=GpuV02.irr(flows);return r&&Number.isFinite(r.value)?r.value:null;}
  const f=x=>flows.reduce((a,cf,i)=>a+cf/Math.pow(1+x,i),0);let lo=-0.999,hi=1;for(let i=0;i<60&&f(lo)*f(hi)>0;i++)hi=hi*2+1;if(!(f(lo)*f(hi)<=0))return null;for(let i=0;i<200;i++){const m=(lo+hi)/2;if(f(lo)*f(m)>0)lo=m;else hi=m;}return (lo+hi)/2;}
 function irrFixed(){const hY=8760*UTIL*GPUS,flows=[-IRR_IN.inv];for(let y=1;y<=YR;y++)flows.push(CONTRACT*hY-IRR_IN.opex+(y===YR?IRR_IN.salv:0));return irrOf(flows);}
 // 목표 IRR을 맞추는 최저 판매가: 백엔드 IrrCashFlow.minimumPrice와 같은 식
 function irrMinPrice(){const r=IRR_IN.tgt,n=YR,hY=8760*UTIL*GPUS;let g=1,w=1;for(let y=1;y<n;y++){g*=1+r;w+=g;}g*=1+r;return Math.max(0,IRR_IN.inv*g+IRR_IN.opex*w-IRR_IN.salv)/(hY*w);}
 function irrMarket(){if(!irrOn()||!ACC.paths.length)return null;const k=730*UTIL*GPUS,vals=ACC.paths.map(p=>{const flows=[-IRR_IN.inv];for(let y=1;y<=YR;y++){let rev=0;for(let m=12*(y-1)+1;m<=12*y;m++)rev+=p[m]*k;flows.push(rev-IRR_IN.opex+(y===YR?IRR_IN.salv:0));}const v=irrOf(flows);return v==null?-1:v;});
  return {p10:q(vals,.1),p50:q(vals,.5),p90:q(vals,.9),hit:vals.filter(v=>v>=IRR_IN.tgt).length/vals.length};}
 const pctIrr=v=>v==null?'산출 불가':v<=-0.999?'−100% 이하':`${v<0?'−':''}${Math.abs(v*100).toFixed(1)}%`;
 function renderIrr(){const box=$('mfsIrr');if(!box)return;if(!irrOn()){box.dataset.k='off';box.innerHTML=`<div class="mfs-irr-off"><div><b>수익성(IRR) 검토</b><span>원가를 입력하면 이 제안가로 묶었을 때와 시장가로 팔았을 때의 IRR을 비교합니다.</span></div><button type="button" id="mfsIrrOpen">원가 입력</button></div>`;$('mfsIrrOpen').onclick=()=>{const d=$('mfsIrrBox');d.open=true;d.scrollIntoView({behavior:'smooth',block:'center'});$('mfsInv').focus();};return;}
  const fx=irrFixed(),mp=irrMinPrice(),mk=SIM&&SIM.n>=N||SIM&&!running?irrMarket():null,ok=fx!=null&&fx>=IRR_IN.tgt;box.dataset.k=ok?'ok':'warn';
  box.innerHTML=`<div class="mfs-irr-head"><b>수익성(IRR) · ${YR}년</b><span>목표 IRR ${pctIrr(IRR_IN.tgt)} · 투자금 ${mil(IRR_IN.inv)} · 연 운영비 ${mil(IRR_IN.opex)}${IRR_IN.salv?` · 잔존가치 ${mil(IRR_IN.salv)}`:''}</span></div>
   <div class="mfs-irr-grid">
    <div class="${ok?'is-ok':'is-warn'}"><span>제안가로 고정 계약 시 IRR</span><strong>${pctIrr(fx)}</strong><em>${fx==null?'현금흐름으로 IRR을 정할 수 없습니다':ok?'목표 IRR 달성 · 시세가 바뀌어도 고정':'목표 IRR 미달'}</em></div>
    <div><span>시장가로 판매 시 IRR <small>시나리오 중앙값</small></span><strong>${mk?pctIrr(mk.p50):'—'}</strong><em>${mk?`하위 10% ${pctIrr(mk.p10)} ~ 상위 10% ${pctIrr(mk.p90)} · 목표 달성 시나리오 ${pct(mk.hit)}`:'시뮬레이션 실행 후 표시됩니다'}</em></div>
    <div><span>목표 IRR을 맞추는 최저 제안가</span><strong>${money(mp)}</strong><em>${CONTRACT>=mp?`현재 제안가보다 ${money(CONTRACT-mp)} 낮아 가격 여유가 있습니다`:`현재 제안가보다 ${money(mp-CONTRACT)} 높아 제안가 상향이 필요합니다`}</em></div>
   </div>`;}
 function readIrr(){const raw=id=>($(id)?.value||'').trim(),num=id=>raw(id)===''?null:Number(raw(id));const inv=num('mfsInv'),opex=num('mfsOpex'),salv=num('mfsSalv'),tgt=num('mfsTgt');
  if(inv==null&&opex==null&&tgt==null){IRR_IN.inv=IRR_IN.opex=IRR_IN.tgt=null;IRR_IN.salv=salv>0?salv:0;return null;}
  if(inv==null||opex==null||tgt==null){IRR_IN.inv=IRR_IN.opex=IRR_IN.tgt=null;return 'IRR을 계산하려면 초기 투자금·연간 운영비·목표 IRR을 모두 입력하세요.';}
  if(!(inv>0)||!(opex>=0)||!(salv==null||salv>=0)||!(tgt>-100&&tgt<1000)){IRR_IN.inv=IRR_IN.opex=IRR_IN.tgt=null;return 'IRR 입력값 범위를 확인하세요 (투자금 > 0, 운영비·잔존가치 ≥ 0, 목표 IRR > −100%).';}
  Object.assign(IRR_IN,{inv,opex,salv:salv||0,tgt:tgt/100});return null;}
 // ── 반대 상황 점검: (1) 판정이 뒤집히는 인하 없음 비중, (2) 안 떨어지고 오른 채 유지되는 경우의 기회손실 ──
 let RISE_G=null;const riseG=()=>RISE_G??UP_TRI[2];  // 기본값 = 시뮬레이션의 최대 선상승 폭
 function flipPoint(){if(!SIM||!ACC.paths.length)return null;const C=CONTRACT;let nd=0,ndLow=0,d=0,dLow=0;ACC.paths.forEach((pr,i)=>{let a=0;for(let m=1;m<=M;m++)a+=pr[m];a/=M;const low=a<C;if(ACC.times[i]>M){nd++;if(low)ndLow++;}else{d++;if(low)dLow++;}});
  if(!nd||!d)return null;const a=dLow/d,b=ndLow/nd,at=x=>x<=b?null:(a-x)/(a-b);  // pos(p)=(1−p)·a+p·b
  return {a,b,flip:a<0.5?0:b>=0.5?null:at(0.5),strong:a<0.75?0:b>=0.75?null:at(0.75)};}
 // 3개월에 걸쳐 오른 뒤(백엔드 선상승과 같은 방식) 계약 끝까지 그 수준을 유지
 const risePath=()=>[...Array(M+1).keys()].map(m=>+(BASE*(1+riseG()*Math.min(m,3)/3)).toFixed(4));
 function riseStats(){const pth=risePath();let g=0;for(let m=1;m<=M;m++)g+=(CONTRACT-pth[m])*HOURS;let mk=null;if(irrOn()){const k=730*UTIL*GPUS,fl=[-IRR_IN.inv];for(let y=1;y<=YR;y++){let rev=0;for(let m=12*(y-1)+1;m<=12*y;m++)rev+=pth[m]*k;fl.push(rev-IRR_IN.opex+(y===YR?IRR_IN.salv:0));}mk=irrOf(fl);}
  const cross=pth.findIndex((v,m)=>m>0&&v>CONTRACT);return {end:pth[M],gain:g,cross:cross>0?cross:null,irrMarket:mk,irrFixed:irrOn()?irrFixed():null};}
 const pp=v=>`${Math.round(v*100)}%`;
 // 판정이 뒤집히는 조건: 민감도 표와 같은 계단식 계산(월별 변동·선상승 제외)으로 경계 시점·폭을 구한다
 function flipCond(){const iv=Number($('mfsPrice')?.value),B=BASE,C=iv>0?iv:CONTRACT,s=SIZE_TRI[1],T=TIME_TRI[1],r=1-C/B;
  const tail='이때의 차이는 두 판매 방식의 매출 차이이며, 계약의 흑자·적자는 원가를 반영해 별도로 판단합니다.';
  const gap=Math.abs(r)*100,lead=gap<1?`제안가(${money(C)})는 현재 시세와 거의 같습니다(차이 1% 미만).`:`제안가(${money(C)})는 현재 시세(${money(B)})보다 약 ${Math.round(gap)}% ${r<0?'높습니다':'낮습니다'}.`;
  if(r<=0)return {k:'safe',t:'시세만 안 오르면 유리',d:`${lead} 시장가격이 오르지만 않으면 언제·얼마나 하락하든, 계약 기간 전체로 볼 때 <b>고정가 계약의 매출이 시장가로 판매했을 때보다 높습니다</b>. 시장가격이 오르면 시장가로 판매했을 때 더 높은 매출을 올릴 수 있습니다. ${tail}`};
  const tS=M*(1-r/s);
  if(tS<=0)return {k:'warn',t:'지금 바로 하락해도 불리',d:`${lead} 시장가격이 지금 바로 ${pct(s)} 하락해도, 계약 기간 전체로 볼 때 <b>시장가로 판매했을 때의 매출이 더 높습니다</b>. 제안가가 예상 하락 폭보다 많이 낮다는 뜻입니다. ${tail}`};
  const tm=Math.floor(tS);
  return {k:tm<T?'warn':'ok',t:`${tm}개월 안에 하락해야 유리`,tm,d:`${lead} 시장가격이 <b>${tm}개월(${ym(tm)}) 안에 ${pct(s)} 하락하면</b>, 계약 기간 전체로 볼 때 고정가 계약의 매출이 시장가로 판매했을 때보다 높습니다. <b>하락 시점이 ${tm}개월보다 늦으면</b> 시장가로 판매했을 때 더 높은 매출을 올릴 수 있습니다. ${tail}`};}
 function flipLine(){const f=flipCond();return `${f.t.replace(/<[^>]+>/g,'')} — ${f.d.replace(/<[^>]+>/g,'')}`;}
 function renderFlip(){const el=$('mfsFlip');if(!el)return;const f=flipCond();el.dataset.k=f.k;el.innerHTML=`<b>고정가 계약이 불리해지는 조건</b><span>${f.d}</span><small>기준: 하락 폭 ${pct(SIZE_TRI[1])}(신모델 대비 성능당 가격 차이), 가장 유력한 하락 시점 ${TIME_TRI[1]}개월('가격 인하 예상 시점'에서 선택) · 매달 등락과 하락 전 상승은 빼고 계산</small>`;}
 function renderStress(){if(!$('reviewFixed'))return;renderFlip();{const iv=Number($('mfsPrice')?.value);$('reviewFlipTitle').textContent=`${M}개월 평균 시세가 우리 제안가 ${money(iv>0?iv:CONTRACT)}/GPU·시간보다 높으면, 고정가로 계약하는 것보다 매달 시세대로 받는 편이 매출이 큽니다.`;}$('reviewFixed').textContent=irrOn()?pctIrr(irrFixed()):'—';$('reviewTarget').textContent=irrOn()?'목표 '+pctIrr(IRR_IN.tgt)+(IRR_EX?' · 예시 원가 기준':' · 입력 원가 기준'):'원가 가정 입력 필요';const box=$('mfsStress');if(!box)return;const f=flipPoint(),rs=riseStats();
  const flipTxt=!SIM?'<strong>—</strong><em>시뮬레이션 실행 후 표시됩니다</em>':f==null?'<strong>—</strong><em>이 조건에서는 계산할 수 없습니다</em>':f.flip===0?`<strong>이미 불리</strong><em>가격이 내려가는 시나리오에서도 제안가가 시장 중앙값보다 낮습니다</em>`:f.flip==null?`<strong>불리해지지 않음</strong><em>가격이 계약 내내 안 내려가도 제안가가 시장 중앙값 이상입니다</em>`:`<strong>${pp(f.flip)} 초과 시 불리</strong><em>계약 기간 안에 인하가 없는 경우가 ${pp(f.flip)}보다 많다고 보면 고정가 불리로 바뀝니다 · 지금 모델은 ${pp(P_NONE)}로 섞었습니다${f.strong!=null&&f.strong>0?` (${pp(f.strong)}까지는 매우 유리)`:''}</em>`;
  box.innerHTML=`<div class="mfs-irr-head"><b>반대 상황 점검</b><span>가격이 안 떨어지거나 오히려 오르면 어떻게 되는지</span></div>
   <div class="mfs-irr-grid mfs-stress-grid">
    ${(()=>{const c=flipCond();return `<div class="${c.k==='warn'?'is-warn':''}"><span>고정가 계약이 불리해지는 조건</span><strong>${c.t}</strong><em>${SIM&&f&&f.flip!=null&&f.flip>0?`시나리오 ${SIM.n.toLocaleString()}개 기준으로는 계약 기간 안에 인하가 없는 경우가 ${pp(f.flip)}를 넘으면 불리 · `:''}자세한 조건은 위 판정 카드에 있습니다</em></div>`;})()}
    <div class="is-rise"><span>시장가 상승 시 누적 매출 차이</span><strong>고정가 계약 매출이 ${usdW(rs.gain)} ${rs.gain<0?'적습니다':'많습니다'}</strong><em>시장가가 ${pp(riseG())} 오른 뒤 계약 종료까지 유지되면, ${YR}년 동안 시장가로 판매했을 때보다 그만큼 ${rs.gain<0?'적게':'더'} 받습니다.<br><small>${pp(riseG())}는 확률이 아니라 오른 폭입니다 · '가격 변동 가정'의 최대 상승 폭에서 바꿀 수 있습니다</small></em></div>
    <div><span>시장가 상승 시 IRR 비교</span>${rs.irrFixed==null?'<strong>—</strong><em>수익성(IRR) 가정을 넣으면 고정가 IRR이 목표를 지키는지 보여줍니다</em>':`<strong>${pctIrr(rs.irrFixed)}</strong><em>고정가 IRR은 시세와 무관하게 유지 (목표 ${pctIrr(IRR_IN.tgt)} ${rs.irrFixed>=IRR_IN.tgt?'달성':'미달'}) · 시장가로 팔았다면 ${pctIrr(rs.irrMarket)}</em>`}</div>
   </div>`;
  }
 // 최악의 경우 선(차트)을 지금 상승 폭으로 다시 그린다
 function refreshRise(){renderStress();const ch=charts[0];if(ch){const H0=HIST.pts.length;ch.data.datasets[4].data=[...Array(H0).fill(null),...risePath()];ch.data.datasets[4].label=`상승 후 유지 (+${Math.round(riseG()*100)}%)`;Object.assign(ch.options.scales.y,yRange());ch.update('none');}}
 // 세로축: 그려지는 값에 맞춰 위아래 여유만 두고 좁힌다
 function yRange(){const vs=[CONTRACT,...risePath(),...HIST.pts.map(p=>p.v)];if(SIM){vs.push(...SIM.p10.slice(1),...SIM.p90.slice(1));}else vs.push(BASE*(1-SIZE_TRI[2]));
  return {min:Math.max(0,Math.floor(Math.min(...vs)-0.2)),max:Math.ceil(Math.max(...vs)+0.2)};}
 // 오른쪽 끝에 선 이름과 마지막 값을 바로 붙여 범례를 오가지 않게 한다
 const endLabels={id:'endLabels',afterDatasetsDraw(ch){const {ctx,chartArea:a,scales}=ch,ds=ch.data.datasets,L=[];
  const add=(i,t,c,dash)=>{const d=ds[i]?.data;if(!d)return;const v=d[d.length-1];if(v==null)return;L.push({y0:scales.y.getPixelForValue(v),y:scales.y.getPixelForValue(v),t,v,c,dash});};
  add(4,'최악의 경우','#c98a2e',[1,3]);add(3,'제안가','#262d38',[4,3]);add(2,'시장가 중앙값','#e0153a',null);
  L.sort((p,q)=>p.y-q.y);for(let k=1;k<L.length;k++)if(L[k].y-L[k-1].y<30)L[k].y=L[k-1].y+30;
  ctx.save();ctx.textBaseline='middle';L.forEach(l=>{const x=a.right+10;ctx.strokeStyle=l.c;ctx.lineWidth=2;ctx.setLineDash(l.dash||[]);ctx.beginPath();ctx.moveTo(x,l.y-7);ctx.lineTo(x+10,l.y-7);ctx.stroke();ctx.setLineDash([]);
   ctx.fillStyle='#8a94a3';ctx.font='11px '+FONT;ctx.fillText(l.t,x+15,l.y-7);ctx.fillStyle='#3c4655';ctx.font='600 13px '+FONT;ctx.fillText(money(l.v),x+15,l.y+8);});ctx.restore();}};
 // 팀 수집 이력이 아직 없을 때 쓰는 공개 이력: GetDeploying GPU rental price history(CC BY 4.0), nvidia-<모델>.csv,
 // RESERVATION 36개월 행의 provider_median_price(사업자마다 한 표씩 센 주간 중앙값). 팀 수집 이력이 쌓이면 그쪽을 우선한다. 값은 아래 MODELS에 모델별로 둔다.
 let PUBLIC_HIST=[],PUBLIC_N={};
 function usePublicHistory(){const f=M===60?F60:1;HIST.pts=PUBLIC_HIST.map(([d,v])=>({label:d.replaceAll('-','.'),v:+(v*f).toFixed(4),n:PUBLIC_N[d]}));Object.assign(HIST,{offers:PUBLIC_HIST.length?PUBLIC_N[PUBLIC_HIST.at(-1)[0]]:0,providers:[],status:'public'});}
 function histNote(){const el=$('mfsHistNote'),lg=$('mfsHistLegend');if(lg){lg.hidden=!HIST.pts.length;lg.textContent=HIST.status==='public'?`공개 시세 이력 (GetDeploying · 3년 약정${M===60?' → 5년 환산':''})`:`수집 시세 중앙값 (약정가 · ${YR}년 환산)`;}if(!el)return;
  el.innerHTML=HIST.status==='ok'?`수집 이력 <b>${HIST.pts.length}주</b> · 약정 상품 ${HIST.offers}개 (${HIST.providers.map(esc2).join(', ')})`:HIST.status==='public'?`<span class="mfs-demo-tag">공개 이력</span> GetDeploying ${MODEL} 3년 약정 주간 중앙값${M===60?' (5년 환산)':''} · CC BY 4.0 · ${HIST.reason==='thin'?`팀 수집 이력은 ${HIST.teamProviders.map(esc2).join(', ')} ${HIST.teamProviders.length}곳뿐이라 네오클라우드 ${TIERS[0].pts.length}곳 기준 출발점과 비교할 수 없어 공개 이력으로 표시 · 수집 사업자가 ${HIST_MIN_PROVIDERS}곳 이상이 되면 수집 시세로 자동 전환`:'팀 수집 이력이 쌓이면 수집 시세로 자동 전환'}`:'';}
 let T=6,S=0.42;
  const esc2=v=>String(v).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
 const pad=n=>String(n).padStart(2,'0');
 const FONT=(getComputedStyle(document.body).fontFamily||'sans-serif');
 const now=new Date(new Date().toLocaleString('en-US',{timeZone:'Asia/Seoul'}));
 const ym=o=>{const n=now.getFullYear()*12+now.getMonth()+o;return `${Math.floor(n/12)}.${pad(n%12+1)}`;};
 const today=`${now.getFullYear()}.${pad(now.getMonth()+1)}.${pad(now.getDate())}`;
 const money=v=>`$${v.toFixed(2)}`, smil=v=>`${v>0?'+':''}${mil(v)}`, mil=v=>`${v<0?'−':''}$${(Math.abs(v)/1e6).toFixed(2)}M`, pct=v=>`${Math.round(v*100)}%`;
 const kept=(t,s)=>{let g=0;for(let m=1;m<=M;m++)g+=(CONTRACT-(m<=t?BASE:BASE*(1-s)))*HOURS;return g;};
 // 약정 기간 환산 계수(→36개월): 같은 사업자가 기간별로 공개한 가격 비율. 60·48개월은 STN(베라루빈 36/48/60), 24·12개월은 Avian(B300 12/24/36). H100·B200에도 같은 비율을 쓴다
 const TERM={12:4.65/5.45,24:4.65/5.05,36:1,48:7.45/7.00,60:7.45/6.50};
 const P=(name,price,term,note)=>[name,+(price*TERM[term]).toFixed(2),`${term===36?'36개월':`${term}개월 $${price.toFixed(2)} → 36개월 환산`}${note?' · '+note:''}`,price,term,note];
 const H=rows=>rows.map(([d,v,n])=>[d,v,n]);
 // 모델별 비교 사업자 장기 예약가(12개월 이상 약정만)와 공개 이력. 출처: GetDeploying 모델 페이지·가격 이력 데이터셋(CC BY 4.0)
 const MODELS={
  B300:{asOf:'2026-11-28',
   tiers:[
    {id:'gpuaas',name:'네오클라우드',desc:'GPU 전문 클라우드 (기본 비교군)',pts:[P('Latitude.sh',5.60,12,'베어메탈'),P('TheAI',5.35,36,'베어메탈 8장 노드'),P('STN',4.95,60,'전용 프라이빗 클라우드'),P('Verda',9.39,24,'GPU 클라우드')]},
    {id:'hyper',name:'하이퍼스케일러',desc:'종합 클라우드',pts:[P('AWS',7.69,36,'p6-b300')]},
    {id:'general',name:'범용 클라우드',desc:'일반 클라우드 GPU',pts:[P('Civo',5.49,36),P('UpCloud',5.83,36,'전용 클러스터')]},
    {id:'infer',name:'추론 API 업체',desc:'모델 API + GPU 임대',pts:[P('Runware',3.66,48),P('Avian',4.65,36)]}],
   form:{'Latitude.sh':'베어메탈','TheAI':'베어메탈 (8장 단위 판매)','STN':'전용 프라이빗 클라우드','AWS':'p6-b300 인스턴스','UpCloud':'전용 클러스터'},
   hist:H([['2026-09-07',5.11,1],['2026-09-14',5.30,2],['2026-09-21',5.56,2],['2026-09-28',5.69,2],['2026-10-05',5.35,2],['2026-10-12',5.00,3],['2026-10-19',5.00,3],['2026-10-26',5.00,3],['2026-11-02',5.49,3],['2026-11-09',5.49,3],['2026-11-16',5.7731,8],['2026-11-23',5.76,8],['2026-11-30',5.70,9]]),
   lead:'베라루빈을 바로 살 수 있게 되면 B300 가격이 내려갑니다.',
   market:'B300 3년 예약가 <b>$4.65~7.69</b> · 베라루빈 바로 대여 <b>0개</b>(선주문·대기) · B300 온디맨드 90일 <b>+20%</b>',
   when:'베라루빈을 바로 빌릴 수 있게(온디맨드) 되는 시점입니다.',whenCol:'베라루빈 온디맨드 시점',
   size:'같은 성능 기준으로 베라루빈이 B300보다 35~49% 싸서 이 범위를 씁니다.',
   rise:'베라루빈을 못 구한 수요가 B300에 몰리면 인하 전까지 가격이 먼저 오릅니다.',
   noneHelp:'베라루빈 공급이 밀려 인하가 계약 이후로 넘어가는 경우를'},
  B200:{asOf:'2026-12-03',
   tiers:[
    {id:'gpuaas',name:'네오클라우드',desc:'GPU 전문 클라우드 (기본 비교군)',pts:[P('Yotta Shakti Cloud',3.00,60,'8장 노드'),P('Impossible Cloud',4.21,12,'8장 노드'),P('STN',4.55,60,'8장 노드'),P('Verda',7.64,24,'1장'),P('Orion AI Factory',7.73,36)]},
    {id:'hyper',name:'하이퍼스케일러',desc:'종합 클라우드',pts:[P('AWS',6.15,36,'p6-b200.48xlarge'),P('Google Cloud',7.16,36,'a4-highgpu-8g')]},
    {id:'general',name:'범용 클라우드',desc:'일반 클라우드 GPU',pts:[P('Civo',3.79,36,'8장 노드'),P('UpCloud',4.33,36,'전용 클러스터 · 선주문')]},
    {id:'infer',name:'추론 API 업체',desc:'모델 API + GPU 임대',pts:[P('Avian',3.42,36,'8장 노드')]}],
   form:{'AWS':'p6-b200.48xlarge 인스턴스','Google Cloud':'a4-highgpu-8g 인스턴스','UpCloud':'전용 클러스터'},
   hist:H([['2026-09-07',5.4762,2],['2026-09-14',5.4762,2],['2026-09-21',5.4762,2],['2026-09-28',5.4762,2],['2026-10-05',5.4762,2],['2026-10-12',5.4762,2],['2026-10-19',7.0938,3],['2026-10-26',7.0981,4],['2026-11-02',7.1624,3],['2026-11-09',7.1624,3],['2026-11-16',4.6675,8],['2026-11-23',4.6606,8],['2026-11-30',4.6513,8]]),
   lead:'B300·베라루빈 공급이 늘면 B200 가격이 내려갈 수 있습니다.',
   market:'B200 장기 예약가(12개월 이상) <b>$3.00~7.73</b> · 온디맨드 중앙값 <b>$8.33</b> · 사업자 <b>56곳</b>',
   when:'B300·베라루빈 공급이 늘어 B200 가격이 내려가는 시점입니다.',whenCol:'인하 시점',
   rise:'인하 전까지 가격이 먼저 오르는 경우를 섞습니다.',
   noneHelp:'인하가 계약 이후로 넘어가는 경우를'},
  H100:{asOf:'2026-12-03',
   tiers:[
    {id:'gpuaas',name:'네오클라우드',desc:'GPU 전문 클라우드 (기본 비교군)',pts:[P('Latitude.sh',1.18,12),P('Seeweb',1.75,12,'SXM'),P('Oblivus',2.56,36,'PCIe'),P('Jarvislabs',3.21,12,'SXM'),P('Yotta Shakti Cloud',3.38,24,'SXM'),P('Verda',4.13,24,'SXM')]},
    {id:'hyper',name:'하이퍼스케일러',desc:'종합 클라우드',pts:[P('AWS',2.97,36,'p5.48xlarge'),P('Azure',3.84,36,'NVL'),P('Google Cloud',4.86,36,'a3-highgpu-8g')]},
    {id:'general',name:'범용 클라우드',desc:'일반 클라우드 GPU',pts:[P('Civo',2.49,36,'SXM'),P('DigitalOcean',3.26,12,'SXM')]},
    {id:'infer',name:'추론 API 업체',desc:'모델 API + GPU 임대',pts:[P('Novita',2.79,12,'SXM')]}],
   form:{'AWS':'p5.48xlarge 인스턴스','Google Cloud':'a3-highgpu-8g 인스턴스','Azure':'NVL'},
   hist:H([['2026-09-07',2.9722,5],['2026-09-14',2.9722,5],['2026-09-21',2.9722,5],['2026-09-28',2.9722,5],['2026-10-05',2.9722,5],['2026-10-12',2.8011,6],['2026-10-19',2.8011,6],['2026-10-26',2.8011,6],['2026-11-02',2.9722,5],['2026-11-09',2.9722,5],['2026-11-16',4.0124,5],['2026-11-23',4.0124,5],['2026-11-30',4.0124,5]]),
   lead:'B200·B300 공급이 늘면서 H100 가격이 더 내려갈 수 있습니다.',
   market:'H100 장기 예약가(12개월 이상) <b>$1.18~4.86</b> · 온디맨드 중앙값 <b>$3.57</b> · 온디맨드 90일 <b>+19%</b>',
   when:'B200·B300 공급이 늘어 H100 가격이 내려가는 시점입니다.',whenCol:'인하 시점',
   rise:'인하 전까지 가격이 먼저 오르는 경우를 섞습니다.',
   noneHelp:'인하가 계약 이후로 넘어가는 경우를'}};
 const MODEL_IDS=['H100','B200','B300'];
 // 가격 인하 상황: 시점·인하 없음 비중만 바꾼다(폭은 성능당 가격 근거 유지). 모두 판단값
 // 버튼 이름은 '빨리/늦게' 같은 주관적 표현 대신 가장 유력한 인하 시점(개월)으로 쓴다
 const PRESETS={fast:{label:'3개월 뒤',t:[1,3,9],none:0.05},base:{label:'6개월 뒤',t:[2,6,18],none:0.15},slow:{label:'12개월 뒤',t:[6,12,30],none:0.30}};
 let PRESET='base';
 // 가격 인하 상황이 무엇을 뜻하는지: 신모델이 나오면서 지금 고른(구) 모델 가격이 내려가는 상황
 const SUCCESSOR={H100:'B200·B300',B200:'B300·베라루빈',B300:'베라루빈'};
 function presetNote(){const p=PRESETS[PRESET],head=`신모델(${SUCCESSOR[MODEL]||'후속 모델'})이 출시·공급되면서 ${MODEL} 가격이 내려가는 시점입니다.`;
  return p?`${head} ${p.t[1]}개월 뒤를 고르면 인하가 딱 ${p.t[1]}개월 뒤에만 온다고 보지 않고, 빠르면 ${p.t[0]}개월·늦으면 ${p.t[2]}개월 뒤에 오는 경우까지 골고루 따져 봅니다(${p.t[1]}개월 무렵이 가장 많음). 계약 기간 내내 인하가 없는 경우도 100번 중 ${Math.round(p.none*100)}번꼴로 넣어 봅니다.`:`${head} 지금은 '가격 변동 가정'에서 직접 넣은 값으로 계산합니다.`;}
 function presetHelp(){const p=PRESETS[PRESET];if(!p)return '고급 설정에서 직접 넣은 값으로 계산합니다.';const succ=MODEL==='B300'?'베라루빈':'후속 모델';
  const why={fast:`${succ} 선주문 물량이 예정대로 풀리는 경우`,base:MODEL==='B300'?'베라루빈 온디맨드 0개·선주문 10개인 지금 판매 단계 기준':'B300·베라루빈 근거로 잡은 기본값',slow:`${succ} 공급이 밀리는 경우`}[PRESET];
  return `${why} · 인하 시점 ${p.t[0]}~${p.t[2]}개월(유력 ${p.t[1]}개월) · 계약 기간 안에 인하 없음 ${pct(p.none)}`;}
 function setPreset(k){const p=PRESETS[k];if(!p||running)return;PRESET=k;TIME_TRI=[...p.t];P_NONE=p.none;
  [['mfsT0',p.t[0]],['mfsT1',p.t[1]],['mfsT2',p.t[2]],['mfsNone',Math.round(p.none*100)]].forEach(([id,v])=>{const el=$(id);if(el)el.value=v;});
  document.querySelectorAll('#v-forecast [data-preset]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.preset===k));const h=$('mfsPresetHelp');if(h)h.textContent=presetHelp();{const nt=$('mfsPresetNote');if(nt)nt.textContent=presetNote();}renderStress();}
 let MODEL='B300',MD=MODELS.B300,TIERS=MD.tiers,PEER_FORM=MD.form;
 function useModel(id){MODEL=id;MD=MODELS[id];TIERS=[...MD.tiers,{id:'all',name:'전체 GPUaaS',desc:'4개 유형 합산',pts:MD.tiers.flatMap(t=>t.pts)}];PEER_FORM=MD.form;PUBLIC_HIST=MD.hist.slice(-HIST_WEEKS).map(([d,v])=>[d,v]);PUBLIC_N=Object.fromEntries(MD.hist.map(([d,,n])=>[d,n]));}
 useModel(MODEL);
 const med=a=>{const v=a.map(x=>x[1]).sort((x,y)=>x-y),m=v.length>>1;return v.length%2?v[m]:(v[m-1]+v[m])/2;};
 let TIER='gpuaas',NOW=TIERS[0].pts;const RES={};
 const tierOf=id=>TIERS.find(t=>t.id===id);
 const termPts=pts=>M===60?pts.map(([n,v,d,op,ot,note])=>[n,ot===60?op:+(v*F60).toFixed(2),`${ot===60?'60개월':`${ot}개월 $${op.toFixed(2)} → 60개월 환산`}${note?' · '+note:''}`]):pts;
 function setTier(id){TIER=id;const t=tierOf(id);NOW=termPts(t.pts);BASE=med(NOW);CONTRACT=USER_PRICE??med(termPts(TIERS[0].pts));}
 function setTerm(m){M=m;YR=m/12;HLO=m===60?-4e6:-2e6;HHI=m===60?7e6:4e6;HW=(HHI-HLO)/HB;setTier(TIER);}
 // ── 몬테카를로: 경로마다 인하 시점·폭, 인하 전 상승, 기간 내 인하 없음을 뽑는다(BE). 월별 등락은 과거 변화율(평균 제거)의 블록 재추출 × VOL ──
 let N=5000,SEED=20261129,TIME_TRI=[2,6,18],SIZE_TRI=[0.35,0.42,0.49],P_UP=0.5,UP_TRI=[0.05,0.12,0.25],P_NONE=0.15;
 let MODEL_PARAM=true;
 const volModel=()=>META?.modelCode||(MODEL_PARAM?MODEL:'B300');
 const N_CMP=2000,VOL=0.5,API='/api/v1/contract-price-scenarios';
 const q=(arr,p)=>{const a=[...arr].sort((x,y)=>x-y),i=(a.length-1)*p,lo=Math.floor(i);return a[lo]+(a[Math.min(lo+1,a.length-1)]-a[lo])*(i-lo);};
 const ACC={paths:[],gains:[],times:[]};
 async function fetchChunk(n,seed){
  let response;
  const body={basePrice:+BASE.toFixed(4),termMonths:M,nPaths:n,seed,dropMonthTri:TIME_TRI,dropSizeTri:SIZE_TRI,riseProbability:P_UP,riseSizeTri:UP_TRI,noDropProbability:P_NONE,volatilityScale:VOL};if(MODEL_PARAM)body.model=MODEL;
  try{response=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});}
  catch{throw Error('Spring 서버에 연결하지 못했습니다. 연결을 확인한 뒤 다시 실행하세요.');}
  if(response.status===403||response.status===404)throw Error('현재 Spring 서버에서 시장 단가 시나리오 API를 사용할 수 없습니다.');
  // 모델 선택을 모르는 이전 백엔드는 model 필드를 거절한다 → 한 번만 빼고 다시 보낸다(이때 변동 폭은 B300 이력)
  if(response.status===400&&MODEL_PARAM&&body.model){MODEL_PARAM=false;return fetchChunk(n,seed);}
  if(response.status===429)throw Error('다른 시뮬레이션이 계산 중입니다. 잠시 후 다시 실행하세요.');
  const envelope=await response.json().catch(()=>null);
  if(!response.ok||!envelope?.isSuccess||!envelope.result){const reasons=(envelope?.errors||[]).map(e=>e.reason).filter(Boolean);throw Error(reasons.length?[...new Set(reasons)].join(' · '):(envelope?.message||'계산에 실패했습니다. 입력값을 확인하세요.'));}
  return envelope.result;
 }
 function absorb(paths){for(const p of paths){const pr=p.prices;let g=0;for(let m=1;m<=M;m++)g+=(CONTRACT-pr[m])*HOURS;ACC.paths.push(pr);ACC.gains.push(g);ACC.times.push(p.dropMonth??99);}}
 const resetAcc=()=>{ACC.paths=[];ACC.gains=[];ACC.times=[];};
 // 화면 어디서 계산하든 같은 조건이면 같은 숫자가 나오도록, 모든 계산이 같은 묶음 크기·시드 순서를 쓴다
 // 진행 상황을 보여주려고 나눠 요청한다. 백엔드는 한 번에 100~5,000개만 받으므로 100개 미만 묶음은 다음 묶음에 합친다(5,000개는 기존과 같은 100·400·1,000·1,500·2,000)
 const CHUNK_MIN=100;
 const chunkPlan=n=>{const f=[.02,.08,.2,.3,.4],plan=f.map(x=>Math.round(n*x));plan[plan.length-1]+=n-plan.reduce((a,b)=>a+b,0);
  const out=[];let carry=0;for(const k of plan){const v=k+carry;if(v<CHUNK_MIN){carry=v;continue;}out.push(v);carry=0;}
  if(carry){if(out.length)out[out.length-1]+=carry;else out.push(carry);}return out;};
 function stats(){const n=ACC.gains.length;if(!n)return null;const band=k=>[...Array(M+1).keys()].map(m=>q(ACC.paths.map(p=>p[m]),k));
  const mean=(p,a,b)=>{let x=0;for(let m=a;m<=b;m++)x+=p[m];return x/(b-a+1);};const avg=ACC.paths.map(p=>mean(p,1,M));const pos=avg.filter(v=>v<CONTRACT).length/n;
  const years=[...Array(YR).keys()].map(y=>{const w=ACC.paths.map(p=>mean(p,y*12+1,y*12+12));return {y:y+1,p10:q(w,.1),p50:q(w,.5),p90:q(w,.9),pos:w.filter(v=>v<CONTRACT).length/n};});
  return {n,avg10:q(avg,.1),avg50:q(avg,.5),avg90:q(avg,.9),pos,years,p10:band(.1),p50:band(.5),p90:band(.9),win:ACC.gains.filter(g=>g>0).length/n,g10:q(ACC.gains,.1),g50:q(ACC.gains,.5),g90:q(ACC.gains,.9),t50:(a=>a.length?q(a,.5):M)(ACC.times.filter(x=>x<99))};}
 let SIM=null,running=false,FX=null;
 const rank=p=>`상위 ${Math.min(99,Math.max(1,100-Math.round(p*100)))}%`; // 비싼 순: 상위 50% 이내 = 중앙값 이상
 const fxRate=()=>window.GpuFx?GpuFx.appliedRate(FX,null).rate:null;
 const eok=usd=>{const r=fxRate();if(r==null)return null;const v=usd*r;const sg=v<0?'−':'',a=Math.abs(v);return a>=1e8?`약 ${sg}${(a/1e8).toFixed(1)}억 원`:`약 ${sg}${Math.round(a/1e4).toLocaleString('ko-KR')}만 원`;};
 function fxNote(){if(!FX)return '원화 환산 · 환율 조회 중';if(fxRate()==null)return FX.status==='failed'?'원화 환산 불가 · 환율 조회 실패':'원화 환산 대기 · 저장된 환율이 없습니다';const r=FX.rate;return `원화 환산 ${r.rate.toLocaleString('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2})}원/USD · ${r.source_name||'한국수출입은행'} ${r.reference_date} 고시${FX.stale?' · 최신 환율이 아닐 수 있습니다':''}`;}
 function krwRefresh(){const fxn=()=>{const n=$('mfsFxNote');if(n){n.textContent=fxNote();n.hidden=!(SIM&&fxRate()!=null);}};if(!SIM){fxn();return;}{const el=$('mfsK50'),k=eok(SIM.g50);if(el){el.textContent=k?k:'';el.hidden=!k;}}fxn();}
 let HLO=-2e6,HHI=4e6,HB=30,HW=(HHI-HLO)/HB;
 let charts=[];

 const verdictOf=p=>p>=0.75?{k:'strong',b:'고정가 매우 유리',t:'지금 단가로 묶는 편이 훨씬 유리합니다'}:p>=0.5?{k:'go',b:'고정가 유리',t:'향후 예상 시세보다 높은 단가입니다'}:{k:'nogo',b:'고정가 불리',t:'향후 예상 시세보다 낮아 묶을 실익이 적습니다'};
 // 다음 행동 안내: 판정 + 다른 사업자 견적 대비 위치
 function nextStep(p,price){const g=guard(price);if(p<0.5)return '제안가를 높이거나 계약 기간 조정을 검토하세요.';
  if(g.t==='최고가보다 비쌈')return '다만 다른 사업자 최고가보다 비싸 고객 설득 근거가 필요합니다.';
  if(p>=0.75)return g.t==='최저가보다 저렴'?'다른 사업자 최저가보다도 낮아 제안가를 올릴 여지가 있습니다.':'다른 사업자 견적 범위 안이라 계약 진행을 권장합니다.';
  return '진행 가능하나, 협상 여력이 있으면 소폭 상향을 검토하세요.';}
 // 보조 체크: 우리 체급(GPUaaS) 현재 견적 범위 대비 제안가
 function guard(price){const pts=termPts(TIERS[0].pts).map(([n,v])=>[n,v]).sort((a,b)=>a[1]-b[1]),lo=pts[0],hi=pts[pts.length-1],md=med(termPts(TIERS[0].pts)),d=price/md-1,
  where=`네오클라우드 ${pts.length}곳이 ${money(lo[1])}~${money(hi[1])}에 제공 중`,vsMd=Math.abs(d)<0.005?`제안가가 중앙값 ${money(md)}과 같음`:`제안가가 중앙값 ${money(md)}보다 ${Math.abs(Math.round(d*100))}% ${d>0?'비쌈':'저렴'}`;
  if(price>hi[1])return {k:'warn',t:'최고가보다 비쌈',s:`${where} · 최고가 ${hi[0]} ${money(hi[1])}보다 높아 고객 설득 근거가 필요합니다`};
  if(price<lo[1])return {k:'warn',t:'최저가보다 저렴',s:`${where} · 최저가 ${lo[0]} ${money(lo[1])}보다 낮아 과도한 할인인지 확인하세요`};
  return {k:'ok',t:'견적 범위 안',s:`${where} · ${vsMd}`};}
 // 산출 근거: 약정 기간 환산 비율과 그 근거(사업자 공개가)
 const convF=ot=>M===60?(ot===60?1:TERM[ot]*F60):TERM[ot];
 function convRows(){const r36=[['12개월','12',TERM[12],'Avian B300 36개월 $4.65 ÷ 12개월 $5.45'],['24개월','24',TERM[24],'Avian B300 36개월 $4.65 ÷ 24개월 $5.05'],['48개월','48',TERM[48],'STN 베라루빈 36개월 $7.45 ÷ 48개월 $7.00'],['60개월','60',TERM[60],'STN 베라루빈 36개월 $7.45 ÷ 60개월 $6.50']];
  if(M!==60)return r36.map(([a,,f,why])=>[`${a} → 36개월`,f,why]);
  return [...r36.filter(x=>x[1]!=='60').map(([a,,f,why])=>[`${a} → 60개월`,f*F60,`${why}, 이어서 × ${F60.toFixed(3)}(STN 베라루빈 60개월 $6.50 ÷ 36개월 $7.45)`]),['36개월 → 60개월',F60,'STN 베라루빈 60개월 $6.50 ÷ 36개월 $7.45']];}
 // 환산 타당성 점검(B300): GetDeploying 2026-11-30 RESERVATION 행의 provider_median_price로 구한 시장 전체 기간 비율과 비교
 const MKT_B300={asOf:'2026-11-30',p:{12:[6.875,9],24:[6.9,6],36:[5.7,9],48:[5.36,4],60:[5.31,3]}};
 function convCheck(){if(MODEL!=='B300')return `<li><b>환산 타당성 점검</b> ${MODEL}은 공개 데이터에서 약정 기간마다 가격을 낸 사업자 구성이 달라(예: H100은 12개월 중앙값보다 36개월 중앙값이 오히려 높음) 시장 전체 비율로 점검할 수 없습니다. B300·베라루빈에서 구한 비율은 <b>검증 전 가정</b>이며, 실제 약정 이력이 쌓이면 보정합니다.</li>`;
  const P=MKT_B300.p,mk=t=>P[36][0]/P[t][0];
  const rows=[12,24,48,60].map(t=>{const a=TERM[t],b=mk(t),d=Math.abs(a/b-1);return `<tr><td>${t} → 36개월</td><td>× ${a.toFixed(3)}</td><td>× ${b.toFixed(3)}</td><td>${d<0.02?'거의 같음':d<0.05?'비슷함':a>b?'지금 값이 더 높게 환산':'지금 값이 더 낮게 환산'}</td></tr>`;}).join('');
  const now=termPts(TIERS[0].pts).map(q=>q[1]),alt=TIERS[0].pts.map(([n,v36,,op,ot])=>{const v=ot===36?op:op*mk(ot);return M===60?(ot===60?op:v*F60):v;}),m0=med(now.map(v=>['',v])),m1=med(alt.map(v=>['',v]));
  return `<li><b>환산 타당성 점검</b> 지금 비율을 시장 전체 비율과 비교했습니다. 시장 전체 비율은 GetDeploying B300 약정가의 사업자 중앙값(${MKT_B300.asOf}: 12개월 $${P[12][0]} ${P[12][1]}곳 · 24개월 $${P[24][0]} ${P[24][1]}곳 · 36개월 $${P[36][0]} ${P[36][1]}곳 · 48개월 $${P[48][0]} ${P[48][1]}곳 · 60개월 $${P[60][0]} ${P[60][1]}곳)으로 구했습니다.
   <table class="mfs-conv-tbl"><thead><tr><th>환산</th><th>지금 쓰는 비율</th><th>시장 전체 비율</th><th>판단</th></tr></thead><tbody>${rows}</tbody></table>
   시장 전체 비율로 다시 환산하면 ${TIERS[0].name} 기준가가 <b>${money(m0)} → ${money(m1)}</b>(${Math.abs(m1/m0-1)<0.005?'차이 없음':`약 ${Math.round(Math.abs(m1/m0-1)*100)}% ${m1<m0?'낮음':'높음'}`})이 됩니다. 환산 방식을 바꿔도 기준가가 이 정도만 움직이므로 판정에 주는 영향은 제한적입니다.<br><small>한계: 시장 전체 중앙값도 기간마다 가격을 낸 사업자 구성이 달라 완전한 비교는 아닙니다.</small></li>`;}
 function convExample(){for(const t of TIERS)for(const q of t.pts){const [n,v36,,op,ot]=q,v=M===60?(ot===60?op:+(v36*F60).toFixed(2)):v36;if(ot!==M)return `예: ${n} ${ot}개월 $${op.toFixed(2)} × ${convF(ot).toFixed(3)} ≈ <b>${money(v)}</b> (${YR}년 기준)`;}return '';}
 function marketSection(){const pts=MD.tiers.flatMap(t=>t.pts),vs=pts.map(p=>p[3]),h=MD.hist.at(-1);
  return `<section><h4>지금 시장 상황 <small>GetDeploying 집계 · ${MD.asOf}</small></h4>
     <div class="mfs-signal">
      <div><span>${MODEL} 장기 예약가</span><strong>$${Math.min(...vs).toFixed(2)}~${Math.max(...vs).toFixed(2)}</strong><em>12개월 이상 약정 · 비교 사업자 ${pts.length}곳 원 견적</em></div>
      <div><span>3년 약정 주간 중앙값</span><strong>$${h[1].toFixed(2)}</strong><em>${h[0]} · 사업자 ${h[2]}곳</em></div>
     </div>
     <p>${MD.market.replace(/<\/?b>/g,'')}. ${MD.lead}</p></section>`;}
 function assumeSection(){return `<section><h4>인하 가정 기본값 <small>${MODEL} 전용 근거 없음</small></h4>
     <p>인하 시점(${TIME_TRI[0]}~${TIME_TRI[2]}개월)·폭(${pct(SIZE_TRI[0])}~${pct(SIZE_TRI[2])})·선상승 기본값은 B300→베라루빈 근거(같은 연산량 기준 베라루빈이 35~49% 저렴)로 잡은 값입니다. ${MODEL}의 후속 모델 공급 상황에 맞춰 '세부 시나리오 설정'에서 바꿔 돌려 보세요.${MODEL==='H100'?' 참고로 AWS는 B200 인스턴스 출시(2025.05.15) 17일 뒤 H100(P5) 온디맨드 가격을 최대 44% 내린 적이 있습니다.':''}</p></section>`;}
 function page(){
  const tn=esc2(tierOf(TIER).name);

  return `<div class="mfc mfs contract-review" data-results="${SIM?'ready':'idle'}">
   <section class="review-controls" aria-labelledby="review-conditions">
    <div class="review-controls-head"><h2 id="review-conditions">계약 조건</h2><span>USD / GPU·시간 <button type="button" class="mft-open" id="mfsTour">사용 방법 보기</button></span></div>
    <div class="review-fields">
    <fieldset class="mfc-group"><legend>GPU 모델</legend><div class="mfc-seg mfs-seg3">${MODEL_IDS.map(id=>`<button type="button" data-model="${id}" aria-pressed="${id===MODEL}">${id}</button>`).join('')}</div></fieldset>
    <fieldset class="mfc-group"><legend>계약 기간</legend><div class="mfc-seg">${[36,60].map(m=>`<button type="button" data-term="${m}" aria-pressed="${m===M}">${m/12}년</button>`).join('')}</div></fieldset>
     <label class="review-price">시간당 제안가 ($)<input id="mfsPrice" inputmode="decimal" value="${CONTRACT.toFixed(2)}"></label>
    <fieldset class="mfc-group"><legend>가격 인하 예상 시점</legend><div class="mfc-seg mfs-seg3">${Object.entries(PRESETS).map(([k,v])=>`<button type="button" data-preset="${k}" aria-pressed="${k===PRESET}" title="가장 유력 ${v.t[1]}개월 · 범위 ${v.t[0]}~${v.t[2]}개월 · 계약 기간 안에 인하 없음 ${Math.round(v.none*100)}%">${v.label}</button>`).join('')}</div></fieldset>
    <button type="button" class="mfc-run" id="mfsRun">시뮬레이션 실행 <span aria-hidden="true">→</span></button>
    </div>
    <p class="mfs-preset-note"><b>가격 인하 예상 시점이란?</b> <span id="mfsPresetNote">${presetNote()}</span></p>
    <div class="review-extras">
    <details name="mfs-extra" class="mf-settings"><summary>세부 설정 <span>수량 · 가동률 · 시나리오 수</span></summary><div class="mfc-fields assumption-panel assumption-base">
     <div class="mfc-pair"><label>수량 (장)<input id="mfsGpus" type="number" min="1" step="1" value="${GPUS}"></label><label>가동률 (%)<input id="mfsUtil" type="number" min="1" max="100" step="any" value="${Math.round(UTIL*100)}"></label></div>
     <div class="mf-setting-fields"><label>계산할 시나리오 수<select id="mfsPaths">${[1000,2000,5000].map(n=>`<option value="${n}"${n===N?' selected':''}>${n.toLocaleString()}개</option>`).join('')}</select><small>시나리오가 적으면 빨리 끝나지만 결과가 조금씩 흔들립니다. 보고용 수치는 5,000개 기준으로 쓰세요.</small></label></div>
    </div></details>
    <details name="mfs-extra" class="mf-settings mfs-adv"><summary>가격 변동 가정 <span>인하 시점·폭·없음 · 선상승 직접 입력</span></summary><div class="mfc-fields assumption-panel assumption-market"><p class="mfs-help" id="mfsPresetHelp">${presetHelp()}</p>
     <div class="assumption-group"><h3 class="mfs-lab"><b>언제 내려가나</b> · 지금부터 몇 개월 뒤</h3>
     <small class="mfs-help">${MD.when}</small>
     <div class="mfs-tri3"><label>빠르면<input id="mfsT0" type="number" value="${TIME_TRI[0]}"></label><label>가장 유력<input id="mfsT1" type="number" value="${TIME_TRI[1]}"></label><label>늦으면<input id="mfsT2" type="number" value="${TIME_TRI[2]}"></label></div>
     <label class="mfs-none">계약 기간 안에 인하가 없는 경우 (%)<input id="mfsNone" type="number" min="0" max="100" value="${Math.round(P_NONE*100)}"><small>${MD.noneHelp} 시나리오에 섞는 비율입니다. 미리 맞힐 수 있는 값이 아니므로, 결과의 '고정가 계약이 불리해지는 조건'과 비교해 보세요.</small></label>
     </div>
     <div class="assumption-group"><h3 class="mfs-lab"><b>얼마나 내려가나</b> · 지금 가격 대비 %</h3>
     <small class="mfs-help">${MD.size||`기본값은 B300→베라루빈 성능당 가격 차이(35~49%)에서 잡은 값으로, ${MODEL} 전용 근거가 아닙니다. 팀 판단에 맞게 바꿔서 돌려 보세요.`}</small>
     <div class="mfs-tri3"><label>작으면<input id="mfsS0" type="number" value="${Math.round(SIZE_TRI[0]*100)}"></label><label>가장 유력<input id="mfsS1" type="number" value="${Math.round(SIZE_TRI[1]*100)}"></label><label>크면<input id="mfsS2" type="number" value="${Math.round(SIZE_TRI[2]*100)}"></label></div>
     </div>
     <div class="assumption-group"><h3 class="mfs-lab"><b>그 전에 먼저 오르나</b> · 확률과 상승 폭</h3>
     <small class="mfs-help">${MD.rise}</small>
     <div class="mfs-tri3"><label>오를 확률 %<input id="mfsUpP" type="number" value="${Math.round(P_UP*100)}"></label><label>상승 폭 %<input id="mfsUpM" type="number" value="${Math.round(UP_TRI[1]*100)}"></label><label>최대 상승 %<input id="mfsUpX" type="number" value="${Math.round(UP_TRI[2]*100)}"></label></div>

     </div>
     <small class="mfs-help mfs-help-box">가격 인하 전 상승 확률과 계약 기간 중 가격이 내려가지 않을 확률은 시뮬레이션의 초기 가정입니다. 예상하는 시장 상황에 맞춰 값을 조정하면 고정가 계약의 유불리가 어떻게 달라지는지 확인할 수 있습니다.</small>
    </div></details>
    <details name="mfs-extra" class="mf-settings" id="mfsIrrBox" ><summary>수익성(IRR) 가정 <span>선택 · 원가를 넣으면 IRR 비교</span></summary><div class="mfc-fields assumption-panel assumption-irr">
     <label>초기 투자금 (USD · ${GPUS}장 전체)<input id="mfsInv" type="number" min="0" step="any" value="${IRR_IN.inv??''}"></label>
     <label>연간 현금 운영비 (USD)<input id="mfsOpex" type="number" min="0" step="any" value="${IRR_IN.opex??''}"><small>전력·상면·인건비 등 매년 나가는 현금 비용입니다.</small></label>
     <div class="mfc-pair"><label>말기 잔존가치 (USD)<input id="mfsSalv" type="number" min="0" step="any" value="${IRR_IN.salv||0}"></label><label>목표 IRR (%)<input id="mfsTgt" type="number" step="any" value="${IRR_IN.tgt==null?'':+(IRR_IN.tgt*100).toFixed(4)}"></label></div>
     ${typeof V02!=='undefined'&&V02.irrInput?.initial?'<button type="button" class="mfs-link mfs-irr-load" id="mfsIrrLoad">원가·IRR 화면에서 입력한 값 불러오기</button>':''}
     <small class="mfs-help mfs-help-box" id="mfsIrrEx" ${IRR_EX?'':'hidden'}><b>예시값</b> 원가·제안가 시뮬레이션 기본 가정을 GPU <span id="mfsIrrExN">${GPUS}</span>장으로 환산했습니다. 투자금 = 장비 구매비 ${LEASE.gpuPrice.toLocaleString()}/장 · 운영비 = 상면 이용료·전기료·기타 운영비 GPU 1장당 연 ${Math.round(EX_PER_GPU.opex*LEASE.fx/1e4).toLocaleString()}만 원 ÷ ${LEASE.fx.toLocaleString()}원 = ${Math.round(EX_PER_GPU.opex).toLocaleString()}/장 · 잔존가치 0원(같은 앱 가정). 목표 IRR ${Math.round(EX_TGT*100)}%는 원가 화면에 대응값이 없는 예시라 사내 기준으로 바꾸세요. 가동률은 이 화면 값(${Math.round(UTIL*100)}%)을 씁니다(원가 화면 예시는 80%).</small>
     <small class="mfs-help mfs-help-box">분석 기간은 계약 기간(${YR}년)과 같고, 원가·IRR 화면과 같은 연 단위 현금흐름으로 계산합니다. 비워 두면 IRR은 계산하지 않습니다.</small>
    </div></details>
    </div>
    
    <div class="review-progress" id="mfsProg" role="status"><div class="mfs-bar"><i id="mfsBar"></i></div><span id="mfsProgN"></span><span id="mfsProgMsg"></span></div>
   </section>
   <section class="review-baseline"><h2>실행 전 비교 기준</h2><div class="baseline-grid">
   <div><span>비교 사업자</span><strong>${tn} ${NOW.length}곳</strong><small>공개 견적 기준 · ${MD.asOf}</small></div>
   <div><span>${YR}년 약정 기준 단가</span><strong>${money(BASE)}</strong><small>비교군 중앙값 · USD / GPU·시간</small></div>
   <div><span>계약 만료</span><strong>${ym(M)}</strong><small>${M}개월 고정 계약</small></div>
   </div></section>
   <div class="review-results">
   <section class="mfs-verdict">
    <div class="review-result-head"><h2>판매자 관점의 계약 판단</h2><div class="mfs-v-actions"><button type="button" id="mfsCopy" disabled>요약 복사</button><button type="button" id="mfsEvidence">산출 근거 · 출처</button></div></div>
    <div class="mfs-v-head"><span class="mfs-v-badge" id="mfsBadge" data-k="idle">계산 중</span><div class="mfs-v-titles"><h3 id="mfsPosTitle">제안가를 검토하고 있습니다</h3><p id="mfsWin"></p><p id="mfsNext" hidden></p></div></div>
    <div class="mfs-v-grid">
     <div class="mfs-v-cell"><div class="mfs-v-label">시장가 판매 대비 매출 증감 <span class="mfs-tip" tabindex="0" role="img" aria-label="같은 GPU를 같은 시간만큼 판매한다고 가정해, 고정가 계약 매출에서 매월 시장가로 판매했을 때의 매출을 뺀 값입니다. 원가는 반영하지 않습니다." title="같은 GPU를 같은 시간만큼 판매한다고 가정해, 고정가 계약 매출에서 매월 시장가로 판매했을 때의 매출을 뺀 값입니다. 원가는 반영하지 않습니다.">ⓘ</span><i id="mfsG50Sub">${M}개월 누적 · ${N.toLocaleString()}개 시나리오 중앙값</i></div><strong id="mfsG50">—</strong><div class="mfs-v-sub"><span class="mfs-krw" id="mfsK50" hidden></span><span id="mfsGRange">매달 시장가로 팔 때보다 더 받는 매출</span><span id="mfsGMeta">${M}개월 누적 · 총매출·이익 아님</span><span class="mfs-fx" id="mfsFxNote" hidden></span></div></div>
     <div class="mfs-v-cell"><div class="mfs-v-label">고정계약 IRR</div><strong id="reviewFixed">—</strong><div class="mfs-v-sub" id="reviewTarget"></div></div>
     <div class="mfs-v-cell is-main"><div class="mfs-v-label">향후 ${M}개월 시장 단가 대비<i>판정 기준</i></div><strong id="mfsRank">—</strong><div class="mfs-v-sub" id="mfsRankSub"><span>상위 50% 이내면 고정가 유리</span><span>상위 25% 이내면 매우 유리</span></div></div>
    </div>
    <details class="review-flip"><summary>고정가 계약이 불리해지는 조건 <b id="reviewFlipTitle"></b></summary><div class="mfs-flip" id="mfsFlip"></div></details>
    <details class="review-rank"><summary>시장 단가 분포에서 제안가 위치 보기</summary>
    <div class="mfs-posbar" id="mfsPosBar" hidden><div class="mfs-posbar-track"><span class="mfs-pb-band"></span><span class="mfs-pb-mid"></span><span class="mfs-pb-me"></span></div><div class="mfs-posbar-scale"><span id="mfsPosLo">하위 10% —</span><span id="mfsPosMid">중앙값 —</span><span id="mfsPosHi">상위 10% —</span></div></div></details>
   </section>
   <section class="mf-chart-panel">
    <div class="mf-chart-heading"><div><span class="mf-eyebrow">${MODEL} · ${GPUS}장 · 비교 기준 ${tn} ${NOW.length}곳 · 시나리오 ${N.toLocaleString()}개</span><h3>향후 ${M}개월 ${MODEL} 시장 단가 범위와 제안가</h3></div><span class="mf-unit">USD / GPU·시간</span></div>
    <p class="mfs-market">지금 시장 · ${MD.market} <small>GetDeploying ${MD.asOf}</small></p><p class="mfs-hist-note" id="mfsHistNote"></p>
    <div class="mf-chart-tools"><div class="mf-legend"><span class="actual" id="mfsHistLegend" ${HIST.pts.length?'':'hidden'}>${HIST.status==='public'?'공개 시세 이력 (GetDeploying)':`수집 시세 중앙값 (약정가 · ${YR}년 환산)`}</span><span class="median">시장가 중앙값</span><span class="range">시나리오 중앙 80% 범위</span><span class="contract">제안가</span><span class="rise">최악의 경우 (시장가 +${Math.round(riseG()*100)}% 유지)</span></div></div>
    <div class="mf-canvas-wrap"><canvas id="mfsMain"></canvas><div class="mf-chart-overlay mfs-overlay" id="mfsOverlay"><strong>시뮬레이션을 실행해 보세요</strong><span>시나리오가 쌓이면서 시장 단가 범위가 그려집니다.</span></div></div>
   </section>
   <section class="mfs-detail"><div class="mfs-tabs" role="tablist" aria-label="상세 분석">
   <button type="button" role="tab" data-tab="cmp" aria-selected="true">3년·5년 비교</button><button type="button" role="tab" data-tab="tier" aria-selected="false">사업자 유형별 비교</button><button type="button" role="tab" data-tab="risk" aria-selected="false">리스크·수익성</button></div>
   <div class="mfs-panel" data-panel="cmp">
     <div class="mfc-table-heading"><h3>계약 기간 비교 · 3년 vs 5년</h3><small>네오클라우드 기준 · 계약 기간별 개별 산출</small></div>
     <div class="mf-table-wrap"><table><thead><tr><th>계약 기간</th><th>제안가 (네오클라우드 시세 중앙값)</th><th>시장 단가 대비 (비싼 순)</th><th>매출 증감 중앙값</th><th>연평균</th><th>가장 불리한 10%</th><th>고정가 매출이 더 클 확률</th></tr></thead><tbody id="mfsTermRows">
     ${[36,60].map(m=>{const r=TERMCMP[m];return `<tr data-term="${m}"${m===M?' class="is-selected"':''}><td><b>${m/12}년</b> <small>${m}개월 · ${ym(m)} 만료</small></td><td>${r?money(r.c):'—'}</td><td>${r?rank(r.pos):'—'}</td><td>${r?dw(r.g50):'—'}</td><td>${r?dw(r.g50/(m/12)):'—'}</td><td>${r?dw(r.g10):'—'}</td><td>${r?pct(r.win):'—'}</td></tr>`;}).join('')}
     </tbody></table></div>
     <p class="mfc-table-foot">5년 제안가는 36개월 네오클라우드 시세 중앙값에 60개월 할인율(STN 기준, −13%)을 반영한 환산값입니다.${MODEL==='B300'?' 2027년 AI 팩토리 가동 후 베라루빈 전환이 가능해진 뒤에도 B300 약정이 유지되는 기간을 함께 검토하세요.':''}</p>
   </div><div class="mfs-panel" data-panel="tier" hidden>
     <div class="mfs-v-cell" id="mfsGuardCell"><div class="mfs-v-label">다른 사업자 견적과 비교<i>참고</i></div><strong id="mfsGuard">—</strong><div class="mfs-v-sub" id="mfsGuardSub">—</div></div>
     <div class="mfc-table-heading mfs-gap"><h3>사업자 유형별 비교</h3><small>모두 GPUaaS 사업자 · 운영 형태별로 나눔 · 제안가 ${money(CONTRACT)} 동일 적용 · 행 클릭 시 해당 유형 기준으로 전환</small></div>
     <div class="mf-table-wrap"><table><thead><tr><th>사업자 유형</th><th>사례</th><th>시세 중앙값</th><th>제안가 − 시세</th><th>시장 단가 대비 (비싼 순)</th><th>매출 증감 중앙값</th><th>고정가 매출이 더 클 확률</th></tr></thead><tbody id="mfsTierRows">
     ${TIERS.map(t=>{const b=med(termPts(t.pts)),r=RES[t.id];return `<tr data-tier="${t.id}"${t.id===TIER?' class="is-selected"':''}><td><b>${t.name}</b> <small>${t.desc}</small></td><td>${t.pts.length}곳</td><td>${money(b)}</td><td>${CONTRACT-b>=0?'+':'−'}${money(Math.abs(CONTRACT-b))}</td><td>${r?rank(r.SIM.pos):'—'}</td><td>${r?dw(r.SIM.g50):'—'}</td><td>${r?pct(r.SIM.win):'—'}</td></tr>`;}).join('')}
     </tbody></table></div>
    </div>
   <div class="mfs-panel" data-panel="risk" hidden>
   <section class="mfs-irr mfs-stress" id="mfsStress"></section>
   <section class="mfs-irr" id="mfsIrr"></section>
     <div class="mfc-table-heading"><h3>연차별 판매가 위치</h3><small>연차마다 우리 판매가(제안가)가 그해 평균 시세보다 높을 확률(시나리오 비율) · 높을수록 고정가 계약이 유리</small></div>
     <div class="mfs-years" id="mfsYears">${[...Array(YR).keys()].map(y=>`<div><span>${y+1}년차 <small>${ym(y*12+1)}~${ym(y*12+12)}</small></span><strong>—</strong><em>—</em><small>그해 평균 시세 · 가운데 80% 범위(중앙값)</small></div>`).join('')}</div>
     <div class="mfc-table-heading mfs-gap"><h3>매출 증감 분포</h3><small>시나리오 ${N.toLocaleString()}개 · 0 초과 시 시장가 대비 매출 증가 <button type="button" id="mfsCsv" class="mfs-link" ${SIM?'':'disabled'}>시나리오별 CSV ↓</button></small></div>
     <div class="mf-canvas-wrap mfs-hist"><canvas id="mfsHist"></canvas><div class="mfs-hist-empty" ${SIM?'hidden':''}>시뮬레이션 실행 후 표시됩니다</div></div>
     <div class="mfc-table-heading mfs-gap"><h3>가정별 민감도</h3><small>인하 시점·폭 조합별 ${M}개월 평균 단가 대비 제안가 (월별 변동 제외)</small></div>
     <div class="mf-table-wrap"><table><thead><tr><th>${MD.whenCol}</th>${SIZES.map(s=>`<th>${MODEL} ${pct(s)} 하락</th>`).join('')}</tr></thead><tbody>
     ${TIMES.map(t=>`<tr${t===T?' class="is-selected"':''}><td><b>${t}개월 뒤</b> <small>${ym(t)}</small></td>${SIZES.map(s=>{const av=(Math.min(t,M)*BASE+Math.max(0,M-t)*BASE*(1-s))/M,d=CONTRACT/av-1;return `<td class="${t===T&&s===S?'mfs-cell-pick':''}"><b>${d>=0?'+':'−'}${Math.abs(Math.round(d*100))}%</b> <small>시장 평균 ${money(av)} · ${dw(kept(t,s))}</small></td>`;}).join('')}</tr>`).join('')}
     </tbody></table></div>
     <p class="mfc-table-foot">굵은 %는 제안가가 그 가정의 시장 평균 단가보다 얼마나 높은지, 옆 금액은 시장가 판매 대비 매출 증감입니다. 결론을 가장 크게 바꾸는 가정은 계약 기간 안에 인하가 없는 경우의 비중이며, 위 '고정가 계약이 불리해지는 조건'에서 확인할 수 있습니다.</p>
    </div>
   </section>
   </div>

  <div class="mfs-drawer" id="mfsDrawer" hidden><div class="mfs-drawer-bg" data-close></div>
   <aside class="mfs-drawer-panel" role="dialog" aria-label="산출 근거 · 출처">
    <header><h3>산출 근거 · 출처</h3><button type="button" data-close>닫기 ✕</button></header>
    ${MODEL==='B300'?`    <section><h4>지금 시장 상황 <small>GetDeploying 집계 · 2026-11-28</small></h4>
     <div class="mfs-signal">
      <div><span>B300 3년 예약가</span><strong>$4.65~7.69</strong><em>시간당 · 3년 직접 공개 (Avian ~ AWS)</em></div>
      <div><span>베라루빈 3년 예약가</span><strong>$7.45~7.67</strong><em>STN · Runware 선주문 · 4·5년 약정을 3년으로 환산</em></div>
      <div><span>성능당 가격</span><strong>B300 1.5~2배</strong><em>베라루빈이 35~49% 저렴</em></div>
      <div><span>베라루빈 온디맨드</span><strong>0<small>개</small></strong><em>15개 상품 중 선주문 10 · 대기·미표기 4 · 재고 1</em></div>
     </div>
     <p>시간당으로는 베라루빈이 비싸지만 같은 연산량 기준으로는 B300이 더 비쌉니다. 베라루빈은 아직 선주문·대기 상태라 수요가 B300에 몰리고 있습니다(B300 온디맨드 중앙값 최근 90일 +20%).</p></section>`:marketSection()}
    <section><h4>비교 사업자 견적 <small>${MODEL} 장기 예약가 · GPU 1장당 시간 요금 · ${YR}년 기준</small></h4>
     <div class="mf-table-wrap mfs-src-table"><table><thead><tr><th class="c-txt">사업자 유형</th><th class="c-name">사업자</th><th class="c-num">${YR}년 기준가</th><th class="c-num">원 견적</th><th class="c-txt">상품 형태</th></tr></thead><tbody>
     ${TIERS.filter(t=>t.id!=='all').map(t=>t.pts.map((q,i)=>{const [n,v36,,op,ot,note]=q,v=M===60?(ot===60?op:+(v36*F60).toFixed(2)):v36,conv=ot!==M;
      return `<tr>${i?'':`<td class="c-txt" rowspan="${t.pts.length}"><b>${t.name}</b><small>${t.id==='gpuaas'?'우리와 같은 유형':t.desc}</small></td>`}<td class="c-name">${n}</td><td class="c-num"><b>${money(v)}</b>${conv?' <small class="mfs-conv">환산</small>':''}</td><td class="c-num">${ot===M?`${ot}개월 공개가`:`${ot}개월 $${op.toFixed(2)} <small class="mfs-conv-f">× ${convF(ot).toFixed(3)}</small>`}</td><td class="c-txt">${PEER_FORM[n]||note||'—'}</td></tr>`;}).join('')).join('')}
     </tbody></table></div>
     <ul class="mfs-src-notes">
      <li><b>환산 방법</b> 약정을 길게 할수록 단가가 내려가므로, 약정 기간이 다른 견적은 ${YR}년 약정 기준으로 맞춘 뒤 비교합니다. 여러 기간의 가격을 함께 공개한 사업자의 가격 비율을 다른 사업자에도 적용합니다.
       <table class="mfs-conv-tbl"><thead><tr><th>원 견적 기간</th><th>곱하는 값</th><th>근거</th></tr></thead><tbody>${convRows().map(r=>`<tr><td>${r[0]}</td><td>× ${r[1].toFixed(3)}</td><td>${r[2]}</td></tr>`).join('')}</tbody></table>
       ${convExample()}<br><small>한계: 한 사업자의 기간별 할인 구조를 다른 사업자에도 그대로 적용한 근사치입니다. 48·60개월 비율은 B300이 아니라 STN의 베라루빈 가격에서 구했습니다.${MODEL==='B300'?'':` ${MODEL}에도 B300·베라루빈에서 구한 같은 비율을 씁니다.`}</small></li>
      ${convCheck()}
      ${MODEL==='B300'?`<li><b>제외 항목</b> 공개 시세 중 최저가인 Deep Infra(3년 $2.99)는 고객이 장비를 별도로 구매·소유하는 구조라 시간당 요금에 하드웨어 비용이 빠져 있어 비교에서 제외했습니다.</li>`:'<li><b>제외 항목</b> 약정 기간이 12개월 미만이거나 공개되지 않은 예약가는 뺐습니다.</li>'}
     </ul></section>
    ${MODEL==='B300'?`    <section><h4>하락 폭 근거 · 성능당 가격 <small>같은 사업자 · 같은 약정 · FP4 dense</small></h4>
     <div class="mf-table-wrap"><table><thead><tr><th>사업자 · 약정</th><th>B300 시간당</th><th>베라루빈 시간당</th><th>B300 성능당</th><th>베라루빈 성능당</th><th>성능당 차이</th></tr></thead><tbody>
      <tr><td><b>Runware</b> <small>48개월</small></td><td>$3.66</td><td>$6.15</td><td>$0.27</td><td>$0.18</td><td><b class="mfs-down">−35%</b></td></tr>
      <tr><td><b>STN</b> <small>60개월</small></td><td>$4.95</td><td>$6.50</td><td>$0.37</td><td>$0.19</td><td><b class="mfs-down">−49%</b></td></tr>
     </tbody></table></div>
     <p>성능당 = 시간당 가격 ÷ GPU 1장의 FP4 dense PFLOPS (B300 13.5 · 베라루빈 35, NVIDIA 공개 사양). 베라루빈 가격은 선주문 가격입니다.</p></section>
    <section><h4>하락 폭 근거 확인 <small>구모델 가격 하락률 · 0%에서 오른쪽일수록 많이 내림</small></h4>
     <div class="mfs-dropbar">
      <div class="mfs-db-plot">
       <span class="mfs-db-band" style="left:63.64%;width:25.45%"><em>가정 범위 −35% ~ −49% · 성능당 가격 차이</em></span>
       <span class="mfs-db-dot" style="left:80.00%"><em>AWS H100 실제 인하 −44%<small>B200 출시 17일 후</small></em></span>
      </div>
      <div class="mfs-db-axis">${[0,10,20,30,40,50].map(v=>`<span style="left:${v/55*100}%">${v?'−'+v:0}%</span>`).join('')}</div>
     </div>
     <p>분홍 띠는 시뮬레이션이 쓰는 B300 하락 폭 범위로, 같은 연산량 기준 베라루빈이 B300보다 싼 정도(35~49%)에서 잡았습니다. AWS는 B200 인스턴스 출시(2025.05.15) 17일 뒤인 2025.06.01부터 H100(P5) 온디맨드 가격을 최대 44% 내렸고, 이 실제 사례가 가정 범위 안에 들어옵니다.</p></section>
    <section><h4>베라루빈 판매 단계 <small>10개 사업자 15개 상품</small></h4>
     <div class="mfs-signal mfs-stage"><div><span>온디맨드</span><strong>0<small>개</small></strong></div><div><span>재고 있음</span><strong>1<small>개</small></strong></div><div><span>선주문</span><strong>10<small>개</small></strong></div><div><span>대기·미표기</span><strong>4<small>개</small></strong></div></div>
     <p>온디맨드 상품이 처음 잡히는 날이 가격 인하의 기준점(0개월)입니다.</p></section>`:assumeSection()}
    <section><h4>계산 방법</h4>
     <ol class="mfs-steps">
      <li><b>월별 시장가 변동</b> ${volModel()} 온디맨드 공개 가격의 월별 중앙값(2025년 12월~2026년 11월)을 사용합니다. 과거 월간 변화율에서 평균 추세를 빼고, 남은 등락을 다시 뽑아 각 시나리오의 월별 가격에 반영합니다(등락 크기는 과거의 ${Math.round(VOL*100)}%로 반영). 과거 등락 폭이 큰 모델일수록 같은 조건에서 시뮬레이션 범위도 넓어집니다(추세를 뺀 월 변화율 표준편차 H100 3.7% · B300 5.4% · B200 6.1%).${volModel()!==MODEL?` 연결된 백엔드가 모델 선택을 지원하지 않아 이번 계산은 B300 이력을 썼습니다.`:''}</li>
      <li><b>가격 인하 시점과 폭</b> 시나리오마다 인하 전에 가격이 오르는 경우(기본 확률 ${pct(P_UP)}, 상승 폭 ${Math.round(UP_TRI[0]*100)}~${pct(UP_TRI[2])}, 3개월에 걸쳐 오른 뒤 인하 전까지 유지)와 계약 기간 중 가격이 내려가지 않는 경우(${pct(P_NONE)})를 반영합니다. 인하가 있는 시나리오에서는 ${TIME_TRI[0]}~${TIME_TRI[2]}개월 사이에서 인하 시점을, ${Math.round(SIZE_TRI[0]*100)}~${pct(SIZE_TRI[2])} 범위에서 인하 폭을 뽑습니다.</li>
      <li><b>고정가 계약 판정</b> 시나리오마다 ${M}개월 평균 시장 단가를 구해 제안가와 비교합니다. 예를 들어 제안가가 시나리오의 89%에서 평균 시장 단가보다 높았다면, 같은 수량과 시간으로 판매할 때 그 89%에서 고정가 계약의 매출이 더 높습니다. 제안가가 평균 시장 단가 분포의 상위 25%에 들면 '매우 유리', 그 아래에서 중앙값 이상이면 '유리', <b>중앙값 미만이면 '불리'</b>로 표시합니다.</li>
      <li><b>시장가 판매 대비 매출 증감</b> 매달 <b>(고정 계약 단가 − 해당 월 시장 단가) × 월 판매 GPU·시간</b>을 계산해 ${M}개월간 더합니다. GPU ${GPUS}장, 월 730시간, 가동률 ${Math.round(UTIL*100)}%라면 월 판매량은 ${Math.round(GPUS*730*UTIL).toLocaleString()} GPU·시간입니다. 양수는 고정가 계약의 매출이 더 높았다는 뜻이고, 음수는 시장가 판매의 매출이 더 높았다는 뜻입니다. 원가와 현재가치 할인은 반영하지 않습니다.</li>
      <li><b>가격 데이터 출처</b> 차트 왼쪽은 팀이 수집한 ${MODEL} 약정가 이력을 보여줍니다. 팀 수집 이력이 부족하면 GetDeploying의 ${MODEL} 3년 약정 주간 중앙값을 사용합니다. 시뮬레이션의 월별 등락은 GetDeploying의 ${volModel()} 온디맨드 월별 중앙값으로 계산합니다. <a href="https://getdeploying.com/gpus" target="_blank" rel="noopener">GetDeploying GPU 가격 이력</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a></li>
      <li><b>결과 재현</b> 같은 가격 데이터, 계산 엔진 버전, 입력 조건, 시나리오 수, 난수 시드를 사용하면 같은 결과를 얻습니다. 현재 설정은 ${N.toLocaleString()}개 시나리오, 시드 <code>${SEED}</code>, <b>엔진 <code id="mfsEngine">${esc2(META?.algorithmVersion||'실행 후 표시')}</code></b>입니다. 시나리오 수와 시드는 요약을 복사할 때 함께 기록됩니다.</li>
     </ol></section>
   </aside></div>
  </div>`;
 }
 function draw(){
  charts.forEach(c=>c.destroy());charts=[];
  const H=HIST.pts,HO=H.length,offs=[...H.map((_,i)=>i-HO),...Array(M+1).keys()],split=0;
  const labels=[...H.map(p=>p.label),...[...Array(M+1).keys()].map(o=>o===0?today:ym(o))];
  const step=s=>offs.map(o=>o<=T?BASE:BASE*(1-s));
  const divider={id:'d',afterDraw(ch){const o=$('mfsOverlay');if(o)o.style.left=(HO?ch.scales.x.getPixelForValue(HO):0)+'px';},beforeDatasetsDraw(ch){const {ctx,chartArea:a,scales}=ch,xt=scales.x.getPixelForValue(HO);ctx.save();ctx.font='11px '+FONT;
   if(HO){ctx.fillStyle='#fafbfd';ctx.fillRect(a.left,a.top,xt-a.left,a.bottom-a.top);ctx.fillStyle='#8a94a3';ctx.fillText(HIST.status==='public'?'공개 시세 이력':'수집 이력',a.left+8,a.top+14);}
   ctx.strokeStyle='#c3c9d2';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(xt+.5,a.top);ctx.lineTo(xt+.5,a.bottom);ctx.stroke();ctx.fillStyle='#3c4655';ctx.font='600 11px '+FONT;ctx.fillText('오늘',xt+6,a.top+14);
   if(SIM&&SIM.n===N){const xs=scales.x.getPixelForValue(Math.round(SIM.t50)+HO);ctx.setLineDash([3,4]);ctx.strokeStyle='#c3c9d2';ctx.beginPath();ctx.moveTo(xs+.5,a.top+22);ctx.lineTo(xs+.5,a.bottom);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#8a94a3';ctx.font='11px '+FONT;ctx.fillText(`${MODEL==='B300'?'베라루빈 공급 시점':'가격 인하 시점'}(중앙값) ${ym(Math.round(SIM.t50))}`,xs+6,a.top+14);}
   ctx.restore();}};
  const ticks=new Map([[0,'오늘'],[12,'1년 뒤'],[24,'2년 뒤'],[36,'3년 뒤'],[48,'4년 뒤'],[60,'5년 뒤']]);
  const E=offs.map(()=>null),PADH=Array(HO).fill(null);
  charts.push(new Chart($('mfsMain'),{type:'line',data:{labels,datasets:[
   {label:'하위 10%',data:E.slice(),borderWidth:0,pointRadius:0,pointHoverRadius:0,fill:false},
   {label:'상위 10%',data:E.slice(),borderWidth:0,pointRadius:0,pointHoverRadius:0,backgroundColor:'rgba(224,21,58,.07)',fill:'-1'},
   {label:'중앙값',data:E.slice(),borderColor:'#e0153a',borderWidth:2,pointRadius:0,pointHoverRadius:4,pointHoverBorderWidth:2,pointHoverBackgroundColor:'#fff'},
   {label:'제안가',data:offs.map(o=>o>=0?CONTRACT:null),borderColor:'#262d38',borderWidth:1.5,borderDash:[6,4],pointRadius:0,pointHoverRadius:0},
   {label:`상승 후 유지 (+${Math.round(riseG()*100)}%)`,data:[...PADH,...risePath()],borderColor:'#c98a2e',borderWidth:1.5,borderDash:[1,4],borderCapStyle:'round',pointRadius:0,pointHoverRadius:0},
   {label:'수집 시세 중앙값',data:[...H.map(p=>p.v),...(HO?[BASE]:[]),...Array(HO?M:M+1).fill(null)],borderDash:[],cubicInterpolationMode:'default',tension:0,borderColor:'#4f63c9',fill:false,borderWidth:2,pointRadius:0,pointHoverRadius:4,pointHoverBorderWidth:2,pointHoverBackgroundColor:'#fff'}]},plugins:[divider,endLabels],
   options:{responsive:true,maintainAspectRatio:false,animation:false,layout:{padding:{right:128,top:6}},interaction:{mode:'index',intersect:false},elements:{line:{tension:0,cubicInterpolationMode:'monotone'}},plugins:{legend:{display:false},tooltip:{
     displayColors:false,padding:10,bodySpacing:4,titleMarginBottom:6,backgroundColor:'rgba(38,45,56,.94)',cornerRadius:4,caretSize:5,titleFont:{size:12,weight:'600',family:FONT},bodyFont:{size:12,family:FONT},
     // 한 줄씩 정리해서 보여준다: 시장가(범위) · 제안가 차이 · 최악의 경우
     filter:it=>it.datasetIndex===(it.dataIndex<HO?5:SIM?2:3)&&it.raw!=null,
     callbacks:{title:it=>{if(!it.length)return '';const i=it[0].dataIndex,o=i-HO;return o<0?`${labels[i]} 주 · ${HIST.status==='public'?'공개 시세 이력':'수집 시세'}`:`${labels[i]} · ${o===0?'오늘':`${o}개월 뒤`}`;},
      label:c=>{const i=c.dataIndex,o=i-HO;if(o<0)return HIST.status==='public'?[`3년 약정 중앙값 ${money(c.raw)}${M===60?' (5년 환산)':''}`,`사업자 ${H[i].n}곳 · GetDeploying 공개 이력`]:[`수집 시세 중앙값 ${money(c.raw)}`,`약정 상품 ${H[i].n}개 · ${YR}년 약정가로 환산`];
       const rows=[];if(SIM){const m=SIM.p50[o],d=CONTRACT-m;rows.push(`시장가 중앙값 ${money(m)}  (범위 ${money(SIM.p10[o])}~${money(SIM.p90[o])})`);if(o>0)rows.push(`제안가 ${money(CONTRACT)} · 시장가보다 ${money(Math.abs(d))} ${d>=0?'높음 → 시장가보다 더 받는 달':'낮음 → 덜 버는 달'}`);else rows.push(`제안가 ${money(CONTRACT)}`);}
       else rows.push(`제안가 ${money(CONTRACT)}`);if(o>0)rows.push(`최악의 경우 ${money(risePath()[o])}`);return rows;}}}},
    scales:{x:{grid:{display:false},border:{color:'#dfe3e9'},ticks:{autoSkip:false,maxRotation:0,color:'#8a94a3',font:{size:11,family:FONT},callback:v=>v===0&&HO?[HIST.status==='public'?'공개 이력':'수집 이력',labels[0]]:ticks.has(offs[v])?[ticks.get(offs[v]),labels[v]]:''}},y:{...yRange(),grid:{color:'#f1f3f6',drawTicks:false},border:{display:false},ticks:{color:'#8a94a3',padding:8,font:{size:11,family:FONT},stepSize:1,callback:v=>'$'+v.toFixed(0)}}}}}));
  const cnt=Array(HB).fill(0);
  const mids=cnt.map((_,i)=>HLO+HW*(i+.5));
  charts.push(new Chart($('mfsHist'),{type:'bar',data:{labels:mids.map(v=>smil(v)),datasets:[{data:cnt.slice(),backgroundColor:mids.map(v=>v>0?'rgba(234,0,44,.55)':'rgba(102,120,141,.45)'),borderWidth:0,barPercentage:1,categoryPercentage:.96}]},
   plugins:[{id:'pz',afterDatasetsDraw(ch){const {ctx,chartArea:a,scales}=ch;if(!SIM)return;const ends=[],MK=[[SIM.g10,'하위 10%'],[SIM.g50,'중앙값'],[SIM.g90,'상위 10%']],PX=v=>scales.x.getPixelForValue((v-HLO)/HW-.5);ctx.save();ctx.setLineDash([4,3]);ctx.strokeStyle='#262d38';MK.forEach(([v])=>{const x=PX(v);ctx.beginPath();ctx.moveTo(x,a.top);ctx.lineTo(x,a.bottom);ctx.stroke();});ctx.restore();MK.forEach(([v,k])=>{const x=PX(v);ctx.save();ctx.font='11px sans-serif';const t=`${k} ${dw(v)}`,w=ctx.measureText(t).width;let row=0;while(ends[row]!=null&&ends[row]>x-2)row++;ends[row]=x+5+w;const y=a.top+12+row*15;ctx.fillStyle='rgba(255,255,255,.85)';ctx.fillRect(x+2,y-11,w+6,14);ctx.fillStyle='#262d38';ctx.fillText(t,x+5,y);ctx.restore();});}}],
   options:{responsive:true,maintainAspectRatio:false,animation:false,interaction:{mode:'index',intersect:false},plugins:{legend:{display:false},tooltip:{callbacks:{
     title:it=>{const i=it[0].dataIndex;return `매출 증감 ${dw(HLO+HW*i)} ~ ${dw(HLO+HW*(i+1))}`;},
     label:c=>`시나리오 비율: ${c.raw.toFixed(1)}% (${Math.round(c.raw/100*(SIM?SIM.n:0)).toLocaleString()}개)`,
     footer:it=>{const i=it[0].dataIndex;return HLO+HW*(i+1)<=0?'이 시나리오들은 시장가 판매보다 매출이 적습니다.':'이 시나리오들은 시장가 판매보다 매출이 많습니다.';}}}},scales:{x:{grid:{display:false},ticks:{color:'#7b8594',maxRotation:0,autoSkip:true,maxTicksLimit:8},title:{display:true,text:`시장가 판매 대비 매출 증감 (${M}개월 누적 · 왼쪽 ▼ 감소 / 오른쪽 ▲ 증가)`,color:'#7b8594',font:{size:11}}},y:{min:0,max:20,grid:{color:'#edf0f4'},border:{display:false},ticks:{color:'#7b8594',callback:v=>`${v}%`},title:{display:true,text:'시나리오 비율',color:'#7b8594',font:{size:11}}}}}}));
   }
 function update(){
  SIM=stats();document.querySelectorAll('#v-forecast .mfs-empty,#v-forecast .mfs-hist-empty').forEach(e=>e.hidden=true);{const c=$('mfsCsv');if(c)c.disabled=false;const e=$('mfsEngine');if(e&&META?.algorithmVersion)e.textContent=META.algorithmVersion;}const [main,hist]=charts;const n=SIM.n;
  const PH=Array(HIST.pts.length).fill(null);main.data.datasets[0].data=[...PH,...SIM.p10];main.data.datasets[1].data=[...PH,...SIM.p90];main.data.datasets[2].data=[...PH,...SIM.p50];Object.assign(main.options.scales.y,yRange());main.update('none');
  const cnt=Array(HB).fill(0);ACC.gains.forEach(g=>cnt[Math.max(0,Math.min(HB-1,Math.floor((g-HLO)/HW)))]++);hist.data.datasets[0].data=cnt.map(c=>c/n*100);hist.options.scales.y.max=Math.max(10,Math.ceil(Math.max(...cnt)/n*100*1.25/5)*5);hist.update('none');
  $('mfsBar').style.width=`${n/N*100}%`;$('mfsProgN').textContent=`${n.toLocaleString()} / ${N.toLocaleString()}`;
  $('mfsProgMsg').textContent=n<N?`시나리오 계산 중 · 제안가 수준 ${rank(SIM.pos)} · 시장 평균 중앙값 ${money(SIM.avg50)}`:`완료 · 시나리오 ${N.toLocaleString()}개 · 시드 ${SEED}`;
  {const lo=Math.min(SIM.avg10,CONTRACT)*0.9,hi=Math.max(SIM.avg90,CONTRACT)*1.1,X=v=>`${(v-lo)/(hi-lo)*100}%`,bar=$('mfsPosBar');
   bar.querySelector('.mfs-pb-band').style.left=X(SIM.avg10);bar.querySelector('.mfs-pb-band').style.width=`${(SIM.avg90-SIM.avg10)/(hi-lo)*100}%`;bar.querySelector('.mfs-pb-mid').style.left=X(SIM.avg50);bar.hidden=false;{const P=v=>(v-lo)/(hi-lo)*100;let a=P(SIM.avg10),b=P(SIM.avg50),c=P(SIM.avg90);const G=16;if(b-a<G)b=a+G;if(c-b<G)c=b+G;if(c>100){c=100;b=Math.min(b,c-G);a=Math.min(a,b-G);}$('mfsPosLo').style.left=`${a}%`;$('mfsPosMid').style.left=`${b}%`;$('mfsPosHi').style.left=`${c}%`;}const me=bar.querySelector('.mfs-pb-me');me.style.left=X(CONTRACT);me.textContent=`제안가 ${money(CONTRACT)}`;
   $('mfsPosLo').textContent=`하위 10% ${money(SIM.avg10)}`;$('mfsPosMid').textContent=`중앙값 ${money(SIM.avg50)}`;$('mfsPosHi').textContent=`상위 10% ${money(SIM.avg90)}`;
   const d=CONTRACT/SIM.avg50-1,v=verdictOf(SIM.pos),done=n>=N||!running;
   const b=$('mfsBadge');b.dataset.k=done?v.k:'run';b.textContent=done?v.b:'계산 중';
   $('mfsPosTitle').textContent=v.t;{const nx=$('mfsNext');nx.textContent=done?`${YR}년 제안가 ${money(CONTRACT)} · ${nextStep(SIM.pos,CONTRACT)}`:'';nx.hidden=!done;}
   $('mfsRank').innerHTML=`${rank(SIM.pos)} <small>(비싼 순)</small>`;
   $('mfsRankSub').innerHTML=`<span>시장 중앙값 ${money(SIM.avg50)}보다 ${Math.abs(Math.round(d*100))}% ${d>=0?'높음':'낮음'}</span><span>비교 기준 ${esc2(tierOf(TIER).name)} 사업자</span>`;
   $('mfsYears').querySelectorAll(':scope>div').forEach((el,i)=>{const y=SIM.years[i];if(!y)return;el.querySelector('strong').textContent=`시세보다 높을 확률 ${pct(y.pos)}`;el.querySelector('em').textContent=`${money(y.p10)}~${money(y.p90)} (중앙값 ${money(y.p50)})`;el.classList.toggle('is-low',y.pos<0.5);});}
  $('mfsG50').textContent=dw(SIM.g50);{const z=$('mfsG50Sub');if(z)z.textContent=`${M}개월 누적 · ${SIM.n.toLocaleString()}개 시나리오 중앙값`;}$('mfsWin').innerHTML=`시나리오 ${n.toLocaleString()}개 중 <b>${pct(SIM.win)}</b>에서 고정가 매출이 더 큽니다 · <span class="mfs-nw">고정가에 가장 불리한 10%에서는 <b>${usdW(SIM.g10)} 이상 ${SIM.g10<0?'적습니다':'많습니다'}</b></span>`;$('mfsGRange').textContent=`불리한 10% ${dw(SIM.g10)} · 유리한 10% ${dw(SIM.g90)}`;$('mfsGMeta').textContent=`${GPUS}장 · 가동률 ${Math.round(UTIL*100)}% · 원가 미반영`;krwRefresh();
 }
 async function run(){if(running)return;if(!readInputs())return;$('v-forecast').querySelector('.mfs').dataset.results='ready';running=true;for(const k in RES)delete RES[k];for(const k in TERMCMP)delete TERMCMP[k];tierRows();termRows();resetAcc();SIM=null;
  const btn=$('mfsRun');$('mfsOverlay').hidden=true;$('mfsProg').classList.add('is-on');$('v-forecast').querySelector('.review-fields').inert=true;$('v-forecast').querySelector('.review-extras').inert=true;btn.innerHTML='계산 중…';btn.disabled=true;
  try{
   let seed=SEED;for(const k of chunkPlan(N)){const r=await fetchChunk(k,seed++);META=r.metadata;absorb(r.paths);update();}
   RES[TIER]={ACC:{paths:ACC.paths,gains:ACC.gains,times:ACC.times},SIM};
   $('mfsProgMsg').textContent='기간별·사업자 유형별 비교표를 계산하고 있습니다…';
   await runOthers();await runTermCmp();
   $('mfsProgMsg').textContent=`완료 · 시나리오 ${SIM.n.toLocaleString()}개 · 시드 ${SEED}`;
  }catch(error){$('mfsProgMsg').textContent=error.message;$('mfsProg').classList.add('is-error');}
  finally{running=false;$('v-forecast').querySelector('.review-fields').inert=false;$('v-forecast').querySelector('.review-extras').inert=false;btn.disabled=false;if(!SIM)$('v-forecast').querySelector('.mfs').dataset.results='idle';$('mfsCopy').disabled=!SIM;renderIrr();renderStress();btn.innerHTML='다시 실행 <span aria-hidden="true">↻</span>';$('mfsProg').classList.remove('is-on');charts[0]?.update('none');}
 }
 let META=null;
 function exportCsv(){if(!SIM)return;const rows=ACC.paths.map((p,i)=>{let a=0;for(let m=1;m<=M;m++)a+=p[m];const nd=ACC.times[i]>M;return [i+1,nd?'계약 기간 안에 인하 없음':'인하',nd?'':ACC.times[i],(a/M).toFixed(4),ACC.gains[i].toFixed(0)].join(',');});
  const blob=new Blob(['\uFEFFpath,scenario,drop_month,avg_market_price_usd_per_gpu_hour,fixed_price_effect_usd\n'+rows.join('\n')],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`${MODEL}_${TIER}_${M}m_proposal_${CONTRACT.toFixed(2)}_paths.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function readInputs(){const v=id=>Number($(id).value),fail=m=>{const el=$('mfsProgMsg');el.textContent=m;$('mfsProg').classList.add('is-error');return false;};$('mfsProg').classList.remove('is-error');
  const price=v('mfsPrice'),g=v('mfsGpus'),u=v('mfsUtil'),t=[v('mfsT0'),v('mfsT1'),v('mfsT2')],z=[v('mfsS0'),v('mfsS1'),v('mfsS2')].map(x=>x/100),up=v('mfsUpP')/100,um=v('mfsUpM')/100,ux=v('mfsUpX')/100,nd=v('mfsNone')/100;
  if(!(price>0&&price<1000))return fail('제안가는 0보다 큰 금액으로 입력하세요.');
  if(!Number.isInteger(g)||g<1)return fail('수량은 1 이상의 정수로 입력하세요.');
  if(!(u>0&&u<=100))return fail('가동률은 1~100% 사이로 입력하세요.');
  if(!(t[0]>=0&&t[0]<=t[1]&&t[1]<=t[2]&&t[2]<=120))return fail('인하 시점은 빠르면 ≤ 가장 유력 ≤ 늦으면 순서로, 0~120개월 사이로 입력하세요.');
  if(!(z[0]>=0&&z[0]<=z[1]&&z[1]<=z[2]&&z[2]<=0.95))return fail('인하 폭은 작으면 ≤ 가장 유력 ≤ 크면 순서로, 0~95% 사이로 입력하세요.');
  if(!(up>=0&&up<=1&&um>=0&&um<=ux&&ux<=2))return fail('선상승은 확률 0~100%, 상승 폭 ≤ 최대 상승(200% 이하)으로 입력하세요.');
  if(!(nd>=0&&nd<=1))return fail('인하 없음 확률은 0~100% 사이로 입력하세요.');
  USER_PRICE=price;CONTRACT=price;GPUS=g;UTIL=u/100;HOURS=730*UTIL*GPUS;TIME_TRI=t;SIZE_TRI=z;P_UP=up;UP_TRI=[Math.min(0.05,um),um,ux];P_NONE=nd;N=v('mfsPaths');
  {const e=readIrr();if(e)return fail(e);}
  return true;}
 const TERMCMP={};
 async function sideRun(){resetAcc();let seed=SEED;for(const k of chunkPlan(N)){const r=await fetchChunk(k,seed++);absorb(r.paths);}return stats();}
 async function runTermCmp(){const keep={m:M,t:TIER,u:USER_PRICE,a:{paths:ACC.paths,gains:ACC.gains,times:ACC.times},sim:SIM};
  try{for(const m of [36,60]){USER_PRICE=null;setTerm(m);setTier('gpuaas');const st=(m===keep.m&&keep.t==='gpuaas'&&keep.u==null)?keep.sim:await sideRun();TERMCMP[m]={c:CONTRACT,pos:st.pos,g50:st.g50,g10:st.g10,win:st.win,n:st.n};}}
  finally{USER_PRICE=keep.u;setTerm(keep.m);setTier(keep.t);ACC.paths=keep.a.paths;ACC.gains=keep.a.gains;ACC.times=keep.a.times;SIM=keep.sim;termRows();}}
 function termRows(){const tb=$('mfsTermRows');if(!tb)return;tb.querySelectorAll('tr').forEach(tr=>{const r=TERMCMP[tr.dataset.term];if(r){const m=+tr.dataset.term;tr.children[1].textContent=money(r.c);tr.children[2].textContent=rank(r.pos);tr.children[3].textContent=dw(r.g50);tr.children[4].textContent=dw(r.g50/(m/12));tr.children[5].textContent=dw(r.g10);tr.children[6].textContent=pct(r.win);}});}
 function switchModel(id){if(running||id===MODEL||!MODELS[id])return;for(const k in RES)delete RES[k];for(const k in TERMCMP)delete TERMCMP[k];resetAcc();SIM=null;USER_PRICE=null;useModel(id);setTier('gpuaas');HIST.status='idle';HIST.pts=[];mount();histNote();loadHistory();}
 function switchTerm(m){if(running||m===M)return;for(const k in RES)delete RES[k];resetAcc();SIM=null;USER_PRICE=null;setTerm(m);HIST.status='idle';HIST.pts=[];mount();histNote();loadHistory();}
 async function runOthers(){const keep={t:TIER,a:{paths:ACC.paths,gains:ACC.gains,times:ACC.times},sim:SIM};
  try{for(const t of TIERS.filter(t=>t.id!==keep.t)){setTier(t.id);const st=await sideRun();RES[t.id]={ACC:{paths:ACC.paths,gains:ACC.gains,times:ACC.times},SIM:st};tierRows();}}
  finally{setTier(keep.t);ACC.paths=keep.a.paths;ACC.gains=keep.a.gains;ACC.times=keep.a.times;SIM=keep.sim;tierRows();}}
 function tierRows(){const tb=$('mfsTierRows');if(!tb)return;tb.querySelectorAll('tr').forEach(tr=>{const r=RES[tr.dataset.tier];if(r){tr.children[4].textContent=rank(r.SIM.pos);tr.children[5].textContent=dw(r.SIM.g50);tr.children[6].textContent=pct(r.SIM.win);}});}
 function switchTier(id){if(running||id===TIER)return;setTier(id);const r=RES[id];if(r){ACC.paths=r.ACC.paths;ACC.gains=r.ACC.gains;ACC.times=r.ACC.times;SIM=r.SIM;}else{ACC.paths=[];ACC.gains=[];ACC.times=[];SIM=null;}mount();}
 function renderGuard(price){const g=guard(price),c=$('mfsGuardCell');if(!c)return;c.dataset.k=g.k;$('mfsGuard').textContent=g.t;$('mfsGuardSub').innerHTML=g.s.split(' · ').map(x=>`<span>${esc2(x)}</span>`).join('');}
 // 요약 복사: 보고서에 바로 붙일 수 있는 문단형(질문 제목 + 답)
 // 매출 증감은 부호 대신 ▲/▼ 증감 기호로(마이너스가 손실처럼 읽히지 않게)
 const dw=v=>`${v<0?'▼':'▲'} ${mil(Math.abs(v))}`;
 const usdW=v=>{const a=Math.abs(v);return a>=1e8?`${(a/1e8).toFixed(1)}억 달러`:a>=1e4?`${Math.round(a/1e4).toLocaleString()}만 달러`:`${Math.round(a).toLocaleString()}달러`;};
 function summary(){const C=CONTRACT,n=SIM.n.toLocaleString(),pts=termPts(TIERS[0].pts).map(q=>q[1]).sort((a,b)=>a-b),lo=pts[0],hi=pts[pts.length-1],md=med(termPts(TIERS[0].pts)),d=C/md-1;
  const rec=SIM.win>=0.75?'추진할 만합니다':SIM.win>=0.5?'추진할 수 있지만, 불리해지는 경우를 함께 검토해야 합니다':'그대로 추진하기 어렵습니다. 제안가를 다시 검토하세요';
  const inR=C>=lo-1e-9&&C<=hi+1e-9,medTxt=Math.abs(d)<0.005?'중앙값과 같습니다':`중앙값보다 ${pp(Math.abs(d))} ${d>0?'높습니다':'낮습니다'}`;
  const L=[`${MODEL} ${YR}년 고정가 검토 — ${money(C)}/GPU·시간`,
   `현재 가정에서는 ${MODEL} ${YR}년 계약을 ${money(C)}/GPU·시간에 ${rec}. 제안가는 ${TIERS[0].name} ${pts.length}곳의 비교 단가 범위인 ${money(lo)}~${money(hi)} ${inR?'안에 있고':'밖에 있고'}, ${medTxt}. 향후 ${M}개월을 시뮬레이션한 결과, ${n}개 시나리오 중 ${pct(SIM.win)}에서 고정가 계약의 매출이 시장가 판매보다 높았습니다.`,
   `${YR}년 누적 매출 비교`,
   `GPU ${GPUS}장을 **가동률 ${Math.round(UTIL*100)}%**로 ${M}개월간 판매한다고 가정하면, 고정가 계약의 매출은 중앙값 기준으로 시장가 판매보다 ${usdW(SIM.g50)} ${SIM.g50>=0?'높았습니다':'낮았습니다'}. 고정가에 가장 불리한 10%의 시나리오에서는 ${SIM.g10<0?`약 ${usdW(SIM.g10)} 이상 낮았습니다`:`그래도 약 ${usdW(SIM.g10)} 이상 높았습니다`}.`,
   `시나리오별 ${M}개월 평균 시장가의 중앙값은 ${money(SIM.avg50)}/GPU·시간이었고, 가운데 80%는 ${money(SIM.avg10)}~${money(SIM.avg90)}에 분포했습니다.`,
   '고정가 계약이 불리해지는 조건'];
  const f=flipPoint(),rs=riseStats(),up=Math.round(riseG()*100);
  L.push(`${M}개월 평균 시장가가 ${money(C)}을 넘으면 시장가 판매의 매출이 더 높습니다. 예를 들어 시장가가 ${up}% 오른 뒤 계약 종료까지 그 수준을 유지하면, 고정가 계약의 매출은 시장가 판매보다 ${usdW(rs.gain)} ${rs.gain<0?'낮아집니다':'높습니다'}.`);
  if(f)L.push(`기본 계산은 **계약 기간 중 가격 인하가 없을 확률을 ${pp(P_NONE)}**로 둡니다. ${f.flip===0?'이 확률과 관계없이, 인하가 있는 시나리오에서도 고정가 계약의 매출이 더 낮습니다.':f.flip==null?'이 확률을 100%까지 높여도 모델의 판정은 바뀌지 않습니다.':`다른 조건을 그대로 두고 이 확률만 높이면, ${pp(f.flip)}를 넘는 구간에서 모델의 판정이 고정가에 불리한 쪽으로 바뀝니다.`}`);
  if(irrOn()){const fx=irrFixed(),mk=irrMarket(),mp=irrMinPrice();
   L.push('수익성 및 목표 IRR 달성 여부',`초기 투자금 ${usdW(IRR_IN.inv)}, 연 운영비 ${usdW(IRR_IN.opex)}, 잔존가치 ${usdW(IRR_IN.salv)}를 적용하면, **${money(C)} 고정가 계약의 ${YR}년 IRR은 ${pctIrr(fx)}**로 목표 **${pctIrr(IRR_IN.tgt)}**를 ${fx!=null&&fx>=IRR_IN.tgt?'넘습니다':'밑돕니다'}.${mk?` 시장가 판매의 IRR 중앙값은 **${pctIrr(mk.p50)}**였고, 목표를 달성한 시나리오는 **${pct(mk.hit)}**였습니다.`:''}${mp!=null?` 같은 비용 가정에서 목표 IRR을 충족하는 최저 제안가는 ${money(mp)}/GPU·시간입니다.`:''}`);}
  L.push(`계산 가정 — 계약 중 인하가 없을 확률 ${pp(P_NONE)}, 인하 시점 ${TIME_TRI[0]}~${TIME_TRI[2]}개월(가장 유력한 시점 ${TIME_TRI[1]}개월), 인하 폭 ${Math.round(SIZE_TRI[0]*100)}~${pct(SIZE_TRI[2])}, 인하 전 상승 확률 ${pct(P_UP)}(가장 유력한 상승 폭 ${pct(UP_TRI[1])}, 최대 ${pct(UP_TRI[2])}). 시나리오 ${n}개, 시드 ${SEED}.`,
   `자료 출처 — GetDeploying 공개 가격 집계(${MD.asOf}) 및 GPU rental price history(CC BY 4.0), NVIDIA 공개 사양, AWS 가격 인하 공지(2025년 6월).${FX&&fxRate()!=null?` ${fxNote()}`:''}`);
  return L.join('\n');}
 async function copySummary(){if(!SIM)return;const t=summary(),btn=$('mfsCopy');try{await navigator.clipboard.writeText(t);}catch{const a=document.createElement('textarea');a.value=t;document.body.appendChild(a);a.select();document.execCommand('copy');a.remove();}btn.textContent='복사했습니다 ✓';setTimeout(()=>{if(btn.isConnected)btn.textContent='요약 복사';},1600);}
 function drawer(open){const d=$('mfsDrawer');d.hidden=!open;document.body.classList.toggle('mfs-noscroll',open);}
 function tab(id){document.querySelectorAll('#v-forecast [data-tab]').forEach(b=>b.setAttribute('aria-selected',b.dataset.tab===id));document.querySelectorAll('#v-forecast [data-panel]').forEach(p=>p.hidden=p.dataset.panel!==id);charts[1]?.resize();}
 function mount(){const root=document.getElementById('v-forecast');root.innerHTML=`<div class="mf">${page()}</div>`;draw();histNote();$('mfsRun').onclick=run;$('mfsTour').onclick=startTour;
  root.querySelectorAll('tr[data-tier]').forEach(el=>el.onclick=()=>switchTier(el.dataset.tier));
  root.querySelectorAll('[data-term]').forEach(el=>el.onclick=()=>switchTerm(+el.dataset.term));
  root.querySelectorAll('[data-model]').forEach(el=>el.onclick=()=>switchModel(el.dataset.model));
  $('mfsPrice').addEventListener('input',()=>{if(!running)renderStress();});
  $('mfsUpX')?.addEventListener('input',()=>{const v=Number($('mfsUpX').value);if(!running&&v>=0&&v<=100&&v/100>=UP_TRI[1]){UP_TRI=[UP_TRI[0],UP_TRI[1],v/100];refreshRise();}});
  root.querySelectorAll('[data-preset]').forEach(el=>el.onclick=()=>{setPreset(el.dataset.preset);markChanged();});
  function markChanged(){if(!running&&SIM){root.querySelector('.mfs').dataset.results='idle';$('mfsProgMsg').textContent='조건이 변경되었습니다. 다시 실행해 결과를 확인하세요.';}}
  root.querySelector('.review-controls').addEventListener('input',markChanged);
  ['mfsT0','mfsT1','mfsT2','mfsNone'].forEach(id=>$(id)?.addEventListener('input',()=>{const v=x=>Number($(x).value);const t=[v('mfsT0'),v('mfsT1'),v('mfsT2')];if(t.every(Number.isFinite))TIME_TRI=t;PRESET=Object.keys(PRESETS).find(k=>PRESETS[k].t.join()===t.join()&&Math.round(PRESETS[k].none*100)===v('mfsNone'))||null;document.querySelectorAll('#v-forecast [data-preset]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.preset===PRESET));const h=$('mfsPresetHelp');if(h)h.textContent=presetHelp();{const nt=$('mfsPresetNote');if(nt)nt.textContent=presetNote();}renderStress();}));
  ['mfsS1'].forEach(id=>$(id)?.addEventListener('input',()=>{const z=Number($(id).value)/100;if(z>0&&z<=0.95){SIZE_TRI=[SIZE_TRI[0],z,SIZE_TRI[2]];renderStress();}}));
  renderStress();
  $('mfsCsv').onclick=exportCsv;root.querySelectorAll('[data-run]').forEach(b=>b.onclick=run);$('mfsCopy').onclick=copySummary;$('mfsEvidence').onclick=()=>drawer(true);
  root.querySelectorAll('[data-close]').forEach(el=>el.onclick=()=>drawer(false));root.querySelectorAll('[data-tab]').forEach(el=>el.onclick=()=>tab(el.dataset.tab));
  $('mfsPrice').oninput=e=>{const v=Number(e.target.value);if(v>0)renderGuard(v);};renderGuard(CONTRACT);$('mfsCopy').disabled=!SIM;['mfsInv','mfsOpex','mfsSalv','mfsTgt','mfsPrice','mfsGpus','mfsUtil'].forEach(id=>{const el=$(id);if(el)el.addEventListener('input',()=>{if(running)return;readIrr();if(SIM){renderIrr();renderStress();return;}const v=id=>Number($(id).value);const p=v('mfsPrice'),g=v('mfsGpus'),u=v('mfsUtil');if(p>0)CONTRACT=p;if(Number.isInteger(g)&&g>0)GPUS=g;if(u>0&&u<=100)UTIL=u/100;renderIrr();renderStress();});});['mfsInv','mfsOpex','mfsSalv','mfsTgt'].forEach(id=>$(id)?.addEventListener('input',()=>{IRR_EX=false;const h=$('mfsIrrEx');if(h)h.hidden=true;}));
  $('mfsGpus')?.addEventListener('input',()=>{const g=Number($('mfsGpus').value);if(IRR_EX&&Number.isInteger(g)&&g>0){GPUS=g;irrExample();$('mfsInv').value=IRR_IN.inv;$('mfsOpex').value=IRR_IN.opex;{const n=$('mfsIrrExN');if(n)n.textContent=g;}readIrr();renderIrr();renderStress();}});
  {const b=$('mfsIrrLoad');if(b)b.onclick=()=>{IRR_EX=false;{const h=$('mfsIrrEx');if(h)h.hidden=true;}const s=V02.irrInput;$('mfsInv').value=s.initial??'';$('mfsOpex').value=s.opex??'';$('mfsSalv').value=s.salvage??0;if(s.target!=null)$('mfsTgt').value=+(s.target*100).toFixed(4);readIrr();renderIrr();renderStress();};}renderIrr();renderStress();document.body.classList.remove('mfs-noscroll');
  if(SIM){$('mfsOverlay').hidden=true;update();renderIrr();renderStress();$('mfsProgMsg').textContent=`완료 · 시나리오 ${SIM.n.toLocaleString()}개 · 시드 ${SEED}`;$('mfsRun').innerHTML='다시 실행 <span aria-hidden="true">↻</span>';}tierRows();termRows();}
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('mfsDrawer')&&!$('mfsDrawer').hidden)drawer(false);});
 // ── 처음 쓰는 사람을 위한 사용 방법 둘러보기: 실제 화면 영역을 비추며 순서대로 설명, 건너뛰기 가능, 한 번 보면 다시 자동으로 뜨지 않음 ──
 const TOUR_KEY='gpuau.contractTour.v1';
 const tourSeen=()=>{try{return localStorage.getItem(TOUR_KEY)==='done';}catch{return false;}};
 const tourDone=()=>{try{localStorage.setItem(TOUR_KEY,'done');}catch{}};
 const TOUR_ART={
  intro:`<svg viewBox="0 0 320 120" class="mft-art" aria-hidden="true"><line x1="10" y1="110" x2="310" y2="110" class="ax"/><path class="band" d="M60 46 L120 40 L180 58 L240 66 L300 70 L300 104 L240 98 L180 92 L120 70 L60 50 Z"/><path class="hist" d="M10 52 L30 48 L45 50 L60 46"/><path class="mid draw" d="M60 46 L90 44 L120 52 L150 74 L180 78 L240 84 L300 86"/><line class="fixed draw2" x1="60" y1="46" x2="300" y2="46"/><text x="250" y="40" class="lab">제안가(고정)</text><text x="230" y="80" class="lab mute">시장 가격</text></svg>`,
  cond:`<svg viewBox="0 0 320 120" class="mft-art" aria-hidden="true"><rect x="20" y="22" width="80" height="30" rx="2" class="chip on"/><text x="60" y="42" class="lab c">B300</text><rect x="120" y="22" width="80" height="30" rx="2" class="chip on"/><text x="160" y="42" class="lab c">3년</text><rect x="220" y="22" width="80" height="30" rx="2" class="chip"/><text x="260" y="42" class="lab c type">$5.51</text><text x="160" y="90" class="lab c mute">모델 · 기간 · 시간당 제안가</text></svg>`,
  drop:`<svg viewBox="0 0 320 120" class="mft-art" aria-hidden="true"><line x1="10" y1="100" x2="310" y2="100" class="ax"/><path class="mid draw" d="M20 40 L120 40 L130 78 L300 80"/><rect x="100" y="16" width="60" height="18" rx="2" class="tag"/><text x="130" y="29" class="lab c w">신모델 출시</text><text x="130" y="113" class="lab c mute">이 시점이 언제쯤일지 고릅니다</text><line x1="130" y1="36" x2="130" y2="100" class="tick"/></svg>`,
  run:`<svg viewBox="0 0 320 120" class="mft-art" aria-hidden="true"><line x1="10" y1="110" x2="310" y2="110" class="ax"/>${[[30,40],[44,38],[58,62],[70,52],[86,70],[96,46],[110,84],[124,58],[140,76],[160,40]].map(([t,y],i)=>`<path class="fan" style="animation-delay:${i*0.12}s" d="M20 44 L${t+20} 44 L${t+40} ${y+10} L300 ${y+14}"/>`).join('')}<line class="fixed" x1="20" y1="44" x2="300" y2="44"/><text x="160" y="24" class="lab c">미래 가격 경로 5,000개</text></svg>`,
  result:`<svg viewBox="0 0 320 120" class="mft-art" aria-hidden="true"><rect x="20" y="40" width="280" height="10" class="bar"/><rect x="20" y="40" width="280" height="10" class="barfill"/><circle cx="250" cy="45" r="7" class="pin"/><text x="250" y="30" class="lab c">예: 유리</text><text x="20" y="70" class="lab mute">불리</text><text x="300" y="70" class="lab mute" text-anchor="end">유리</text><text x="160" y="102" class="lab c">괜찮은가 → 언제 불리해지나 → 오르면 어떻게 손실?</text></svg>`};
 const TOUR=[
  {art:'intro',title:'이 화면은 무엇을 보여주나요?',body:()=>`지금 단가로 ${MODEL} GPU를 3년·5년 <b>고정 계약</b>했을 때, 앞으로의 <b>시장 가격</b>보다 비싸게 받는 건지 싸게 받는 건지 판정합니다. 신모델이 나오면 시장 가격은 내려가지만 계약 단가는 그대로이기 때문입니다.`},
  {sel:'.review-fields .mfc-group:nth-of-type(1), .review-fields .mfc-group:nth-of-type(2), .review-price',art:'cond',title:'① 계약 조건을 넣습니다',body:()=>TOUR_FROM?`GPU 모델, 계약 기간, 시간당 제안가를 정합니다. 제안가 × 수익성 분석에서 고른 <b>${TOUR_FROM}</b>과 계약 기간·GPU 수·가동률이 이미 채워져 있습니다. 다른 단가를 보고 싶으면 바꿔 넣으세요.`:`GPU 모델, 계약 기간, 시간당 제안가를 정합니다. 제안가 칸에는 비교 사업자 시세 중앙값이 미리 들어 있으니, 검토할 단가가 있으면 바꿔 넣으세요.`},
  {sel:'[data-preset]',art:'drop',title:'② 가격이 언제쯤 내릴지 고릅니다',body:()=>`신모델(${SUCCESSOR[MODEL]||'후속 모델'})이 나오면 ${MODEL} 가격이 내려갑니다. 가장 그럴듯한 시점을 3·6·12개월 중에서 고르면, 그보다 빠르거나 늦게 내리는 경우와 계약 기간 내내 안 내리는 경우까지 함께 따져 봅니다.`},
  {sel:'#mfsRun',art:'run',title:'③ 실행하면 미래 가격을 5,000번 그려 봅니다',body:()=>`인하 시점·폭과 매달의 등락을 조금씩 다르게 뽑아 앞으로 ${M}개월 시장 가격 경로를 5,000개 만들고, 각 경로의 평균 시장 가격을 제안가와 비교합니다.`},
  {sel:'.review-baseline',art:'result',title:'④ 결과에서 확인하는 세 가지',body:()=>`<span class="mft-q"><b>① 이 단가로 장기 계약을 맺어도 괜찮은가</b><small>계약 기간 동안 시장 가격이 움직이는 범위와 비교해, 이 단가가 시장보다 높게 유지되는지 봅니다.</small></span><span class="mft-q"><b>② 어떤 상황이 오면 불리해지는가</b><small>예: 신모델 공급이 늦어 가격이 오래 안 내려가는 경우. 이게 걱정되면 단가를 올리거나, 계약 기간을 줄이거나, 중간에 가격을 다시 정하는 조항을 넣을지 판단합니다.</small></span><span class="mft-q"><b>③ 가격이 오르면 손실이 어떻게 생기는가</b><small>시장 가격이 올라도 계약 단가는 그대로라, 같은 GPU를 시장가에 팔았을 때보다 매출이 줄어듭니다. 원가를 넣으면 그때도 수익률(IRR)이 목표를 지키는지, 실제 적자인지 확인할 수 있습니다.</small></span>`}];
 let tourAt=-1,tourEl=null;
 function tourTargets(sel){if(!sel)return [];return [...document.querySelectorAll(sel.split(',').map(x=>'#v-forecast '+x.trim()).join(','))].filter(e=>e.offsetParent);}
 function tourRect(els){if(!els.length)return null;const rs=els.map(e=>e.getBoundingClientRect());const l=Math.min(...rs.map(r=>r.left)),t=Math.min(...rs.map(r=>r.top)),r=Math.max(...rs.map(r=>r.right)),b=Math.max(...rs.map(r=>r.bottom));return {left:l-8,top:t-8,width:r-l+16,height:b-t+16};}
 function tourPlace(){if(!tourEl)return;const st=TOUR[tourAt],spot=tourEl.querySelector('.mft-spot'),card=tourEl.querySelector('.mft-card');
  const rc=tourRect(tourTargets(st.sel));const vw=innerWidth,vh=innerHeight,cw=Math.min(420,vw-24);card.style.width=cw+'px';
  if(!rc){spot.hidden=true;tourEl.classList.add('is-center');card.style.left=(vw-cw)/2+'px';card.style.top=Math.max(24,(vh-card.offsetHeight)/2)+'px';return;}
  tourEl.classList.remove('is-center');spot.hidden=false;Object.assign(spot.style,{left:rc.left+'px',top:rc.top+'px',width:rc.width+'px',height:rc.height+'px'});
  const ch=card.offsetHeight,below=rc.top+rc.height+12,above=rc.top-12-ch;
  card.style.top=(below+ch<vh-12?below:above>12?above:Math.max(12,vh-ch-12))+'px';card.style.left=Math.min(Math.max(12,rc.left),vw-cw-12)+'px';}
 function tourShow(i){tourAt=i;const st=TOUR[i];const els=tourTargets(st.sel);if(els[0])els[0].scrollIntoView({block:'center',behavior:'instant'});
  const card=tourEl.querySelector('.mft-card');card.innerHTML=`<div class="mft-step">${i+1} / ${TOUR.length}</div>${TOUR_ART[st.art]||''}<h3 id="mftTitle">${st.title}</h3><p>${st.body()}</p>
   <div class="mft-actions"><button type="button" class="mft-skip" data-t="skip">건너뛰기</button><span>${i>0?'<button type="button" class="mft-prev" data-t="prev">이전</button>':''}<button type="button" class="mft-next" data-t="next">${i===TOUR.length-1?'시작하기':'다음'}</button></span></div>`;
  card.querySelector('[data-t=next]').focus({preventScroll:true});requestAnimationFrame(tourPlace);}
 function tourClose(){tourDone();TOUR_FROM='';if(tourEl){tourEl.remove();tourEl=null;}removeEventListener('resize',tourPlace);removeEventListener('scroll',tourPlace,true);document.removeEventListener('keydown',tourKey);tourAt=-1;}
 function tourKey(e){if(!tourEl)return;if(e.key==='Escape')tourClose();else if(e.key==='ArrowRight')tourStep(1);else if(e.key==='ArrowLeft')tourStep(-1);}
 function tourStep(d){const n=tourAt+d;if(n<0)return;if(n>=TOUR.length)return tourClose();tourShow(n);}
 function startTour(){if(tourEl||running)return;tourEl=document.createElement('div');tourEl.className='mft';tourEl.setAttribute('role','dialog');tourEl.setAttribute('aria-modal','true');tourEl.setAttribute('aria-labelledby','mftTitle');
  tourEl.innerHTML='<div class="mft-spot" hidden></div><div class="mft-card"></div>';document.body.appendChild(tourEl);
  tourEl.addEventListener('click',e=>{const t=e.target.closest('[data-t]')?.dataset.t;if(t==='skip')tourClose();else if(t==='next')tourStep(1);else if(t==='prev')tourStep(-1);});
  addEventListener('resize',tourPlace);addEventListener('scroll',tourPlace,true);document.addEventListener('keydown',tourKey);tourShow(0);}
 // 이전 단계에서 넘어온 경우(force)는 화면이 늦게 그려져도 놓치지 않도록 보일 때까지 잠깐 기다렸다가 연다(최대 약 5초).
 let tourWait=0;
 let tourForcing=false;
 function maybeTour(){const force=TOUR_FORCE;TOUR_FORCE=false;if(tourForcing&&!force)return;if(!force&&tourSeen())return;clearTimeout(tourWait);tourForcing=force;let tries=force?20:1;
  const attempt=()=>{const v=$('v-forecast');if(v&&v.offsetParent&&!running&&(force||!tourSeen())){tourForcing=false;startTour();return;}if(--tries>0)tourWait=setTimeout(attempt,250);else tourForcing=false;};
  tourWait=setTimeout(attempt,force?250:500);}
 // 수익성 분석에서 넘어온 경우: 처음 보는 화면이라 이미 본 적이 있어도 사용 방법부터 연다
 let TOUR_FORCE=false,TOUR_FROM='';
 // 원가·제안가 화면에서 넘겨받은 조건: 계약 기간(3·5년)과 그 기간의 계약가, GPU 수, 기준 가동률. 다음 render()에서 화면에 반영한다.
 let HANDOFF_NOTE='';
 function apply(h){if(running||!h)return false;const years=Number(h.years),price=Number(h.priceUsd);if(![3,5].includes(years)||!(price>0&&price<1000))return false;
  const id=String(h.model||'').toUpperCase().trim(),known=MODELS[id]?id:null;
  for(const k in RES)delete RES[k];for(const k in TERMCMP)delete TERMCMP[k];resetAcc();SIM=null;
  if(known&&known!==MODEL){useModel(known);setTier('gpuaas');}
  USER_PRICE=price;setTerm(years*12);
  const g=Number(h.gpuCount),u=Number(h.utilization);if(Number.isInteger(g)&&g>0)GPUS=g;if(u>0&&u<=100)UTIL=u/100;HOURS=730*UTIL*GPUS;if(IRR_EX)irrExample();
  HIST.status='idle';HIST.pts=[];
  const src=h.priceSource==='review'?'검토 판매가':`${years}년 계약가`;TOUR_FORCE=true;TOUR_FROM=`${src} ${money(price)}`;
  HANDOFF_NOTE=`제안가 × 수익성 분석에서 ${src} ${money(price)}, ${years}년 계약, GPU ${GPUS.toLocaleString()}장 · 가동률 ${Math.round(UTIL*100)}%를 가져왔습니다.`+(known?'':` ${h.model||''} 모델은 시뮬레이션 대상이 아니라 ${MODEL} 시세로 비교합니다.`)+' 시뮬레이션을 실행해 결과를 확인하세요.';
  return true;}
 window.GpuContractScenario={apply,guide(){TOUR_FORCE=true;},render(){
  calculatorFrame('장기계약 가격 변동 시뮬레이션','계약 기간 중 시장 단가 변동 범위에서 제안가가 어느 수준인지 확인합니다.');
  setTerm(M);mount();histNote();if(HANDOFF_NOTE){const el=$('mfsProgMsg');if(el)el.textContent=HANDOFF_NOTE;HANDOFF_NOTE='';}loadHistory();if(window.GpuFx&&!FX)GpuFx.fetchLatestFx().then(d=>{FX=d;krwRefresh();if(SIM)update();});
  maybeTour();
 }};
})();
