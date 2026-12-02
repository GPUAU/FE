// Human-facing destinations, checked against provider websites on 2026-11-27.
// These pages do not guarantee a permalink selecting a SKU/region/contract.
// Never replace source_url: it identifies the evidence for the saved observation.
export function officialPricingLink(row = {}) {
  const provider = String(row.provider_name || row.providerName || '').trim().toLowerCase();
  const contract = String(row.contract_product_type || row.contract?.productType || row.contractProductType || '').toLowerCase();
  const term = String(row.contract_type || row.contract?.type || row.contractType || '').toLowerCase();
  let url;
  if (provider === 'aws') {
    if (/capacity[ _-]*blocks?/.test(contract)) url = 'https://aws.amazon.com/ec2/capacityblocks/pricing/';
    else if (/savings[ _-]*plans?/.test(contract)) url = 'https://aws.amazon.com/savingsplans/compute-pricing/';
    else if (term === 'spot') url = 'https://aws.amazon.com/ec2/spot/pricing/';
    else if (/reserved/.test(contract)) url = 'https://aws.amazon.com/ec2/pricing/reserved-instances/pricing/';
    else if (term === 'on_demand') url = 'https://aws.amazon.com/ec2/pricing/on-demand/';
    else url = 'https://aws.amazon.com/ec2/pricing/';
  } else {
    url = {
      azure: 'https://azure.microsoft.com/ko-kr/pricing/details/virtual-machines/linux/',
      verda: 'https://verda.com/pricing',
      nebius: 'https://nebius.com/prices',
      oracle: 'https://www.oracle.com/kr/cloud/price-list/',
      scaleway: 'https://www.scaleway.com/en/pricing/gpu/',
      hyperstack: 'https://www.hyperstack.cloud/gpu-pricing',
    }[provider];
  }
  // Unknown providers must not silently expose an API/archive as an official price page.
  if (!url) return null;
  const context = [row.provider_name, row.original_product_name || row.model_name,
    row.region_code, row.contract_product_type,
    row.commitment_months ? `${row.commitment_months}개월` : null].filter(Boolean).join(' · ');
  return {url, label: '공식 가격표 ↗', title: `${context} — 가격표에서 상품·리전·계약 조건을 확인하세요.`};
}

// Archived USD instance rates checked against Verda's rendered price table and its
// embedded Offer records. Each pair is [on-demand, spot] for one exact configuration.
const verdaPriceCaptures = {
  '20260831072519': {
    page: '20260831081938',
    rates: {'1B300.30V.CC':[7.650,3.825], '1B200.30V.CC':[6.232,3.116]},
  },
  '20261110044234': {
    page: '20261109221219',
    rates: {
      '1GB300.32V':[13.58,6.791], '1B300.30V':[11.81,5.905], '1B200.30V':[9.138,4.569],
      '1H200.141S.44V':[6.440,3.220], '1H100.80S.30V':[4.987,2.494], '1H100.80S.32V':[4.987,2.494],
    },
  },
};

export function priceEvidenceLink(source, offer, fallbackPricingUrl) {
  const sourceUrl = source.sourceUrl || source.source_url || '';
  const archived = /^https?:\/\/web\.archive\.org\/web\/(\d{1,14})(?:[a-z]+_)?\/(https?:\/\/[^\s]+)$/i.exec(sourceUrl);
  if (!archived) {
    if (/^https?:\/\/web\.archive\.org(?:\/|$)/i.test(sourceUrl) ||
        /wayback|archive/i.test(source.sourceName || source.source_name || '') ||
        (source.role || source.evidence_role || '').toUpperCase() === 'ARCHIVE') return null;
    const url = officialPricingLink(offer)?.url || fallbackPricingUrl;
    return url ? {url, label:'사업자 공식 가격표'} : null;
  }

  const [, stamp, original] = archived;
  if (original !== 'https://api.datacrunch.io/v1/instance-types') {
    const pricingPage = ['https://verda.com/pricing','https://www.hyperstack.cloud/gpu-pricing','https://www.scaleway.com/en/pricing/gpu/'].includes(original);
    return {url:sourceUrl, label:pricingPage ? '보관 가격표' : '아카이브 원문'};
  }

  let record;
  try { record = JSON.parse(source.excerpt); } catch { record = null; }
  const capture = verdaPriceCaptures[stamp];
  const rates = capture?.rates[record?.instance_type];
  if (!Array.isArray(rates) || record.location_code != null || String(record.currency).toLowerCase() !== 'usd'
      || Number(record.price_per_hour) !== rates[0] || Number(record.spot_price) !== rates[1]) return archivedApiLink(sourceUrl, record, offer);
  return {url:'https://web.archive.org/web/' + capture.page + '/https://verda.com/pricing', label:'보관 가격표'};
}

function archivedApiLink(url, record, offer) {
  const link = {url, label:'보관 API 원문'};
  const term = String(offer?.contract?.type || offer?.contractType || offer?.contract_type || '').toUpperCase();
  const field = {ON_DEMAND:'price_per_hour', SPOT:'spot_price'}[term];
  const sku = record?.instance_type || offer?.product?.originalProductName || offer?.originalProductName || offer?.original_product_name;
  if (!field || !sku) return link;

  const guide = {sku, field, contract:term === 'SPOT' ? '스팟' : '온디맨드'};
  const count = Number(record?.gpu?.number_of_gpus ?? offer?.product?.gpuCount);
  const raw = record?.[field];
  if (String(record?.currency).toLowerCase() === 'usd' && raw != null && String(raw).trim() !== ''
      && Number.isFinite(Number(raw)) && Number(raw) >= 0 && Number.isSafeInteger(count) && count > 0) {
    const perGpu = (Number(raw) / count).toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});
    guide.calculation = `구성 전체의 시간당 요금 $${raw} ÷ GPU ${count}개 → GPU 1개당 $${perGpu}/시간 (소수 둘째 자리까지 표시)`;
  }
  return {...link, guide};
}

async function copyArchiveSku(event) {
  const button = event.target.closest?.('button[data-copy-archive-sku]');
  if (!button) return;
  const status = button.nextElementSibling;
  try {
    await navigator.clipboard.writeText(button.dataset.copyArchiveSku);
    status.textContent = '상품명을 복사했습니다.';
  } catch {
    status.textContent = '아래 상품명을 선택해 직접 복사해 주세요.';
  }
}

export function priceEvidenceMarkup(link, escape) {
  if (!link || !/^https?:\/\//i.test(link.url)) return '출처 주소 미확인';
  const anchor = `<a href="${escape(link.url)}" target="_blank" rel="noopener noreferrer">${escape(link.label)} ↗</a>`;
  if (!link.guide) return anchor;
  document.addEventListener('click', copyArchiveSku);
  const {sku, field, contract, calculation} = link.guide;
  return `${anchor} <button type="button" class="mv-btn" data-copy-archive-sku="${escape(sku)}">상품명 복사</button> <span role="status"></span><br>원문에서 <strong>${escape(sku)}</strong>를 검색한 뒤, 같은 상품의 <code>${escape(field)}</code>에서 ${escape(contract)} 시간당 요금을 확인하세요.${calculation ? '<br>' + escape(calculation) : ''}`;
}
