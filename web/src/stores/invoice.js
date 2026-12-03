// The active invoice session belongs to the browser tab. A pending answer can finish
// while the user inspects another route. Reset invalidates only the preceding run.
import { reactive } from 'vue';
import { acceptCost, invalidateCost } from './quote.js';
import { saveCostReport } from './cost-report.js';
import { reportBasis } from '../lib/report-sensitivity.js';
import { createProgressPlayback } from '../lib/agent-progress-playback.js';
import { boardAt, eventDelay, fileLabel, isIssue, jobProgressText, pendingSession, sendAnswer, startSession } from '../lib/invoice.js';

export const invoice = reactive({
  session: null, display: null, waiting: false, error: '', serverHint: '',
  feed: [], issues: [], replaying: false, playbackStatus: '', paused: false,
  elapsed: 0, since: null
});
let sequence = 0;
let mounted = false;
let playback = null;

function stopPlayback() {
  playback?.stop();
  playback = null;
  invoice.replaying = false;
  invoice.paused = false;
  invoice.display = null;
}
export function setInvoiceMounted(value) {
  mounted = value;
  if (!value && invoice.replaying) stopPlayback();
}
export const nextEvent = () => playback?.next();
export const togglePlayback = () => playback?.toggle();

export function resetInvoice() {
  sequence++;
  stopPlayback();
  Object.assign(invoice, { session: null, waiting: false, error: '', serverHint: '', feed: [], issues: [], elapsed: 0, since: null });
  invalidateCost();
  saveCostReport(null);
}
function showResult(previous, next) {
  invoice.session = next;
  if (next.step === 'DONE' && next.simulation) {
    acceptCost(next.simulation);
    saveCostReport(reportBasis(next));
  }
  const events = (next.events || []).slice(previous.events?.length || 0);
  invoice.issues = events.filter(isIssue);
  if (!events.length || !mounted) return;
  let board = previous.board;
  invoice.replaying = true;
  invoice.feed = [];
  playback = createProgressPlayback({
    events, delayFor: eventDelay, immediate: matchMedia('(prefers-reduced-motion: reduce)').matches,
    active: () => !document.hidden,
    onEvent(event) {
      invoice.feed.push(event);
      board = boardAt(board, next, event);
      invoice.display = { ...next, step: event.step, board, question: null };
    },
    onState({ paused, phase, seconds }) {
      invoice.paused = paused;
      invoice.playbackStatus = paused ? '일시정지됨' : phase === 'reading' ? seconds + '초 후 다음 단계로 이동' : '처리 내역 표시 중';
      if (phase === 'reading') invoice.display = next;
    },
    onComplete: stopPlayback
  });
}
async function request(previous, load) {
  if (invoice.waiting) return;
  const token = ++sequence;
  invoice.waiting = true;
  invoice.error = '';
  invoice.serverHint = '';
  invoice.since = Date.now();
  invoice.display = { ...previous, question: null, board: previous.board.map(b => b.key === previous.step ? { ...b, status: 'RUNNING' } : b) };
  try {
    const next = await load(token);
    if (token !== sequence) return;
    if (!next?.id || !Array.isArray(next.board)) throw new Error('분석 결과를 읽지 못했어요. 다시 시도해 주세요.');
    invoice.display = null;
    showResult(previous, next);
  } catch (error) {
    if (token !== sequence) return;
    invoice.error = error.message;
    invoice.display = null;
  } finally {
    if (token === sequence) {
      invoice.elapsed += Date.now() - invoice.since;
      invoice.since = null;
      invoice.waiting = false;
    }
  }
}
export function beginInvoice(files) {
  if (!files.length || invoice.waiting) return;
  resetInvoice();
  const previous = pendingSession(fileLabel(files), {});
  return request(previous, token => startSession(files, {}, fetch, {
    cancelled: () => token !== sequence,
    onProgress(job) { if (token === sequence) invoice.serverHint = jobProgressText(job); }
  }));
}
export function answerInvoice(answer) {
  const session = invoice.session;
  if (session?.question?.id !== answer.question_id || invoice.replaying) return;
  return request(session, () => sendAnswer(session.id, answer));
}
