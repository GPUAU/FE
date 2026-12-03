import { reactive } from 'vue';
import { ask, frame, MAX_MESSAGE, renderMarkdown, renderSources } from '../lib/query-agent.js';
import { render as renderChart } from '../lib/query-result-chart.js';

// Pricing Copilot 대화 상태 (기존 spring-copilot.js). 질문은 모두 query-agent(/query/v1/messages)로 보낸다.
// 화면(#/agent)과 머리글 패널이 같은 대화를 공유한다. query-agent 대화는 서버에서 30분 뒤 만료된다.
export const copilot = reactive({
  messages: [],          // { id, role: 'user' | 'assistant', text?, html?, error? }
  history: [],           // 최근 질문 (최신이 앞)
  busy: false,
  threadId: null,
  status: '',
});

export const copilotExamples = [
  'B300 온디맨드 가격 범위와 출처 알려줘',
  '미국 H100 온디맨드 최저가 사업자는?',
  'H100 1년 약정은 온디맨드보다 얼마나 싸?',
  '지난 일주일 B200 가격 변동 알려줘',
];

let nextId = 1;
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export async function askCopilot(text) {
  const message = String(text || '').trim();
  if (!message || copilot.busy) return;
  copilot.busy = true;
  copilot.status = '';
  copilot.messages.push({ id: nextId++, role: 'user', text: message });
  const reply = reactive({ id: nextId++, role: 'assistant', html: frame('<p class="muted">질문 이해 중…</p>') });
  copilot.messages.push(reply);
  copilot.history.unshift(message);
  let streamed = '';
  const previousThread = copilot.threadId;
  try {
    const result = await ask(message.slice(0, MAX_MESSAGE), previousThread, {
      step(label) { if (!streamed) reply.html = frame(`<p class="muted">${escapeHtml(label)} 중…</p>`); },
      token(piece) { streamed += piece; reply.html = frame(renderMarkdown(streamed)); },
    });
    const expired = result.expired && previousThread
      ? '<p class="muted">이전 대화가 만료돼 새 대화로 답했습니다. 앞의 조건이 필요하면 다시 적어 주세요.</p>' : '';
    const finalText = result.answer || streamed;
    reply.html = frame(expired + renderMarkdown(finalText) + renderChart(result.result, { answerText: finalText }) + renderSources(result.metadata));
    copilot.threadId = result.threadId || copilot.threadId;
  } catch (error) {
    reply.html = null;
    reply.error = error.message;
  } finally {
    copilot.busy = false;
  }
}

export function resetConversation() {
  if (copilot.busy || !copilot.messages.length) return;
  copilot.threadId = null;
  copilot.messages.splice(0);
  copilot.history.splice(0);
  copilot.status = '새 대화를 시작할 수 있습니다.';
}
