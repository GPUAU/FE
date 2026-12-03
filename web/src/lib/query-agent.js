// 기존 query-agent-client.js(GpuQueryAgent)를 ES 모듈로 옮겼다. /query/v1/messages(SSE)로 질문한다.


const PATH = '/query/v1/messages';
const MAX_MESSAGE = 1000;  // query-agent 요청 상한
const SOURCE_TYPE = { official_api: '공식 API', official_page: '공식 가격 페이지', aggregator: '제3자 저장본' };

/** SSE 텍스트 조각을 이벤트로. 끝나지 않은 마지막 블록은 rest로 돌려준다. ': keepalive' 주석은 버린다. */
function parseEvents(text) {
  const blocks = text.replace(/\r\n/g, '\n').split('\n\n');
  const rest = blocks.pop();
  const events = [];
  for (const block of blocks) {
    const data = block.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart());
    if (!data.length) continue;
    try { events.push(JSON.parse(data.join('\n'))); } catch { /* 깨진 이벤트는 건너뛴다 */ }
  }
  return { events, rest };
}

/** 질문을 보내고 이벤트를 handlers로 흘린다. 반환: { threadId, answer, metadata, result }. 실패하면 Error. */
async function ask(message, threadId, handlers = {}, fetcher = fetch) {
  let response;
  try {
    response = await fetcher(PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(threadId ? { message, thread_id: threadId } : { message })
    });
  } catch {
    throw new Error('AI 분석 서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.');
  }
  if (!response.ok || !response.body) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.message || 'AI 분석 서버의 조회에 실패했습니다. 잠시 후 다시 시도하세요.');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const out = { threadId, answer: null, metadata: null, result: null, expired: false };
  let buffer = '', finished = false;
  try {
    for (;;) {
      let chunk;
      try { chunk = await reader.read(); } catch {
        throw new Error('AI 분석 응답이 중간에 끊겼습니다. 다시 시도하세요.');
      }
      const { value, done } = chunk;
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const parsed = parseEvents(done ? buffer + '\n\n' : buffer);
      buffer = done ? '' : parsed.rest;
      for (const event of parsed.events) {
        if (event.type === 'start') { out.threadId = event.thread_id || out.threadId; out.expired = Boolean(event.expired); }
        else if (event.type === 'step') handlers.step?.(event.label || '분석 중');
        else if (event.type === 'token') handlers.token?.(event.text || '');
        else if (event.type === 'metadata') out.metadata = event;
        else if (event.type === 'result') out.result = event;  // 조회 결과(columns·rows): 답변 아래 그래프로 (재시도하면 마지막 것)
        else if (event.type === 'done') {
          out.answer = event.answer || '';
          return out;
        }
        else if (event.type === 'error') throw new Error(event.message || 'AI 분석 중 오류가 발생했습니다.');
      }
      if (done) { finished = true; break; }
    }
  } finally {
    if (!finished) reader.cancel?.().catch?.(() => {});  // Stop reading on the terminal event, even if keepalives continue.
  }
  if (out.answer === null) throw new Error('AI 분석 응답이 끝까지 오지 않았습니다. 다시 시도하세요.');
  return out;
}

function safeUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch { return null; }
}

function kst(iso) {
  const time = new Date(iso);
  return Number.isNaN(time.getTime()) ? null
    : new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' }).format(time) + ' KST';
}

export function describeSources(metadata) {
  const items = (metadata?.sources || []).map(source => ({
    provider: source.provider, href: safeUrl(source.url),
    label: SOURCE_TYPE[source.source_type] || source.source_type || '출처 원문',
  }));
  const range = metadata?.collected_at;
  const from = range?.min && kst(range.min), to = range?.max && kst(range.max);
  return { items, when: from && to && from !== to ? `${from} ~ ${to}` : from || to || '' };
}

export { parseEvents, ask, safeUrl, MAX_MESSAGE };
