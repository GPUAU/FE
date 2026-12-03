// 기존 region-display.js 의 리전 이름표. 화면 표시만 바꾸며 값은 사업자 리전 코드 그대로 쓴다.
export const regionLabels = {
  'ap-northeast-2': '서울', 'ap-south-2': '하이데라바드', 'eu-west-2': '런던',
  'sa-east-1': '상파울루', 'us-east-1': '버지니아 북부', 'us-west-2': '오리건',
  'us-gov-east-1': 'GovCloud 동부', 'FIN-01': '헬싱키', 'FIN-02': '헬싱키', 'FIN-03': '헬싱키',
  'fr-par-2': '파리', 'pl-waw-2': '바르샤바', 'CANADA-1': '퀘벡', 'CANADA-2': '캐나다', 'NORWAY-1': '베스트란', 'us-central1': '캔자스시티', 'us-north1': '우드버리', 'eu-south1': '마드리드', 'US-1': '텍사스',
  australiaeast: '호주 동부', australiasoutheast: '호주 남동부', brazilsouth: '브라질 남부',
  canadacentral: '캐나다 중부', canadaeast: '캐나다 동부', centralus: '미국 중부', eastus: '미국 동부', eastus2: '미국 동부 2',
  germanywestcentral: '독일 중서부', indonesiacentral: '인도네시아 중부', italynorth: '이탈리아 북부',
  japaneast: '일본 동부', japanwest: '일본 서부', koreacentral: '서울', koreasouth: '부산',
  northcentralus: '미국 중북부', polandcentral: '폴란드 중부', southafricanorth: '남아공 북부', southafricawest: '남아공 서부',
  southcentralus: '미국 중남부', southindia: '인도 남부', spaincentral: '스페인 중부', swedencentral: '스웨덴 중부',
  switzerlandnorth: '스위스 북부', uaecentral: 'UAE 중부', uaenorth: 'UAE 북부', uksouth: '영국 남부',
  usgovarizona: '미국 정부용 애리조나', westcentralus: '미국 중서부', westeurope: '서유럽',
  westus: '미국 서부', westus2: '미국 서부 2', westus3: '미국 서부 3',
};

export const regionName = code => regionLabels[code] || '';

const countryName = code => (code && /^[A-Z]{2}$/.test(code) ? new Intl.DisplayNames(['ko'], { type: 'region' }).of(code) : '');

/** 표의 '국가 / 서비스 지역' 칸: {place: '노르웨이 · 베스트란', code: 'NORWAY-1'} */
export function regionCell(country, code) {
  const parts = [countryName(country), regionLabels[code]].filter((value, index, array) => value && array.indexOf(value) === index);
  return { place: parts.join(' · ') || '지역 미확인', code: code || '미확인' };
}
