import {fetchMarketCatalog} from './spring-market-client.mjs';
import {mountQuoteMarket} from './contract-quote-market.mjs?v=quote-copy-1204';
import {calculateContractQuote, quoteText} from './contract-quote.mjs?v=mentoring1125';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const defaults = () => ({model:'', currency:'USD', price:'', cost:'', quantity:'1', billing:'full', monthlyHours:'', discount3:'', discount5:'', sourceLabel:'사용자 직접 입력'});
export function mountQuote({host, saved, getSource, loadMarket, request}) {
  saved.draft ||= defaults();
  const d = saved.draft;
  const modelHelp = 'GPU 모델을 선택하세요.';
  const modelOptions = () => `<option value="">GPU 모델 선택</option>${(saved.quoteModels || []).map(model=>`<option value="${esc(model.name)}">${esc(model.name)}</option>`).join('')}<option value="__custom__">직접 입력</option>`;
  const modelChoice = () => (saved.quoteModels || []).some(model=>model.name===d.model) ? d.model : d.model ? '__custom__' : '';
  const examples = {price:'예: 5.00', cost:'예: 3.00', quantity:'예: 8', monthlyHours:'예: 360', discount3:'예: 10', discount5:'예: 20'};
  const number = (key, label, note, step='any') => `<label for="cq-${key}">${label}<input id="cq-${key}" name="${key}" type="number" min="0" step="${step}" value="${esc(d[key])}" placeholder="${esc(examples[key])}">${note ? '<small>'+note+'</small>' : ''}</label>`;
  host.innerHTML = `<div class="mv cp-page rw-page rw-contracts cq-page">
    <header class="cp-hero"><p class="cp-eyebrow">GPU 시세 인덱스</p><h1>계약 할인 <em>· 예상 견적</em></h1><p>3년·5년 계약 견적을 계산하고 경쟁사 가격과 비교하세요.</p></header>
    <div class="cq-path"><span>GPU 1개당 시간당 판매단가</span><b>×</b><span>(1 − 할인율 ÷ 100)</span><b>×</b><span>GPU 수</span><b>×</b><span>계약 전체 과금 시간</span><b>=</b><strong>예상 GPU 이용료</strong></div>
    <div class="cq-layout"><section class="cq-panel"><div class="cp-results-head cq-section-head"><div><h2>계약 조건 입력</h2></div></div>
    <p role="status" data-import-status></p>
    <form data-quote-form novalidate><div class="cq-fields">
      <div class="cq-model-field"><label for="cq-model-choice">견적 대상 GPU·상품<select id="cq-model-choice" name="modelChoice">${modelOptions()}</select><small data-model-help>${modelHelp}</small></label><label for="cq-model" data-model-custom ${modelChoice()==='__custom__'?'':'hidden'}>상품명·세부 사양<input id="cq-model" name="model" maxlength="120" value="${esc(d.model)}" placeholder="예: B300 · 8 GPU 서버"></label></div>
      ${number('price','기준 판매단가 (USD / GPU·시간)','할인 적용 전 우리 판매단가')}
      ${number('quantity','계약 GPU 수량 (개)','', '1')}
      ${number('cost','참고 원가 (USD / GPU·시간, 선택)','할인 단가와 비교할 원가를 입력하세요.')}
      <label for="cq-billing">과금 기준<select name="billing" id="cq-billing"><option value="full" ${d.billing==='full'?'selected':''}>24시간 전체 예약 · 연 8,760시간</option><option value="monthly" ${d.billing==='monthly'?'selected':''}>월 과금 시간 직접 입력</option></select><small>24시간 예약은 쓰지 않은 시간도 요금에 포함됩니다.</small></label>
      <div data-monthly ${d.billing==='full'?'hidden':''}>${number('monthlyHours','GPU당 월 과금 시간','월 0.01~730시간', '0.01')}</div>
    </div><fieldset class="cq-discounts"><legend>계약기간별 할인율</legend><p>견적이 필요한 기간에만 0~100%를 입력하세요. 할인이 없으면 0을 입력하세요.</p><div class="cq-fields">
      ${number('discount3','3년 계약 할인율 (%)','', '0.01')}${number('discount5','5년 계약 할인율 (%)','', '0.01')}
    </div></fieldset><div class="cq-actions"><button type="submit" class="mv-btn primary cq-calculate">예상 견적 계산</button><button type="button" class="mv-btn" data-example>가상 예시 적용</button><button type="button" class="mv-btn" data-clear>초기화</button></div><p data-error role="alert" class="cq-error"></p></form></section>
    <section class="cq-output" aria-label="견적 계산 결과"><div data-result aria-live="polite"></div><details class="cq-assumptions"><summary>계산 방식</summary>
      <p>할인 단가 = 기준 판매단가 × (1 − 할인율 ÷ 100)</p>
      <p>예상 GPU 이용료 = 할인 단가 × GPU 수 × GPU당 연간 과금 시간 × 계약 연수</p>
      <p>24시간 예약은 연 8,760시간(월평균 730시간)으로 계산합니다. 월 과금 시간을 직접 입력하면 그 값에 12를 곱합니다.</p>
      <p data-applied-hours hidden></p>
    </details></section></div>
    <section class="cq-benchmark" data-benchmark tabindex="-1">
      <div class="cp-results-head cq-section-head"><h2>경쟁사 장기약정 가격 비교</h2>
        <div class="cp-modes" role="group" aria-label="경쟁사 가격 보기 방식">
          <button type="button" class="mv-btn primary" data-price-view="quote" aria-pressed="true">3년·5년 견적 비교</button>
          <button type="button" class="mv-btn" data-price-view="market" aria-pressed="false">요금제별 가격 조회</button>
        </div>
      </div>
      <div data-benchmark-body></div>
      <div data-market hidden></div>
    </section>
  </div>`;
  const form = host.querySelector('[data-quote-form]');
  const resultHost = host.querySelector('[data-result]');
  const errorHost = host.querySelector('[data-error]');
  const field = key => form.elements.namedItem(key);
  field('modelChoice').value=modelChoice();
  if(request && !saved.quoteModels) {
    host.querySelector('[data-model-help]').textContent='등록된 GPU 모델을 불러오고 있습니다…';
    fetchMarketCatalog(request).then(catalog=>{
      saved.quoteModels=catalog.models;
      if(!form.isConnected)return;
      const keepCustom=field('modelChoice').value==='__custom__';
      field('modelChoice').innerHTML=modelOptions();
      field('modelChoice').value=keepCustom?'__custom__':modelChoice();
      host.querySelector('[data-model-custom]').hidden=field('modelChoice').value!=='__custom__';
      host.querySelector('[data-model-help]').textContent=modelHelp;
    }).catch(()=>{
      if(form.isConnected)host.querySelector('[data-model-help]').textContent='모델 목록을 불러오지 못했습니다. 직접 입력을 이용해 주세요.';
    });
  }
  const note = text => { host.querySelector('[data-import-status]').textContent = text; };
  const stale = () => saved.sourceId && saved.sourceId !== getSource()?.id;
  const read = () => {for (const key of Object.keys(defaults())) if (field(key)) d[key] = field(key).value;};
  const money = (cents, currency=d.currency) => (cents / 100).toLocaleString('ko-KR', {minimumFractionDigits:2, maximumFractionDigits:2}) + ' ' + esc(currency);
  const krw = (usd, currency) => currency === 'USD' ? `<small class="cq-krw" data-usd="${Number(usd)}" data-krw-compact></small>` : '';
  function invalidate(message='입력을 마치면 ‘예상 견적 계산’을 누르세요.') {
    saved.result = null; errorHost.textContent = ''; paint(message);
  }
  const benchmark = host.querySelector('[data-benchmark]');
  const benchmarkBody = benchmark.querySelector('[data-benchmark-body]');
  const marketBody = benchmark.querySelector('[data-market]');
  const viewButtons = benchmark.querySelectorAll('[data-price-view]');
  let marketLoaded = false;
  function selectPriceView(view) {
    benchmarkBody.hidden = view !== 'quote';
    marketBody.hidden = view !== 'market';
    for (const button of viewButtons) {
      const active = button.dataset.priceView === view;
      button.setAttribute('aria-pressed', String(active));
      button.classList.toggle('primary', active);
    }
    if (view === 'market' && !marketLoaded) {
      marketLoaded = true;
      loadMarket(marketBody);
    }
  }
  for (const button of viewButtons) {
    button.onclick = () => selectPriceView(button.dataset.priceView);
  }
  function paint(message) {
    benchmarkBody.replaceChildren();
    if (stale()) {saved.result=null;message='원가가 변경됐습니다. 새 계산 결과를 가져오거나 판매단가를 입력하세요.';}
    const appliedHours = host.querySelector('[data-applied-hours]');
    appliedHours.hidden = !saved.result;
    appliedHours.textContent = saved.result ? `이 견적의 GPU당 과금 시간은 연 ${saved.result.annualHours.toLocaleString('ko-KR')}시간입니다.` : '';
    if (!saved.result) {
      benchmarkBody.innerHTML='<p class="cq-market-note">견적을 계산하면 같은 GPU의 경쟁사 가격을 볼 수 있습니다.</p>';
      resultHost.innerHTML=`<div class="cq-empty"><h2>예상 견적</h2><p>${esc(message || '판매단가, GPU 수량, 할인율을 입력하세요.')}</p></div>`;return;
    }
    const r=saved.result, i=r.input;
    if(request){const target=document.createElement('div');benchmarkBody.append(target);mountQuoteMarket({host:target,quote:r,request});}
    const amount = cents => money(cents, i.currency) + krw(cents / 100, i.currency);
    const comparisonRow = (label, cell, className = '') => `
      <tr class="${className}"><th scope="row">${label}</th>${r.rows.map(row => `<td>${cell(row)}</td>`).join('')}</tr>`;
    const costStatus = row => {
      const notes = [];
      if (row.free) notes.push('<span class="cq-warning">100% 할인 · GPU 이용료가 0입니다.</span>');
      if (row.belowCost) notes.push('<span class="cq-warning">할인 단가가 참고 원가보다 낮습니다.</span>');
      else if (i.cost === '') notes.push('참고 원가 미입력');
      else notes.push(row.margin == null ? '이익률 산출 불가' : `입력 원가 기준 이익률 ${(row.margin * 100).toFixed(2)}%`);
      return notes.join('<br>');
    };
    resultHost.innerHTML=`<div class="cp-results-head cq-section-head"><div><h2>장기계약 예상 견적</h2><p>${esc(i.model)} · ${esc(i.quantity)} GPU · ${esc(i.currency)} · ${esc(i.sourceLabel)}</p></div><span class="cq-badge">확정 계약가 아님</span></div>
      <table class="cq-comparison" aria-label="계약기간별 예상 견적">
        <thead><tr><th scope="col">비교 항목</th>${r.rows.map(row => `<th scope="col">${row.years}년 계약<small>${row.discount}% 할인</small></th>`).join('')}</tr></thead>
        <tbody>
          ${comparisonRow('예상 GPU 이용료', row => amount(row.totalCents), 'cq-estimate')}
          ${comparisonRow('할인 전 총액', row => amount(row.baselineCents))}
          ${comparisonRow('절감액', row => amount(row.savingCents))}
          ${comparisonRow('할인 단가 / GPU·시간', row => row.unit.toLocaleString('ko-KR', {maximumFractionDigits:10}) + ' ' + esc(i.currency) + krw(row.unit,i.currency))}
          ${comparisonRow('월평균 이용료', row => amount(row.monthlyCents))}
          ${comparisonRow('총 과금 GPU·시간', row => row.gpuHours.toLocaleString('ko-KR'))}
          ${comparisonRow('원가 점검', costStatus)}
        </tbody>
      </table>
      <p class="cq-fee-note">세금·네트워크·스토리지 등 부가 비용 별도</p>
      ${i.currency==='USD'?'<p class="cq-fx-note">원화는 상단 표시 환율로 환산한 참고금액입니다.</p>':''}
      <div class="cq-actions cq-result-actions"><button type="button" class="mv-btn" data-copy>견적 요약 복사</button><button type="button" class="mv-btn" data-download>견적 TXT 저장</button><button type="button" class="mv-btn" data-show-benchmark>경쟁사 약정 가격 보기</button></div><p data-export-status role="status"></p>`;
    resultHost.querySelector('[data-show-benchmark]').onclick=()=>{selectPriceView('quote');benchmark.scrollIntoView({behavior:'smooth',block:'start'});benchmark.focus({preventScroll:true});};
    resultHost.querySelector('[data-copy]').onclick=async()=>{
      const status=resultHost.querySelector('[data-export-status]');
      try {await navigator.clipboard.writeText(quoteText(r));status.textContent='견적 요약을 복사했습니다.';}
      catch {status.textContent='자동 복사를 사용할 수 없습니다. 견적 TXT 저장을 이용하세요.';}
    };
    resultHost.querySelector('[data-download]').onclick=()=>{
      const url=URL.createObjectURL(new Blob([quoteText(r)],{type:'text/plain;charset=utf-8'}));
      const a=document.createElement('a');a.href=url;a.download='GPU_contract_quote.txt';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
  }
  function importCost() {
    const source=getSource();
    if (!source || !(Number(source.price)>0)) {note('현재 가져올 계산 결과가 없습니다. 원가·제안가에서 먼저 계산하세요.');return;}
    d.currency='USD';d.price=Number(source.price).toFixed(6);d.cost=Number(source.cost).toFixed(6);
    d.sourceLabel='원가·제안가 계산 결과 · USD · '+source.time+' · 대상 GPU·사양 직접 확인';saved.sourceId=source.id;
    for(const key of ['price','cost'])field(key).value=d[key];
    invalidate();note('판매단가와 원가를 가져왔습니다. GPU 모델과 수량을 확인하세요.');
  }
  form.addEventListener('input',event=>{
    if(event.target.name==='modelChoice') {
      const custom=field('modelChoice').value==='__custom__';
      host.querySelector('[data-model-custom]').hidden=!custom;
      field('model').value=custom?'':field('modelChoice').value;
      if(custom)field('model').focus();
    }
    if(['price','cost'].includes(event.target.name)) {saved.sourceId=null;d.sourceLabel='사용자 직접 입력'+(d.sourceLabel.includes('가상 예시')?' · 가상 예시에서 수정':'');}
    read();host.querySelector('[data-monthly]').hidden=d.billing==='full';invalidate();
  });
  form.onsubmit=event=>{
    event.preventDefault();read();saved.result=null;
    if(stale()){paint();errorHost.textContent='변경된 원가·제안가 결과를 다시 가져오세요.';return;}
    try {saved.result=calculateContractQuote(d);errorHost.textContent='';selectPriceView('quote');paint();}
    catch(error){paint('입력값을 확인해 주세요.');errorHost.textContent=error.message;}
  };
  host.querySelector('[data-example]').onclick=()=>{
    Object.assign(d,defaults(),{model:'B300 · 가상 예시',price:'5',cost:'3',quantity:'8',discount3:'10',discount5:'20',sourceLabel:'가상 예시 · 실제 시세나 권장 할인율이 아님'});
    saved.sourceId=null;saved.result=null;mountQuote({host,saved,getSource,loadMarket,request});
  };
  host.querySelector('[data-clear]').onclick=()=>{saved.draft=defaults();saved.sourceId=null;saved.result=null;mountQuote({host,saved,getSource,loadMarket,request});};
  paint();
  if(saved.autoImport){saved.autoImport=false;importCost();}
}
