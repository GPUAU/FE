/* 가격 질의 챗봇(query-agent, GPUAU/AI) 연결.
   챗봇 패널(spring-copilot.js)의 질문을 모두 이쪽(/query/v1/messages, SSE)으로 보낸다. SSE 읽기·답변 그리기를 여기 모은다. */
(function (root) {
  'use strict';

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
          else if (event.type === 'done') out.answer = event.answer || '';
          else if (event.type === 'error') throw new Error(event.message || 'AI 분석 중 오류가 발생했습니다.');
        }
        if (done) { finished = true; break; }
      }
    } finally {
      if (!finished) reader.cancel?.().catch?.(() => {});  // 오류로 빠져나오면 연결을 닫는다(서버도 그래프를 멈춘다)
    }
    if (out.answer === null) throw new Error('AI 분석 응답이 끝까지 오지 않았습니다. 다시 시도하세요.');
    return out;
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function safeUrl(url) {
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
    } catch { return null; }
  }

  function inline(text) {
    const links = [];  // 링크는 자리표시로 빼 두고 굵게 처리 뒤 되돌린다(URL 안의 ** 보호)
    const marked = escapeHtml(text).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, label, url) => {
      const href = safeUrl(url.replace(/&amp;/g, '&'));
      links.push(href ? { label, href } : { label });
      return `\u0000${links.length - 1}\u0000`;
    });
    return marked.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\u0000(\d+)\u0000/g, (all, i) => {
      const link = links[Number(i)];
      const label = link.label.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
      return link.href ? `<a href="${escapeHtml(link.href)}" target="_blank" rel="noopener noreferrer">${label}</a>` : label;
    });
  }

  /** 답변 마크다운(굵게·링크·표·목록·문단)을 HTML로. 원문은 모두 이스케이프한다. */
  function renderMarkdown(text) {
    const lines = String(text || '').split('\n');
    const cells = row => row.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());
    let html = '';
    for (let i = 0; i < lines.length;) {
      if (/^\s*\|/.test(lines[i])) {
        const rows = [];
        while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
        const body = rows.filter((row, j) => !(j === 1 && /^[\s|:-]+$/.test(row)));
        html += `<div class="tw"><table><thead><tr>${cells(body[0]).map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead>`
          + `<tbody>${body.slice(1).map(r => `<tr>${cells(r).map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
        continue;
      }
      const line = lines[i++];
      if (!line.trim()) continue;
      html += /^\s*[-•·]\s/.test(line) ? `<p class="bul">${inline(line.trim())}</p>` : `<p>${inline(line)}</p>`;
    }
    return html;
  }

  function kst(iso) {
    const time = new Date(iso);
    return Number.isNaN(time.getTime()) ? null
      : new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' }).format(time) + ' KST';
  }

  /** metadata의 출처·수집 시각(제목 + 목록). */
  function renderSources(metadata) {
    const sources = metadata?.sources || [];
    if (!sources.length) return '';
    const items = sources.map(source => {
      const href = safeUrl(source.url);
      const label = escapeHtml(SOURCE_TYPE[source.source_type] || source.source_type || '출처 원문');
      const link = href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a>` : label;
      return `<li><b>${escapeHtml(source.provider)}</b> · ${link}</li>`;
    });
    const range = metadata.collected_at;
    const from = range && kst(range.min), to = range && kst(range.max);
    const when = from ? `<small>수집 시각 ${escapeHtml(from === to ? from : `${from} ~ ${to}`)}</small>` : '';
    const more = metadata.sources_truncated ? '<small>출처가 많아 일부만 표시합니다.</small>' : '';
    return `<h4>출처·수집 시각</h4><ul>${items.join('')}</ul>${when}${more}`;
  }

  function frame(body) {
    return `<div class="hd"><span class="route">AI 분석</span></div><div class="md">${body}</div>`;
  }

  /**
   * reply 요소에 query-agent 답을 그린다(진행 단계 → 스트리밍 답변 → 출처).
   * options: threadId, onUpdate(스크롤 등), fetcher.
   * 반환: { threadId }. 실패하면 Error를 던진다(패널이 오류 문구를 보여 준다).
   */
  async function answer(reply, message, options = {}) {
    const update = () => options.onUpdate?.();
    let text = '';
    reply.innerHTML = frame('<p class="muted">질문 이해 중…</p>');
    update();
    const result = await ask(String(message).slice(0, MAX_MESSAGE), options.threadId, {
      step(label) { if (!text) { reply.innerHTML = frame(`<p class="muted">${escapeHtml(label)} 중…</p>`); update(); } },
      token(piece) { text += piece; reply.innerHTML = frame(renderMarkdown(text)); update(); }
    }, options.fetcher);
    const expired = result.expired && options.threadId
      ? '<p class="muted">이전 대화가 만료돼 새 대화로 답했습니다. 앞의 조건이 필요하면 다시 적어 주세요.</p>' : '';
    const finalText = result.answer || text;
    const chart = root.GpuResultChart?.render(result.result, { answerText: finalText }) || '';  // 그래프 모듈이 없으면 그냥 답변만
    reply.innerHTML = frame(expired + renderMarkdown(finalText) + chart + renderSources(result.metadata));
    root.GpuResultChart?.wire(reply);
    update();
    return { threadId: result.threadId };
  }

  root.GpuQueryAgent = { parseEvents, ask, renderMarkdown, renderSources, answer };
})(typeof window !== 'undefined' ? window : globalThis);
