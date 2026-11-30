/* 장기 계약 제안가 vs 향후 시장 단가 (몬테카를로). 시장 단가 경로는 Spring /api/v1/contract-price-scenarios에서 묶음으로 받아 화면에서 집계한다. */
(() => {
 const $=id=>document.getElementById(id);
 let BASE=5.51,CONTRACT=5.51,M=36,YR=3,GPUS=64,UTIL=0.75,HOURS=730*UTIL*GPUS,USER_PRICE=null; const F60=6.50/7.45;
 const SIZES=[0.35,0.42,0.49],TIMES=[3,6,12];
 let T=6,S=0.42;
  const esc2=v=>String(v).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
 const pad=n=>String(n).padStart(2,'0');
 const now=new Date(new Date().toLocaleString('en-US',{timeZone:'Asia/Seoul'}));
 const ym=o=>{const n=now.getFullYear()*12+now.getMonth()+o;return `${Math.floor(n/12)}.${pad(n%12+1)}`;};
 const today=`${now.getFullYear()}.${pad(now.getMonth()+1)}.${pad(now.getDate())}`;
 const money=v=>`$${v.toFixed(2)}`, mil=v=>`${v<0?'−':''}$${(Math.abs(v)/1e6).toFixed(2)}M`, pct=v=>`${Math.round(v*100)}%`;
 const kept=(t,s)=>{let g=0;for(let m=1;m<=M;m++)g+=(CONTRACT-(m<=t?BASE:BASE*(1-s)))*HOURS;return g;};
 // 사업자 체급별 B300 장기 예약가 (GetDeploying 등 공개 가격, 2026-11-28~30 확인)
 // 약정 기간 환산 계수(→36개월): 같은 사업자가 기간별로 공개한 가격 비율. 60·48개월은 STN(베라루빈 36/48/60), 24·12개월은 Avian(B300 12/24/36)
 const TERM={12:4.65/5.45,24:4.65/5.05,36:1,48:7.45/7.00,60:7.45/6.50};
 const P=(name,price,term,note)=>[name,+(price*TERM[term]).toFixed(2),`${term===36?'36개월':`${term}개월 $${price.toFixed(2)} → 36개월 환산`}${note?' · '+note:''}`,price,term,note];
 const TIERS=[
  {id:'gpuaas',name:'GPUaaS',desc:'GPU 전문 클라우드 · 우리 체급',pts:[P('Latitude.sh',5.60,12,'베어메탈'),P('TheAI',5.35,36,'베어메탈 8장 노드'),P('STN',4.95,60,'전용 프라이빗 클라우드'),P('Verda',9.39,24,'GPU 클라우드')]},
  {id:'hyper',name:'하이퍼스케일러',desc:'종합 클라우드',pts:[P('AWS',7.69,36,'p6-b300')]},
  {id:'general',name:'범용 클라우드',desc:'일반 클라우드의 GPU 상품',pts:[P('Civo',5.49,36),P('UpCloud',5.83,36,'전용 클러스터')]},
  {id:'infer',name:'추론 API 업체',desc:'모델 API + GPU 임대',pts:[P('Runware',3.66,48),P('Avian',4.65,36)]}];
 const med=a=>{const v=a.map(x=>x[1]).sort((x,y)=>x-y),m=v.length>>1;return v.length%2?v[m]:(v[m-1]+v[m])/2;};
 let TIER='gpuaas',NOW=TIERS[0].pts;const RES={};
 const tierOf=id=>TIERS.find(t=>t.id===id);
 const termPts=pts=>M===60?pts.map(([n,v,d,op,ot,note])=>[n,ot===60?op:+(v*F60).toFixed(2),`${ot===60?'60개월':`${ot}개월 $${op.toFixed(2)} → 60개월 환산`}${note?' · '+note:''}`]):pts;
 function setTier(id){TIER=id;const t=tierOf(id);NOW=termPts(t.pts);BASE=med(NOW);CONTRACT=USER_PRICE??med(termPts(TIERS[0].pts));}
 function setTerm(m){M=m;YR=m/12;HLO=m===60?-4e6:-2e6;HHI=m===60?7e6:4e6;HW=(HHI-HLO)/HB;setTier(TIER);}
 // ── 몬테카를로: 경로마다 인하 시점·폭, 인하 전 상승, 기간 내 인하 없음을 뽑는다(BE). 월별 등락은 과거 변화율(평균 제거)의 블록 재추출 × VOL ──
 let N=5000,SEED=20261129,TIME_TRI=[2,6,18],SIZE_TRI=[0.35,0.42,0.49],P_UP=0.5,UP_TRI=[0.05,0.12,0.25],P_NONE=0.15;
 const N_CMP=2000,VOL=0.5,API='/api/v1/contract-price-scenarios';
 const q=(arr,p)=>{const a=[...arr].sort((x,y)=>x-y),i=(a.length-1)*p,lo=Math.floor(i);return a[lo]+(a[Math.min(lo+1,a.length-1)]-a[lo])*(i-lo);};
 const ACC={paths:[],gains:[],times:[]};
 async function fetchChunk(n,seed){
  let response;
  const body={basePrice:+BASE.toFixed(4),termMonths:M,nPaths:n,seed,dropMonthTri:TIME_TRI,dropSizeTri:SIZE_TRI,riseProbability:P_UP,riseSizeTri:UP_TRI,noDropProbability:P_NONE,volatilityScale:VOL};
  try{response=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});}
  catch{throw Error('Spring 서버에 연결하지 못했습니다. 연결을 확인한 뒤 다시 실행하세요.');}
  if(response.status===403||response.status===404)throw Error('현재 Spring 서버에서 시장 단가 시나리오 API를 사용할 수 없습니다.');
  if(response.status===429)throw Error('다른 시뮬레이션이 계산 중입니다. 잠시 후 다시 실행하세요.');
  const envelope=await response.json().catch(()=>null);
  if(!response.ok||!envelope?.isSuccess||!envelope.result){const reasons=(envelope?.errors||[]).map(e=>e.reason).filter(Boolean);throw Error(reasons.length?[...new Set(reasons)].join(' · '):(envelope?.message||'계산에 실패했습니다. 입력값을 확인하세요.'));}
  return envelope.result;
 }
 function absorb(paths){for(const p of paths){const pr=p.prices;let g=0;for(let m=1;m<=M;m++)g+=(CONTRACT-pr[m])*HOURS;ACC.paths.push(pr);ACC.gains.push(g);ACC.times.push(p.dropMonth??99);}}
 const resetAcc=()=>{ACC.paths=[];ACC.gains=[];ACC.times=[];};
 const chunkPlan=n=>{const plan=[];let left=n;for(let i=0;i<5&&left>0;i++){const k=Math.min(100,left);plan.push(k);left-=k;}while(left>0){const k=Math.min(500,left);plan.push(Math.max(k,100));left-=k;}return plan;};
 function stats(){const n=ACC.gains.length;if(!n)return null;const band=k=>[...Array(M+1).keys()].map(m=>q(ACC.paths.map(p=>p[m]),k));
  const mean=(p,a,b)=>{let x=0;for(let m=a;m<=b;m++)x+=p[m];return x/(b-a+1);};const avg=ACC.paths.map(p=>mean(p,1,M));const pos=avg.filter(v=>v<CONTRACT).length/n;
  const years=[...Array(YR).keys()].map(y=>{const w=ACC.paths.map(p=>mean(p,y*12+1,y*12+12));return {y:y+1,p10:q(w,.1),p50:q(w,.5),p90:q(w,.9),pos:w.filter(v=>v<CONTRACT).length/n};});
  return {n,avg10:q(avg,.1),avg50:q(avg,.5),avg90:q(avg,.9),pos,years,p10:band(.1),p50:band(.5),p90:band(.9),win:ACC.gains.filter(g=>g>0).length/n,g10:q(ACC.gains,.1),g50:q(ACC.gains,.5),g90:q(ACC.gains,.9),t50:(a=>a.length?q(a,.5):M)(ACC.times.filter(x=>x<99))};}
 let SIM=null,running=false,FX=null;
 const rank=p=>{const k=Math.round(p*100);return k>=50?`상위 ${Math.max(1,100-k)}%`:`하위 ${Math.max(1,k)}%`;};
 const fxRate=()=>window.GpuFx?GpuFx.appliedRate(FX,null).rate:null;
 const eok=usd=>{const r=fxRate();if(r==null)return null;const v=usd*r;const sg=v<0?'−':'',a=Math.abs(v);return a>=1e8?`약 ${sg}${(a/1e8).toFixed(1)}억 원`:`약 ${sg}${Math.round(a/1e4).toLocaleString('ko-KR')}만 원`;};
 function fxNote(){if(!FX)return '원화 환산 · 환율 조회 중';if(fxRate()==null)return FX.status==='failed'?'원화 환산 불가 · 환율 조회 실패':'원화 환산 대기 · 저장된 환율이 없습니다';const r=FX.rate;return `원화 환산 ${r.rate.toLocaleString('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2})}원/USD · ${r.source_name||'한국수출입은행'} ${r.reference_date} 고시${FX.stale?' · 최신 환율이 아닐 수 있습니다':''}`;}
 function krwRefresh(){if(!SIM){const n=$('mfsFxNote');if(n)n.textContent=fxNote();return;}[['mfsK10','g10'],['mfsK50','g50'],['mfsK90','g90']].forEach(([id,k])=>{const el=$(id);if(el)el.textContent=eok(SIM[k])||'원화 환산 대기';});const n=$('mfsFxNote');if(n)n.textContent=fxNote();}
 let HLO=-2e6,HHI=4e6,HB=30,HW=(HHI-HLO)/HB;
 let charts=[];

 function page(){
  return `<div class="mfc mfs">
  <div class="mf-heading mfc-heading"><div><h2>베라루빈 온디맨드 전, B300 장기 고정가 검토 (3년 · 5년)</h2><p>베라루빈을 바로 살 수 있게 되면 B300 가격이 한 번에 내려갑니다. 제안가가 향후 시장 단가 대비 어느 수준인지 확인합니다</p></div><button type="button" class="mf-method-link">어떻게 계산하나요? ↓</button></div>
  <div class="mf-layout"><div class="mf-main mfc-main">
   <section class="mfs-now">
    <div class="mfs-now-head"><span class="mf-eyebrow">지금 시장 상황</span><b class="mfs-badge">계약 체결에 유리한 구간</b><small>GetDeploying 집계 · 2026-11-28</small></div>
    <div class="mfs-signal">
     <div><span>B300 3년 예약가</span><strong>$4.65~7.69</strong><em>시간당 · Avian ~ AWS</em></div>
     <div><span>베라루빈 3년 예약가</span><strong>$7.45~7.67</strong><em>시간당 · STN · Runware (선주문)</em></div>
     <div><span>성능당 가격 (같은 사업자·약정)</span><strong>B300 1.5~2배</strong><em>베라루빈이 35~49% 저렴</em></div>
     <div><span>베라루빈 온디맨드</span><strong>0<small>개</small></strong><em>15개 상품 중 선주문·대기 12개</em></div>
    </div>
    <p class="mfc-table-foot">시간당으로는 베라루빈이 비싸지만, 같은 연산량 기준으로는 B300이 더 비쌉니다. 베라루빈은 아직 선주문·대기 상태라 바로 쓸 수 없어 수요가 B300에 몰리고 있습니다(B300 온디맨드 중앙값 최근 90일 +20%). 베라루빈 온디맨드 재고가 풀리면 B300은 성능당 가격 차이만큼 내려가야 팔립니다.</p>
   </section>
   <section class="mf-insights mfs-pos">
    <div class="mf-insight-heading"><div><span class="mf-eyebrow">제안가 vs 향후 시장 단가</span><h3 id="mfsPosTitle">실행하면 ${YR}년 제안가 ${money(CONTRACT)}가 향후 ${M}개월 시장 단가 기준 어느 수준인지 보여줍니다</h3></div></div>
    <p class="mf-insight-copy" id="mfsPosCopy">시장 단가는 ${esc2(tierOf(TIER).name)} 체급 ${NOW.length}곳의 ${YR}년 예약가에서 출발한 모의 경로 ${N.toLocaleString()}개의 월별 단가입니다.</p>
    <div class="mfs-posbar" id="mfsPosBar" hidden><div class="mfs-posbar-track"><span class="mfs-pb-band"></span><span class="mfs-pb-mid"></span><span class="mfs-pb-me"></span></div><div class="mfs-posbar-scale"><span id="mfsPosLo">하위 10% —</span><span id="mfsPosMid">중앙값 —</span><span id="mfsPosHi">상위 10% —</span></div></div>
    <div class="mfs-years" id="mfsYears">${[...Array(YR).keys()].map(y=>`<div><span>${y+1}년차 <small>${ym(y*12+1)}~${ym(y*12+12)}</small></span><strong>—</strong><em>—</em><small>시장 단가 하위 10%~상위 10% · 중앙값</small></div>`).join('')}</div>
   </section>
   <section class="mf-chart-panel">
    <div class="mf-chart-heading"><div><span class="mf-eyebrow">B300 · ${GPUS}장 · ${YR}년 제안가 ${money(CONTRACT)} · 경로 ${N.toLocaleString()}개</span><h3>B300 ${YR}년 예약가 시장 단가 범위와 제안가</h3></div><span class="mf-unit">USD / GPU·시간</span></div>
    <div class="mf-chart-tools"><div class="mf-legend"><span class="history">현재 ${esc2(tierOf(TIER).name)} 장기 예약가 (${NOW.length}곳)</span><span class="median">시장가 중앙값</span><span class="range">모의 경로 중앙 80% 범위</span><span class="contract">제안가</span></div></div>
    <div class="mfs-tiers" role="tablist" aria-label="비교 체급">${TIERS.map(t=>`<button type="button" role="tab" data-tier="${t.id}" aria-selected="${t.id===TIER}"><b>${t.name}</b><small>${t.desc} · ${t.pts.length}곳</small></button>`).join('')}</div>
    <ul class="mfs-peers">${NOW.map(([n,v,d])=>`<li><b>${n}</b> ${money(v)} <small>${d}</small></li>`).join('')}${NOW.length<2?'<li class="warn">사례가 1곳뿐이라 이 체급의 기준가는 참고용입니다.</li>':''}${TIER==='gpuaas'?'<li class="warn">Deep Infra(3년 $2.99)는 고객이 GPU를 직접 소유하는 구조라 하드웨어 비용이 빠져 있어 제외했습니다.</li>':''}</ul>
    <div class="mf-canvas-wrap"><canvas id="mfsMain"></canvas><div class="mf-chart-overlay mfs-overlay" id="mfsOverlay"><strong>시뮬레이션을 실행해 보세요</strong><span>경로를 하나씩 만들면서 범위가 쌓이는 과정을 보여줍니다.</span></div></div>
    <div class="mfs-prog" id="mfsProg"><div class="mfs-bar"><i id="mfsBar"></i></div><div class="mfs-prog-text"><b id="mfsProgN">0 / ${N.toLocaleString()}</b><span id="mfsProgMsg">아직 실행 전입니다</span></div></div>
    <p class="mfc-chart-foot">경로마다 인하 시점(${TIME_TRI[0]}~${TIME_TRI[2]}개월 뒤)·인하 폭(${pct(SIZE_TRI[0])}~${pct(SIZE_TRI[2])})을 뽑고, ${pct(P_UP)} 확률로 인하 전에 먼저 오르며(최대 +${pct(UP_TRI[2])}), ${pct(P_NONE)} 확률로 계약 기간(${YR}년) 안에 내려가지 않습니다. 그래서 범위 띠가 위로도 넓어지고, 중앙값 선은 계단 대신 완만하게 움직입니다.</p>
   </section>
   <section class="mf-insights">
    <div class="mf-insight-heading"><div><span class="mf-eyebrow">참고 · 시장가 판매 대비 매출 효과</span><h3 id="mfsSumTitle">실행하면 고정가 계약이 시장가 판매보다 유리한 경로의 비율을 보여줍니다</h3></div><button type="button" id="mfsCsv">경로별 결과 CSV ↓</button></div>
    <p class="mf-insight-copy" id="mfsSumCopy">경로가 쌓일수록 아래 값이 자리를 잡습니다.</p>
    <div class="mf-horizons">${[['하위 10%','P10','mfsG10'],['중앙값','P50','mfsG50'],['상위 10%','P90','mfsG90']].map(([l,k,id],i)=>`<div><span>${l}<small>${k}</small></span><strong id="${id}"${i===1?' class="is-pick"':''}>—</strong><em class="mfs-krw" id="${id.replace('G','K')}">—</em><small>고정가 계약 효과 · ${M}개월 누적</small></div>`).join('')}</div>
    <p class="mfs-fx" id="mfsFxNote">원화 환산 · 환율 조회 중</p>
   </section>
   <section class="mfc-table">
    <div class="mfc-table-heading"><h3>계약 기간 비교 · 3년 vs 5년</h3><small>GPUaaS 체급 · 같은 B300 가격 인하 가정 · 기간마다 따로 시뮬레이션</small></div>
    <div class="mf-table-wrap"><table><thead><tr><th>계약 기간</th><th>제안가 (체급 시세)</th><th>시장 단가 대비</th><th>계약 효과 중앙값</th><th>연평균</th><th>하위 10%</th><th>시장가 판매보다 매출이 많은 경로</th></tr></thead><tbody id="mfsTermRows">
    ${[36,60].map(m=>{const r=TERMCMP[m];return `<tr data-term="${m}"${m===M?' class="is-selected"':''}><td><b>${m/12}년</b> <small>${m}개월 · ${ym(m)} 만료</small></td><td>${r?money(r.c):'—'}</td><td>${r?rank(r.pos):'—'}</td><td>${r?mil(r.g50):'—'}</td><td>${r?mil(r.g50/(m/12)):'—'}</td><td>${r?mil(r.g10):'—'}</td><td>${r?pct(r.win):'—'}</td></tr>`;}).join('')}
    </tbody></table></div>
    <p class="mfc-table-foot">5년 제안가는 사업자들의 36개월 가격을 60개월 할인율(STN 공개 가격 비율, 약 13% 낮음)로 환산한 체급 시세 중앙값입니다. 5년 계약은 우리 AI 팩토리(2027년 가동 예정)에서 베라루빈을 제공할 수 있게 된 뒤에도 고객이 B300에 묶여 있는 기간이 깁니다.</p>
   </section>
   <section class="mfc-table">
    <div class="mfc-table-heading"><h3>체급별 비교</h3><small>같은 제안가 ${money(CONTRACT)} · 같은 베라루빈 가정 · 체급마다 따로 시뮬레이션</small></div>
    <div class="mf-table-wrap"><table><thead><tr><th>체급</th><th>사례</th><th>시세 중앙값</th><th>제안가 − 시세</th><th>시장 단가 대비</th><th>계약 효과 중앙값</th><th>시장가 판매보다 매출이 많은 경로</th></tr></thead><tbody id="mfsTierRows">
    ${TIERS.map(t=>{const b=med(termPts(t.pts)),r=RES[t.id];return `<tr data-tier="${t.id}"${t.id===TIER?' class="is-selected"':''}><td><b>${t.name}</b> <small>${t.desc}</small></td><td>${t.pts.length}곳</td><td>${money(b)}</td><td>${CONTRACT-b>=0?'+':'−'}${money(Math.abs(CONTRACT-b))}</td><td>${r?rank(r.SIM.pos):'—'}</td><td>${r?mil(r.SIM.g50):'—'}</td><td>${r?pct(r.SIM.win):'—'}</td></tr>`;}).join('')}
    </tbody></table></div>
    <p class="mfc-table-foot">하이퍼스케일러처럼 시세가 제안가보다 높은 체급과 비교하면, 계단이 오기 전까지는 계약 때문에 덜 받는 달이 생깁니다. 체급을 누르면 그래프와 결과 요약이 그 체급 기준으로 바뀝니다.</p>
   </section>
   <section class="mfc-table">
    <div class="mfc-table-heading"><h3>고정가 계약 효과 분포</h3><small>경로 ${N.toLocaleString()}개 · 0보다 크면 시장가 판매 대비 매출 증가</small></div>
    <div class="mf-canvas-wrap mfs-hist"><canvas id="mfsHist"></canvas></div>
   </section>
   <section class="mfc-table">
    <div class="mfc-table-heading"><h3>가정별 민감도 · 제안가 vs 시장 평균 단가</h3><small>시점과 폭을 하나로 고정했을 때 ${M}개월 평균 시장 단가 대비 제안가 · 월별 등락 제외</small></div>
    <div class="mf-table-wrap"><table><thead><tr><th>베라루빈 온디맨드 시점</th>${SIZES.map(s=>`<th>B300 ${pct(s)} 하락</th>`).join('')}</tr></thead><tbody>
    ${TIMES.map(t=>`<tr${t===T?' class="is-selected"':''}><td><b>${t}개월 뒤</b> <small>${ym(t)}</small></td>${SIZES.map(s=>{const av=(Math.min(t,M)*BASE+Math.max(0,M-t)*BASE*(1-s))/M,d=CONTRACT/av-1;return `<td class="${t===T&&s===S?'mfs-cell-pick':''}"><b>${d>=0?'+':'−'}${Math.abs(Math.round(d*100))}%</b> <small>시장 평균 ${money(av)} · 효과 ${mil(kept(t,s))}</small></td>`;}).join('')}</tr>`).join('')}
    </tbody></table></div>
    <p class="mfc-table-foot">고정가 계약 효과 = 계약 기간 동안 (제안가 − 시장가) × 과금 시간 × ${GPUS}장의 누적(할인 전). 같은 물량을 매달 시장가로 판매했을 때 대비 매출 차이입니다. +는 제안가가 그 가정의 시장 평균 단가보다 높다는 뜻(시장보다 비싸게 받음)입니다. 행마다 차이가 열마다 차이보다 크면 인하 시점이 결과를 더 크게 좌우한다는 뜻입니다. 고객이 이 제안가로 ${YR}년 고정에 동의할지는 별도로 검토해야 합니다.</p>
   </section>
   <section class="mfc-table">
    <div class="mfc-table-heading"><h3>하락 폭 근거: 성능당 가격 비교</h3><small>같은 사업자 · 같은 약정 · FP4 dense 성능 기준</small></div>
    <div class="mf-table-wrap"><table><thead><tr><th>사업자 · 약정</th><th>B300 시간당</th><th>베라루빈 시간당</th><th>시간당 차이</th><th>B300 성능당</th><th>베라루빈 성능당</th><th>성능당 차이</th></tr></thead><tbody>
     <tr><td><b>Runware</b> <small>48개월</small></td><td>$3.66</td><td>$6.15</td><td>+68%</td><td>$0.27</td><td>$0.18</td><td><b class="mfs-down">−35%</b></td></tr>
     <tr><td><b>STN</b> <small>60개월</small></td><td>$4.95</td><td>$6.50</td><td>+31%</td><td>$0.37</td><td>$0.19</td><td><b class="mfs-down">−49%</b></td></tr>
    </tbody></table></div>
    <p class="mfc-table-foot">성능당 = 시간당 가격 ÷ GPU 1장의 FP4 dense PFLOPS (B300 13.5 · 베라루빈 35, NVIDIA 공개 사양). 연산 성능은 실제 처리량과 다를 수 있고, 베라루빈 가격은 선주문 가격입니다.</p>
   </section>
   <section class="mfc-table">
    <div class="mfc-table-heading"><h3>세대교체 때 구모델 가격은 어떻게 움직였나</h3><small>가로: 신모델을 바로 살 수 있게 된 뒤 개월 · 세로: 그 시점 가격 대비 변동률</small></div>
    <div class="mf-canvas-wrap mfs-event"><canvas id="mfsEvent"></canvas></div>
    <div class="mfs-cases">
     <div><b>참고 사례 · H100 (B200 출시 후)</b><span>AWS는 B200 인스턴스 출시(2025.05.15) 후 2025.06.01부터 H100(P5) 온디맨드 가격을 최대 44% 인하</span><small>근거: AWS 공식 공지 · 성능당 범위(35~49%) 안에 있음</small></div>
     <div><b>B300 (베라루빈 온디맨드 후)</b><span>성능당 가격 차이 35~49%를 하락 폭 범위로 사용합니다. 중간값은 42%입니다.</span><small>베라루빈 상품이 늘어나면 범위를 다시 계산합니다</small></div>
    </div>
   </section>
   <section class="mfc-table">
    <div class="mfc-table-heading"><h3>베라루빈 판매 단계</h3><small>GetDeploying 집계 · 10개 사업자 15개 상품 · 2026-11-28</small></div>
    <div class="mfs-signal mfs-stage">
     <div><span>온디맨드</span><strong>0<small>개</small></strong><em>바로 사용 가능</em></div>
     <div><span>재고 있음 (맞춤 계약)</span><strong>1<small>개</small></strong><em>GPUaaS</em></div>
     <div><span>선주문</span><strong>10<small>개</small></strong><em>STN · Runware · Impossible Cloud 등</em></div>
     <div><span>대기 · 미표기</span><strong>4<small>개</small></strong><em>Bentaus · CUDO · Hyperstack · Crusoe</em></div>
    </div>
    <p class="mfc-table-foot">온디맨드 상품이 처음 잡히는 날이 계단의 기준점(0개월)입니다. 매주 단계별 상품 수를 기록해, 선주문이 온디맨드로 넘어가는 속도를 확인합니다. 팀 카탈로그는 현재 수집 사업자가 2곳이라 베라루빈이 잡히지 않습니다.</p>
   </section>
   <section class="mf-method">
    <div class="mf-method-heading"><h3>어떻게 계산하나요?</h3><p>지금 시세에서 출발한 ${YR}년 경로 ${N.toLocaleString()}개를 만들고, 경로마다 계약했을 때와 안 했을 때의 매출을 비교합니다.</p></div>
    <ol class="mf-logic-steps">
     <li><span class="mf-logic-number">01</span><div><h4>월별 등락 만들기</h4><p>과거 월별 변화율(평균 제거)을 무작위로 다시 뽑아 매달 조금씩 흔들리게 합니다.</p></div></li>
     <li><span class="mf-logic-number">02</span><div><h4>오를지·내릴지 뽑기</h4><p>경로마다 인하 전 상승 여부(${pct(P_UP)})와 계약 기간 내 인하 없음(${pct(P_NONE)})을 뽑고, 인하가 있으면 시점을 ${TIME_TRI[0]}~${TIME_TRI[2]}개월 사이에서 뽑습니다.</p></div></li>
     <li><span class="mf-logic-number">03</span><div><h4>하락 폭 뽑기</h4><p>성능당 가격 차이(${pct(SIZE_TRI[0])}~${pct(SIZE_TRI[2])})에서 경로마다 하락 폭을 뽑아 계단 이후 가격에 적용합니다.</p></div></li>
     <li><span class="mf-logic-number">04</span><div><h4>계약과 비교</h4><p>경로마다 ${M}개월 동안 (제안가 − 시장가) × 과금 시간을 더하고, 경로 전체의 분포를 봅니다.</p></div></li>
    </ol>
   </section>
  </div>
  <aside class="mf-sidebar">
   <div class="mf-side-title"><span class="mf-eyebrow">CONTRACT REVIEW</span><h3>계약 조건</h3></div>
   <div class="mfc-controls">
    <label class="mf-model-picker">GPU 모델<select><option>B300 (서버 표본 이력)</option></select><small>비교할 신모델: Vera Rubin NVL72</small></label>
    <fieldset class="mfc-group"><legend>계약 기간</legend><div class="mfc-seg">${[36,60].map(m=>`<button type="button" data-term="${m}" aria-pressed="${m===M}">${m/12}년</button>`).join('')}</div></fieldset>
    <dl class="mf-dataset-facts"><div><dt>${esc2(tierOf(TIER).name)} 시세</dt><dd>${money(BASE)} <small>중앙값</small></dd></div><div><dt>기준</dt><dd>사업자 ${NOW.length}곳 · 2026-11-28</dd></div></dl>
    <div class="mfc-fields">
     <label>${YR}년 제안가 (USD / GPU·시간)<input id="mfsPrice" inputmode="decimal" value="${CONTRACT.toFixed(2)}"><small>기본값은 GPUaaS 체급 시세 중앙값입니다. 체급을 바꿔도 제안가는 그대로 두고 비교합니다.</small></label>
     <div class="mfc-pair"><label>수량 (장)<input id="mfsGpus" type="number" min="1" step="1" value="${GPUS}"></label><label>가동률 (%)<input id="mfsUtil" type="number" min="1" max="100" step="any" value="${Math.round(UTIL*100)}"></label></div>
    </div>
    <details class="mf-settings" open><summary>B300 가격 인하 가정 <span>베라루빈 영향</span></summary><div class="mfc-fields mfs-tri">
     <span class="mfs-lab"><b>① 언제 내려가나</b> · 지금부터 몇 개월 뒤</span>
     <small class="mfs-help">베라루빈을 바로 빌릴 수 있게(온디맨드) 되는 시점입니다. 이때 B300 가격이 한 번에 내려간다고 봅니다.</small>
     <div class="mfs-tri3"><label>빠르면<input id="mfsT0" type="number" value="${TIME_TRI[0]}"></label><label>가장 유력<input id="mfsT1" type="number" value="${TIME_TRI[1]}"></label><label>늦으면<input id="mfsT2" type="number" value="${TIME_TRI[2]}"></label></div>
     <span class="mfs-lab"><b>② 얼마나 내려가나</b> · 지금 가격 대비 %</span>
     <small class="mfs-help">B300 장기 예약가가 한 번에 내려가는 폭입니다. 같은 성능 기준으로 베라루빈이 B300보다 35~49% 싸서(Runware·STN 비교) 이 범위를 씁니다.</small>
     <div class="mfs-tri3"><label>작으면<input id="mfsS0" type="number" value="${Math.round(SIZE_TRI[0]*100)}"></label><label>가장 유력<input id="mfsS1" type="number" value="${Math.round(SIZE_TRI[1]*100)}"></label><label>크면<input id="mfsS2" type="number" value="${Math.round(SIZE_TRI[2]*100)}"></label></div>
     <span class="mfs-lab"><b>③ 그 전에 먼저 오르나</b> · 확률과 상승 폭</span>
     <small class="mfs-help">베라루빈을 못 구한 수요가 B300에 몰리면 인하 전까지 가격이 먼저 오릅니다(최근 90일 B300 온디맨드 +20%). 오른 가격은 인하 시점까지 유지됩니다.</small>
     <div class="mfs-tri3"><label>오를 확률 %<input id="mfsUpP" type="number" value="${Math.round(P_UP*100)}"></label><label>상승 폭 %<input id="mfsUpM" type="number" value="${Math.round(UP_TRI[1]*100)}"></label><label>최대 상승 %<input id="mfsUpX" type="number" value="${Math.round(UP_TRI[2]*100)}"></label></div>
     <span class="mfs-lab"><b>④ 계약 기간 안에 안 내려갈 확률</b></span>
     <small class="mfs-help">베라루빈 공급이 늦어지거나 수요가 계속 많아서, 계약 기간 내내 B300 가격이 버티는 경우입니다. 5년 계약은 기간이 길어 같은 확률이라도 그 사이 인하가 올 가능성이 더 크다고 볼 수도 있습니다.</small>
     <div class="mfs-tri3"><label>확률 %<input id="mfsNone" type="number" value="${Math.round(P_NONE*100)}"></label></div>
     <small class="mfs-help">③·④의 기본값은 근거가 있는 값이 아니라 시작값입니다. 팀 판단에 맞게 바꿔서 돌려 보세요.</small>
     <small class="mfs-help mfs-help-box">시뮬레이션은 경로마다 ①~④를 이 범위와 확률대로 하나씩 뽑습니다. '가장 유력' 값 근처가 가장 자주 뽑히고, 빠르면·늦으면 쪽은 드물게 뽑힙니다.</small>
    </div></details>
    <details class="mf-settings"><summary>세부 설정 <span>${N.toLocaleString()}개 경로</span></summary><div class="mf-setting-fields"><label>계산할 경로 수<select id="mfsPaths">${[1000,2000,5000].map(n=>`<option value="${n}"${n===N?' selected':''}>${n.toLocaleString()}개</option>`).join('')}</select></label><label>재현용 난수 시드<input id="mfsSeed" type="number" min="0" step="1" value="${SEED}"></label></div></details>
    <button type="button" class="mfc-run" id="mfsRun">시뮬레이션 실행 <span aria-hidden="true">→</span></button>
    <p class="mf-run-help">경로 ${N.toLocaleString()}개를 만들어 계약 여부를 비교합니다.</p>
   </div>
  </aside></div></div>`;
 }
 function draw(){
  charts.forEach(c=>c.destroy());charts=[];
  const offs=[...Array(M+1).keys()],split=0;
  const labels=offs.map(o=>o===0?today:ym(o));
  const step=s=>offs.map(o=>o<=T?BASE:BASE*(1-s));
  const divider={id:'d',beforeDatasetsDraw(ch){const {ctx,chartArea:a,scales}=ch;const xs=SIM?scales.x.getPixelForValue(Math.round(SIM.t50)):null;ctx.save();ctx.fillStyle='rgba(245,247,250,.6)';ctx.fillRect(a.left,a.top,a.right-a.left,a.bottom-a.top);if(SIM&&SIM.n===N){ctx.setLineDash([4,4]);ctx.strokeStyle='#adb5c0';ctx.beginPath();ctx.moveTo(xs,a.top);ctx.lineTo(xs,a.bottom);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#be1035';ctx.font='11px sans-serif';ctx.fillText(`베라루빈 온디맨드 시점 중앙값 ${ym(Math.round(SIM.t50))}`,xs+8,a.top+16);}ctx.font='11px sans-serif';const x0=scales.x.getPixelForValue(0);ctx.strokeStyle='#66788d';ctx.lineWidth=2;ctx.beginPath();const sv=[...NOW].sort((p,q)=>q[1]-p[1]);ctx.moveTo(x0,scales.y.getPixelForValue(sv[0][1]));ctx.lineTo(x0,scales.y.getPixelForValue(sv[sv.length-1][1]));ctx.stroke();ctx.fillStyle='#596577';let last=-1e9;sv.forEach(([n,v])=>{let y=scales.y.getPixelForValue(v)+4;if(y-last<15)y=last+15;last=y;ctx.fillText(`${n} ${money(v)}`,x0+10,y);});ctx.restore();}};
  const ticks=new Map([[0,'오늘'],[12,'1년 뒤'],[24,'2년 뒤'],[36,'3년 뒤'],[48,'4년 뒤'],[60,'5년 뒤']]);
  const E=offs.map(()=>null);
  charts.push(new Chart($('mfsMain'),{type:'line',data:{labels,datasets:[
   {label:'최저 (P10)',data:E.slice(),borderWidth:0,pointRadius:0,fill:false},
   {label:'최고 (P90)',data:E.slice(),borderWidth:0,pointRadius:0,backgroundColor:'rgba(234,0,44,.10)',fill:'-1'},
   {label:'중앙값 (P50)',data:E.slice(),borderColor:'#ea002c',borderWidth:2.6,pointRadius:0,pointHoverRadius:5},
   ...NOW.map(([n,v])=>({label:`${n} ${YR}년 예약가`,data:offs.map(o=>o===0?v:null),borderColor:'#66788d',backgroundColor:'#66788d',pointRadius:4,showLine:false})),
   {label:'제안가',data:offs.map(()=>CONTRACT),borderColor:'#262d38',borderWidth:1.6,borderDash:[6,4],pointRadius:0}]},plugins:[divider],
   options:{responsive:true,maintainAspectRatio:false,animation:false,interaction:{mode:'index',intersect:false},elements:{line:{tension:0}},plugins:{legend:{display:false},tooltip:{
     filter:it=>it.raw!=null&&!(it.dataIndex===0&&it.datasetIndex<3)&&!(it.dataIndex>0&&it.datasetIndex>=3&&it.datasetIndex<3+NOW.length),
     itemSort:(a,b)=>{const o=i=>i===1?0:i===2?1:i===0?2:i===3+NOW.length?9:3+(NOW.length-(i-3));return o(a.datasetIndex)-o(b.datasetIndex);},
     callbacks:{title:it=>it.length?`${labels[it[0].dataIndex]} · ${it[0].dataIndex===0?'계약 시점 (오늘)':`${it[0].dataIndex}개월 뒤`}`:'',
      label:c=>`${c.dataset.label}: ${money(c.raw)}`,
      footer:it=>{const i=it[0]?.dataIndex;if(!SIM||!i)return i===0?[`${tierOf(TIER).name} 사업자의 현재 장기 예약가입니다.`]:'';const d=CONTRACT-SIM.p50[i];return [`제안가와 차이 (중앙값 기준): ${d>=0?'제안가가 ':'시장가가 '}${money(Math.abs(d))} 높음`, d>=0?'이 달은 제안가가 시장가보다 높아 매출이 증가합니다.':'이 달은 제안가가 시장가보다 낮아 매출이 감소합니다.'];}}}},
    scales:{x:{grid:{display:false},ticks:{autoSkip:false,maxRotation:0,color:'#7b8594',callback:v=>ticks.has(offs[v])?[ticks.get(offs[v]),labels[v]]:''}},y:{min:2,max:9.5,grid:{color:'#edf0f4'},border:{display:false},ticks:{color:'#7b8594',callback:v=>money(v)}}}}}));
  const cnt=Array(HB).fill(0);
  const mids=cnt.map((_,i)=>HLO+HW*(i+.5));
  charts.push(new Chart($('mfsHist'),{type:'bar',data:{labels:mids.map(v=>mil(v)),datasets:[{data:cnt.slice(),backgroundColor:mids.map(v=>v>0?'rgba(234,0,44,.55)':'rgba(102,120,141,.45)'),borderWidth:0,barPercentage:1,categoryPercentage:.96}]},
   plugins:[{id:'pz',afterDatasetsDraw(ch){const {ctx,chartArea:a,scales}=ch;if(!SIM)return;[[SIM.g10,'P10'],[SIM.g50,'P50'],[SIM.g90,'P90']].forEach(([v,k])=>{const x=scales.x.getPixelForValue((v-HLO)/HW-.5);ctx.save();ctx.setLineDash([4,3]);ctx.strokeStyle='#262d38';ctx.beginPath();ctx.moveTo(x,a.top);ctx.lineTo(x,a.bottom);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#262d38';ctx.font='11px sans-serif';ctx.fillText(`${k} ${mil(v)}`,x+5,a.top+12);ctx.restore();});}}],
   options:{responsive:true,maintainAspectRatio:false,animation:false,interaction:{mode:'index',intersect:false},plugins:{legend:{display:false},tooltip:{callbacks:{
     title:it=>{const i=it[0].dataIndex;return `고정가 계약 효과 ${mil(HLO+HW*i)} ~ ${mil(HLO+HW*(i+1))}`;},
     label:c=>`경로 비율: ${c.raw.toFixed(1)}% (${Math.round(c.raw/100*(SIM?SIM.n:0)).toLocaleString()}개)`,
     footer:it=>{const i=it[0].dataIndex;return HLO+HW*(i+1)<=0?'이 경로들은 시장가 판매보다 매출이 적습니다.':'이 경로들은 시장가 판매보다 매출이 많습니다.';}}}},scales:{x:{grid:{display:false},ticks:{color:'#7b8594',maxRotation:0,autoSkip:true,maxTicksLimit:8},title:{display:true,text:`고정가 계약 효과 (${M}개월 누적, 시장가 판매 대비)`,color:'#7b8594',font:{size:11}}},y:{min:0,max:15,grid:{color:'#edf0f4'},border:{display:false},ticks:{color:'#7b8594',callback:v=>`${v}%`},title:{display:true,text:'경로 비율',color:'#7b8594',font:{size:11}}}}}}));
  const ev=[...Array(19).keys()].map(i=>i-6);
  const h100=ev.map(m=>m>3?null:m<1?0:-44);
  const sc=s=>ev.map(m=>m<0?null:m<1?0:-s*100);
  charts.push(new Chart($('mfsEvent'),{type:'line',data:{labels:ev.map(m=>m===0?'0':m>0?`+${m}`:`${m}`),datasets:[
   {label:'참고 · H100 (AWS)',data:h100,borderColor:'#262d38',borderWidth:2.6,pointRadius:ev.map(m=>m===1?4:0),stepped:true},
   {label:'B300 35%',data:sc(0.35),borderColor:'#f08a9f',borderWidth:1.6,borderDash:[5,4],pointRadius:0,stepped:true},
   {label:'B300 42%',data:sc(0.42),borderColor:'#ea002c',borderWidth:2,borderDash:[5,4],pointRadius:0,stepped:true},
   {label:'B300 49%',data:sc(0.49),borderColor:'#9b0a29',borderWidth:1.6,borderDash:[5,4],pointRadius:0,stepped:true}]},
   plugins:[{id:'z',beforeDatasetsDraw(ch){const {ctx,chartArea:a,scales}=ch;const x=scales.x.getPixelForValue(6);ctx.save();ctx.setLineDash([4,4]);ctx.strokeStyle='#adb5c0';ctx.beginPath();ctx.moveTo(x,a.top);ctx.lineTo(x,a.bottom);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#7a8392';ctx.font='11px sans-serif';ctx.fillText('신모델 온디맨드 시작',x+8,a.top+14);ctx.restore();}}],
   options:{responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{position:'bottom',align:'start',labels:{boxWidth:18,boxHeight:2,color:'#596577',font:{size:11}}},tooltip:{enabled:false}},
    scales:{x:{grid:{display:false},title:{display:true,text:'신모델 온디맨드 시작 뒤 (개월)',color:'#7b8594',font:{size:11}},ticks:{color:'#7b8594'}},y:{min:-55,max:5,grid:{color:'#edf0f4'},border:{display:false},ticks:{color:'#7b8594',callback:v=>`${v}%`}}}}}));
 }
 function update(){
  SIM=stats();const [main,hist]=charts;const n=SIM.n;
  main.data.datasets[0].data=SIM.p10;main.data.datasets[1].data=SIM.p90;main.data.datasets[2].data=SIM.p50;main.update('none');
  const cnt=Array(HB).fill(0);ACC.gains.forEach(g=>cnt[Math.max(0,Math.min(HB-1,Math.floor((g-HLO)/HW)))]++);hist.data.datasets[0].data=cnt.map(c=>c/n*100);hist.update('none');
  $('mfsBar').style.width=`${n/N*100}%`;$('mfsProgN').textContent=`${n.toLocaleString()} / ${N.toLocaleString()}`;
  $('mfsProgMsg').textContent=n<N?`경로 계산 중 · 제안가 수준 ${rank(SIM.pos)} · 시장 평균 중앙값 ${money(SIM.avg50)}`:`완료 · 경로 ${N.toLocaleString()}개 · 시드 ${SEED}`;
  $('mfsSumTitle').textContent=`${n.toLocaleString()}개 경로 중 ${pct(SIM.win)}에서, 지금 ${YR}년 고정가 계약을 체결하는 편이 시장가 판매보다 매출이 많습니다`;
  $('mfsSumCopy').innerHTML=`시장가 판매 대비 고정가 계약 효과는 중앙값 <strong>${mil(SIM.g50)}${eok(SIM.g50)?`(${eok(SIM.g50)})`:''}</strong>, 하위 10%(P10) ${mil(SIM.g10)}${eok(SIM.g10)?`(${eok(SIM.g10)})`:''}입니다. 인하 전에 많이 오르거나 계약 기간 안에 내려가지 않는 경로에서는 계약 때문에 덜 받습니다.`;
  {const lo=Math.min(SIM.avg10,CONTRACT)*0.9,hi=Math.max(SIM.avg90,CONTRACT)*1.1,X=v=>`${(v-lo)/(hi-lo)*100}%`,bar=$('mfsPosBar');
   bar.querySelector('.mfs-pb-band').style.left=X(SIM.avg10);bar.querySelector('.mfs-pb-band').style.width=`${(SIM.avg90-SIM.avg10)/(hi-lo)*100}%`;bar.querySelector('.mfs-pb-mid').style.left=X(SIM.avg50);bar.hidden=false;{const P=v=>(v-lo)/(hi-lo)*100;let a=P(SIM.avg10),b=P(SIM.avg50),c=P(SIM.avg90);const G=16;if(b-a<G)b=a+G;if(c-b<G)c=b+G;if(c>100){c=100;b=Math.min(b,c-G);a=Math.min(a,b-G);}$('mfsPosLo').style.left=`${a}%`;$('mfsPosMid').style.left=`${b}%`;$('mfsPosHi').style.left=`${c}%`;}const me=bar.querySelector('.mfs-pb-me');me.style.left=X(CONTRACT);me.textContent=`제안가 ${money(CONTRACT)}`;
   $('mfsPosLo').textContent=`하위 10% ${money(SIM.avg10)}`;$('mfsPosMid').textContent=`중앙값 ${money(SIM.avg50)}`;$('mfsPosHi').textContent=`상위 10% ${money(SIM.avg90)}`;
   const k=Math.round(SIM.pos*100),d=CONTRACT/SIM.avg50-1;
   $('mfsPosTitle').textContent=`${YR}년 제안가 ${money(CONTRACT)}은 향후 ${M}개월 시장 단가 기준 ${rank(SIM.pos)} 수준입니다`;
   $('mfsPosCopy').innerHTML=`경로 ${pct(SIM.pos)}에서 ${M}개월 평균 시장 단가가 제안가보다 낮습니다. 즉 이 제안가는 <strong>시장 평균 중앙값(${money(SIM.avg50)})보다 ${Math.abs(Math.round(d*100))}% ${d>=0?'높은':'낮은'} 가격</strong>이며, 시장보다 비싸게 받는 계약이 될 가능성이 ${pct(SIM.pos)}입니다. (상위 %가 작을수록 시장보다 비싼 가격, 하위 %가 작을수록 시장보다 싼 가격입니다.) 아래는 연차별 수준입니다.`;
   $('mfsYears').querySelectorAll(':scope>div').forEach((el,i)=>{const y=SIM.years[i];if(!y)return;el.querySelector('strong').textContent=rank(y.pos);el.querySelector('em').textContent=`${money(y.p10)}~${money(y.p90)} · ${money(y.p50)}`;el.classList.toggle('is-low',y.pos<0.5);});}
  $('mfsG10').textContent=mil(SIM.g10);$('mfsG50').textContent=mil(SIM.g50);$('mfsG90').textContent=mil(SIM.g90);krwRefresh();
 }
 async function run(){if(running)return;if(!readInputs())return;running=true;for(const k in RES)delete RES[k];for(const k in TERMCMP)delete TERMCMP[k];tierRows();termRows();resetAcc();SIM=null;
  const btn=$('mfsRun');$('mfsOverlay').hidden=true;$('mfsProg').classList.add('is-on');btn.innerHTML='경로 계산 중…';btn.disabled=true;
  try{
   let seed=SEED;for(const k of chunkPlan(N)){const r=await fetchChunk(k,seed++);META=r.metadata;absorb(r.paths);update();}
   RES[TIER]={ACC:{paths:ACC.paths,gains:ACC.gains,times:ACC.times},SIM};
   $('mfsProgMsg').textContent='체급별·기간별 비교표를 계산하고 있습니다…';
   await runOthers();await runTermCmp();
   $('mfsProgMsg').textContent=`완료 · 경로 ${SIM.n.toLocaleString()}개 · 시드 ${SEED} · Spring ${META?.algorithmVersion||''}`;
  }catch(error){$('mfsProgMsg').textContent=error.message;$('mfsProg').classList.add('is-error');}
  finally{running=false;btn.disabled=false;btn.innerHTML='다시 실행 <span aria-hidden="true">↻</span>';$('mfsProg').classList.remove('is-on');charts[0]?.update('none');}
 }
 let META=null;
 function exportCsv(){if(!SIM)return;const rows=ACC.paths.map((p,i)=>{let a=0;for(let m=1;m<=M;m++)a+=p[m];return [i+1,ACC.times[i]>=99?'':ACC.times[i],(a/M).toFixed(4),ACC.gains[i].toFixed(0)].join(',');});
  const blob=new Blob(['\uFEFFpath,drop_month,avg_market_price_usd_per_gpu_hour,fixed_price_effect_usd\n'+rows.join('\n')],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`B300_${TIER}_${M}m_proposal_${CONTRACT.toFixed(2)}_paths.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function readInputs(){const v=id=>Number($(id).value),fail=m=>{const el=$('mfsProgMsg');el.textContent=m;$('mfsProg').classList.add('is-error');return false;};$('mfsProg').classList.remove('is-error');
  const price=v('mfsPrice'),g=v('mfsGpus'),u=v('mfsUtil'),t=[v('mfsT0'),v('mfsT1'),v('mfsT2')],z=[v('mfsS0'),v('mfsS1'),v('mfsS2')].map(x=>x/100),up=v('mfsUpP')/100,um=v('mfsUpM')/100,ux=v('mfsUpX')/100,nd=v('mfsNone')/100,seed=v('mfsSeed');
  if(!(price>0&&price<1000))return fail('제안가는 0보다 큰 금액으로 입력하세요.');
  if(!Number.isInteger(g)||g<1)return fail('수량은 1 이상의 정수로 입력하세요.');
  if(!(u>0&&u<=100))return fail('가동률은 1~100% 사이로 입력하세요.');
  if(!(t[0]>=0&&t[0]<=t[1]&&t[1]<=t[2]&&t[2]<=120))return fail('인하 시점은 빠르면 ≤ 가장 유력 ≤ 늦으면 순서로, 0~120개월 사이로 입력하세요.');
  if(!(z[0]>=0&&z[0]<=z[1]&&z[1]<=z[2]&&z[2]<=0.95))return fail('인하 폭은 작으면 ≤ 가장 유력 ≤ 크면 순서로, 0~95% 사이로 입력하세요.');
  if(!(up>=0&&up<=1&&um>=0&&um<=ux&&ux<=2))return fail('선상승은 확률 0~100%, 상승 폭 ≤ 최대 상승(200% 이하)으로 입력하세요.');
  if(!(nd>=0&&nd<=1))return fail('인하 없음 확률은 0~100% 사이로 입력하세요.');
  if(!Number.isInteger(seed)||seed<0)return fail('난수 시드는 0 이상의 정수로 입력하세요.');
  USER_PRICE=price;CONTRACT=price;GPUS=g;UTIL=u/100;HOURS=730*UTIL*GPUS;TIME_TRI=t;SIZE_TRI=z;P_UP=up;UP_TRI=[Math.min(0.05,um),um,ux];P_NONE=nd;N=v('mfsPaths');SEED=seed;return true;}
 const TERMCMP={};
 async function sideRun(){resetAcc();const r=await fetchChunk(N_CMP,SEED);absorb(r.paths);return stats();}
 async function runTermCmp(){const keep={m:M,t:TIER,u:USER_PRICE,a:{paths:ACC.paths,gains:ACC.gains,times:ACC.times},sim:SIM};
  try{for(const m of [36,60]){USER_PRICE=null;setTerm(m);setTier('gpuaas');const st=await sideRun();TERMCMP[m]={c:CONTRACT,pos:st.pos,g50:st.g50,g10:st.g10,win:st.win,n:st.n};}}
  finally{USER_PRICE=keep.u;setTerm(keep.m);setTier(keep.t);ACC.paths=keep.a.paths;ACC.gains=keep.a.gains;ACC.times=keep.a.times;SIM=keep.sim;termRows();}}
 function termRows(){const tb=$('mfsTermRows');if(!tb)return;tb.querySelectorAll('tr').forEach(tr=>{const r=TERMCMP[tr.dataset.term];if(r){const m=+tr.dataset.term;tr.children[1].textContent=money(r.c);tr.children[2].textContent=rank(r.pos);tr.children[3].textContent=mil(r.g50);tr.children[4].textContent=mil(r.g50/(m/12));tr.children[5].textContent=mil(r.g10);tr.children[6].textContent=pct(r.win);}});}
 function switchTerm(m){if(running||m===M)return;for(const k in RES)delete RES[k];resetAcc();SIM=null;USER_PRICE=null;setTerm(m);mount();}
 async function runOthers(){const keep={t:TIER,a:{paths:ACC.paths,gains:ACC.gains,times:ACC.times},sim:SIM};
  try{for(const t of TIERS.filter(t=>t.id!==keep.t)){setTier(t.id);const st=await sideRun();RES[t.id]={ACC:{paths:ACC.paths,gains:ACC.gains,times:ACC.times},SIM:st};tierRows();}}
  finally{setTier(keep.t);ACC.paths=keep.a.paths;ACC.gains=keep.a.gains;ACC.times=keep.a.times;SIM=keep.sim;tierRows();}}
 function tierRows(){const tb=$('mfsTierRows');if(!tb)return;tb.querySelectorAll('tr').forEach(tr=>{const r=RES[tr.dataset.tier];if(r){tr.children[4].textContent=rank(r.SIM.pos);tr.children[5].textContent=mil(r.SIM.g50);tr.children[6].textContent=pct(r.SIM.win);}});}
 function switchTier(id){if(running||id===TIER)return;setTier(id);const r=RES[id];if(r){ACC.paths=r.ACC.paths;ACC.gains=r.ACC.gains;ACC.times=r.ACC.times;SIM=r.SIM;}else{ACC.paths=[];ACC.gains=[];ACC.times=[];SIM=null;}mount();}
 function mount(){const root=document.getElementById('v-forecast');root.innerHTML=`<div class="mf">${page()}</div>`;draw();$('mfsRun').onclick=run;
  root.querySelectorAll('[data-tier]').forEach(el=>el.onclick=()=>switchTier(el.dataset.tier));
  root.querySelectorAll('[data-term]').forEach(el=>el.onclick=()=>switchTerm(+el.dataset.term));
  $('mfsCsv').onclick=exportCsv;const ml=root.querySelector('.mf-method-link');if(ml)ml.onclick=()=>root.querySelector('.mf-method')?.scrollIntoView({behavior:'smooth',block:'start'});
  if(SIM){$('mfsOverlay').hidden=true;update();$('mfsProgMsg').textContent=`완료 · 경로 ${SIM.n.toLocaleString()}개 · 시드 ${SEED}${RES[TIER]&&SIM.n<N?' · 비교용 경로':''}`;$('mfsRun').innerHTML='다시 실행 <span aria-hidden="true">↻</span>';}tierRows();termRows();}
 window.GpuContractScenario={render(){
  calculatorFrame('장기계약 가격 변동 시뮬레이션','계약 기간 중 시장 단가 변동 범위에서 제안가가 어느 수준인지 확인합니다.');
  setTerm(M);mount();if(window.GpuFx&&!FX)GpuFx.fetchLatestFx().then(d=>{FX=d;krwRefresh();if(SIM)update();});
 }};
})();
