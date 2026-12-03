window.mountCollectedData = function (root) {
'use strict';
const $=s=>root.querySelector(s),esc=s=>String(s??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const terms={on_demand:'온디맨드',spot:'스팟',commitment:'장기약정'};
let rows=[],shown=[],page=0,renderEvidence;
const time=v=>v&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'미확인';
const price=r=>r.display_price==null?'미확보':'$'+Number(r.display_price).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:4});
function priceLink(row){
 const links=row.priceSources;
 return links.map(link=>renderEvidence(link,esc)).join(' · ') || '출처 미확보';
}
function render(){
 const q=$('#query').value.trim().toLowerCase();
 shown=rows.filter(r=>(!$('#model').value||r.model_name===$('#model').value)&&(!$('#provider').value||r.provider_name===$('#provider').value)&&(!$('#term').value||r.contract_type===$('#term').value)&&[r.model_name,r.provider_name,r.original_product_name,r.region_code].join(' ').toLowerCase().includes(q));
 const pages=Math.max(1,Math.ceil(shown.length/30));page=Math.min(page,pages-1);
 $('#status').textContent=`검색 결과 ${shown.length.toLocaleString()}개 오퍼 / 전체 ${rows.length.toLocaleString()}개`;
 $('#rows').innerHTML=shown.slice(page*30,(page+1)*30).map((r,i)=>`<tr><td><b>${esc(r.model_name)}</b><small>${esc(r.original_product_name)}</small><small>${esc(r.gpu_count)} GPU</small></td><td><b>${esc(r.provider_name)}</b><small>${esc(r.region_code)}</small></td><td>${esc(terms[r.contract_type]||r.contract_type)}<small>${esc(r.contract_product_type)}</small><small>${r.commitment_months?esc(r.commitment_months)+'개월':'기간 약정 없음'}</small></td><td class="price">${price(r)}</td><td>${esc(time(r.collected_at))}<small>${'저장된 관측'}</small></td><td><button data-row="${page*30+i}">상세</button></td></tr>`).join('')||'<tr><td colspan="6">선택한 조건의 자료가 없습니다.</td></tr>';
 $('#prev').disabled=page===0;$('#next').disabled=page+1>=pages;$('#page').textContent=`${page+1} / ${pages}`;$('#csv').disabled=!shown.length;
}
for(const id of ['query','model','provider','term'])$('#'+id).addEventListener(id==='query'?'input':'change',()=>{page=0;render();});
$('#prev').onclick=()=>{page--;render();};$('#next').onclick=()=>{page++;render();};
$('#rows').onclick=e=>{const b=e.target.closest('[data-row]');if(!b)return;const row=shown[Number(b.dataset.row)];
 $('#detailSource').innerHTML=priceLink(row);
 $('#detailContext').textContent=[row.provider_name,row.original_product_name,row.region_code,row.contract_product_type,row.commitment_months?row.commitment_months+'개월':null].filter(Boolean).join(' · ');
 const {priceSources, ...payload}=row;
 $('#payload').textContent=JSON.stringify(payload,null,2);$('#detail').showModal();};$('#close').onclick=()=>$('#detail').close();
$('#csv').onclick=()=>{
 const keys=['model_name','provider_name','original_product_name','region_code','contract_type','contract_product_type','commitment_months','payment_option','gpu_count','display_price','collected_at','observation_id','source_url'];
 const cell=v=>'"'+String(v??'').replace(/^[=+@\-]/,"'$&").replace(/"/g,'""')+'"';
 const blob=new Blob(['\ufeff'+[keys,...shown.map(r=>keys.map(k=>r[k]))].map(r=>r.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='GPU_collected_offers.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
// Spring API(/api/v1)에서 모델별 오퍼를 모두 받아 이 화면의 행 형식으로 바꾼다.
// (예전에는 배포하지 않는 레거시 서버의 /api/erd/comparison·/api/market을 써서 503이 났다)
async function request(path){const r=await fetch(path,{headers:{Accept:'application/json'}});const body=await r.json().catch(()=>null);if(!r.ok)throw Error('조회 실패: '+r.status);return body;}
function toRow(o,priceSources){const c=o.contractInfo||{};return {model_name:o.model,provider_name:o.provider,original_product_name:o.product,gpu_count:o.gpus,region_code:o.region,country_code:o.country,contract_type:c.type?String(c.type).toLowerCase():null,contract_product_type:o.contract,commitment_months:c.months??null,payment_option:c.paymentOption??null,display_price:o.price,collected_at:o.collected,is_stale:o.freshness==='STALE',observation_id:o.observationId??null,offer_id:o.id,source_url:o.source,priceSources};}
async function load(){
 const {priceEvidenceLink,priceEvidenceMarkup}=await import('/static/official-pricing-links.mjs?v=archive-guide1202');
 renderEvidence=priceEvidenceMarkup;
 const client=await import('/static/spring-market-client.mjs?v=agepolicy1126');
 const catalog=await client.fetchMarketCatalog(request);
 const lists=await Promise.all(catalog.models.map(m=>client.fetchMarketOffers(request,{modelId:m.id,includeStale:'true'}).then(raws=>raws.map(raw=>{
   const links=new Map();
   for(const source of raw.lastSuccessfulObservation?.evidence || []){
    const link=priceEvidenceLink(source,raw);
    if(link)links.set(link.url,link);
   }
   return toRow(client.mapMarketOffer(raw),Array.from(links.values()));
  }))));
 return lists.flat();
}
load().then(list=>{
 rows=list;
 $('#observations').textContent=rows.filter(r=>r.display_price!=null).length.toLocaleString();$('#offers').textContent=rows.length.toLocaleString();
 const availableProviders = new Set(rows.map(row => row.provider_name).filter(Boolean));
 const providerOrder = ['AWS', 'Azure', 'Oracle', 'Nebius', 'Verda', 'Scaleway', 'Hyperstack'];
 const providers = [...providerOrder.filter(name => availableProviders.has(name)),
   ...[...availableProviders].filter(name => !providerOrder.includes(name))];
 $('#providers').textContent = providers.length;
 $('#providerNames').textContent = providers.join(' · ');
 const latest=rows.reduce((max,row)=>{
  const timestamp=Date.parse(row.collected_at);
  return timestamp>max?timestamp:max;
 },-Infinity);
 if(Number.isFinite(latest)){
  const collected=new Date(latest);
  $('#latest').textContent=collected.toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'});
  $('#latestTime').textContent=collected.toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 }else{
  $('#latest').textContent='미확보';
 }
 for(const [id,key] of [['model','model_name'],['provider','provider_name'],['term','contract_type']])for(const value of [...new Set(rows.map(r=>r[key]).filter(Boolean))].sort())$('#'+id).add(new Option(id==='term'?(terms[value]||value):value,value));
 render();
}).catch(e=>{$('#status').textContent='자료를 불러오지 못했습니다. 새로고침해 주세요. '+e.message;});
};
