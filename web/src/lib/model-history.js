// 모델별 가격 이력 (기존 signature.js sgModelHistory/signatureSpringHistory).
// 화면은 한 번에 한 모델만 그리므로 모델 하나씩 받아 둔다.
import { requestJson } from '../api/client.js';
import { marketCatalog } from './market-data.js';
import { mapSeries } from './spring-history-adapter.js';
import { fetchHistory } from './spring-history-client.js';

const historyBy = new Map();

async function springHistory(model) {
  const end = new Date(), from = new Date(end.getTime() - 730 * 86400000).toISOString();
  const series = model ? await fetchHistory(requestJson, model.id, from, end.toISOString(), true) : [];
  return { history: mapSeries(series), end };
}

export async function modelHistory(name, catalog) {
  catalog ||= await marketCatalog();
  if (!historyBy.has(name)) {
    const model = catalog.models.find(item => item.name === name);
    const pending = springHistory(model);
    historyBy.set(name, pending);
    pending.catch(() => { if (historyBy.get(name) === pending) historyBy.delete(name); });
  }
  return { ...await historyBy.get(name), catalog };
}

export function resetModelHistory() {
  historyBy.clear();
}
