// 사업자 분류와 기본 순서 (기존 research-workspace.js providerGroups)
export const providerGroups = {
  general: { label: 'GPU 인스턴스 클라우드', providers: ['AWS', 'Azure', 'Oracle'], defaultPair: ['AWS', 'Azure'] },
  specialist: { label: 'GPU 전문 클라우드', providers: ['Nebius', 'Verda', 'Scaleway', 'Hyperstack'], defaultPair: ['Hyperstack', 'Nebius'] },
};
const order = Object.values(providerGroups).flatMap(group => group.providers);
export function providerRank(name) {
  const index = order.indexOf(name);
  return index < 0 ? order.length : index;
}
export const providerGroupLabel = name => Object.values(providerGroups).find(group => group.providers.includes(name))?.label || '분류 미확인';

export const defaultChipModel = 'B300';
const chipOrder = ['VR200', 'B300', 'GB300', 'B200', 'GB200', 'H200', 'H100'];
/** 화면에 보여 줄 모델 순서 */
export function chipModels(models) {
  const available = [...new Set(models)];
  return chipOrder.filter(model => available.includes(model)).concat(available.filter(model => !chipOrder.includes(model)));
}
export const distinctCount = (rows, key) => new Set(rows.map(r => r[key]).filter(x => x != null)).size;
export const selectOptions = (rows, key) => [['ALL', '전체'], ...[...new Set(rows.map(r => r[key]).filter(Boolean))].sort().map(x => [String(x), String(x)])];
