/* 챗봇 패널: 질문을 모두 query-agent(GPUAU/AI, query-agent-client.js)로 보낸다.
   BE 규칙 기반 조회(/api/v1/agent-messages)는 패널에서 더 부르지 않는다.
   BE 엔드포인트와 spring-analysis.js의 askPrice는 그대로 둔다(나중에 장애 대체 응답으로 쓸 수 있게). */
const copilotExamples = [
  'B300 온디맨드 가격 범위와 출처 알려줘',
  '미국 H100 온디맨드 최저가 사업자는?',
  'H100 1년 약정은 온디맨드보다 얼마나 싸?',
  '지난 일주일 B200 가격 변동 알려줘'
];
const copilotWelcome = $('#agentWelcome');
let copilotBusy = false;
// query-agent 대화 ID. '새 대화'를 누를 때까지 후속 질문이 같은 대화로 이어진다
let queryAgentThreadId = null;

function syncCopilotControls() {
  $('#agentReset').disabled = copilotBusy || !state.hist.length;
  document.querySelectorAll('#askForm button[type="submit"], #exQs button, #histQs button, #feed [data-welcome-ask]')
    .forEach(button => { button.disabled = copilotBusy; });
}

RENDER.agent = () => {
  $('#agentDesc').textContent = '수집한 GPU 임대 가격(온디맨드·스팟·약정, 가격 이력, 할인율, 사양)을 질문으로 확인합니다.';
  $('#exQs').innerHTML = copilotExamples
    .map(message => `<button type="button" class="qbtn" data-q="${esc(message)}">${esc(message)}</button>`)
    .join('');
  $('#usageBox').textContent = '후속 질문에는 앞서 말한 조건이 이어집니다. 조건을 처음부터 설정하려면 ‘새 대화’를 누르세요. '
    + 'AI가 조회 SQL을 만들어 답하므로 답변까지 시간이 걸릴 수 있습니다.';
  renderHist();
  syncCopilotControls();
};

function inMiniWindow(feed) {
  return Boolean(feed.closest('#agentMiniWindow, #agentEmbeddedPanel'));
}

async function askCopilot(text) {
  const message = text.trim();
  if (!message || copilotBusy) return;

  const feed = $('#feed');
  if (!feed) return;
  copilotBusy = true;
  $('#agentSessionStatus').textContent = '';
  $('#agentWelcome')?.remove();
  const question = document.createElement('div');
  question.className = 'msg-u';
  question.textContent = message;
  const reply = document.createElement('div');
  reply.className = 'msg-a';
  reply.setAttribute('aria-live', 'polite');
  reply.textContent = '질문 이해 중…';
  feed.append(question, reply);
  if (inMiniWindow(feed)) feed.scrollTop = feed.scrollHeight;
  state.hist.unshift(message);
  renderHist();
  syncCopilotControls();
  try {
    const out = await GpuQueryAgent.answer(reply, message, {
      threadId: queryAgentThreadId,
      onUpdate() { if (inMiniWindow(feed)) feed.scrollTop = feed.scrollHeight; }
    });
    queryAgentThreadId = out.threadId || queryAgentThreadId;
  } catch (error) {
    reply.textContent = error.message;
  } finally {
    copilotBusy = false;
    syncCopilotControls();
  }
  // Keep async replies inside the mini window; never scroll the underlying page.
  if (inMiniWindow(feed)) {
    feed.scrollTop = feed.scrollHeight;
  } else if (feed.getClientRects().length) {
    reply.scrollIntoView({ block: 'nearest' });
  }
}

/** 새 대화. query-agent 대화는 서버에서 30분 뒤 만료되므로 지울 요청이 없다. */
function resetCopilot() {
  if (copilotBusy || !state.hist.length) return;
  queryAgentThreadId = null;
  state.hist.length = 0;
  $('#feed').replaceChildren(copilotWelcome);
  renderHist();
  const input = $('#askIn');
  input.value = '';
  input.focus();
  $('#agentSessionStatus').textContent = '새 대화를 시작할 수 있습니다.';
  syncCopilotControls();
}

$('#askForm').addEventListener('submit', event => {
  if (!copilotBusy) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}, true);
// Bind immediately as the embedded mini window does not wait for workspace metadata.
$('#askForm').onsubmit = event => {
  event.preventDefault();
  if (copilotBusy) return;
  const input = $('#askIn');
  if (!input.value.trim()) return;
  const message = input.value;
  input.value = '';
  askCopilot(message);
};
$('#agentReset').onclick = resetCopilot;
ask = askCopilot;
