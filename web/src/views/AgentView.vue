<script setup>
// Pricing Copilot 화면 (#/agent)
import CopilotPanel from '../components/copilot/CopilotPanel.vue';
import { askCopilot, copilot, copilotExamples } from '../stores/copilot.js';
</script>

<template>
  <div id="dataContext" class="data-context readable-context"><span class="context-demo">공개 피드 기반 가격 · 상품 조건별 참고 비교</span></div>
  <section id="v-agent" class="view">
    <div class="agent copilot-layout">
      <CopilotPanel with-reset :scroll-feed="false" />
      <aside class="side copilot-context">
        <div class="copilot-guide">
          <h3>판단할 때 함께 확인하세요</h3>
          <ol>
            <li><b>조건이 같은가요?</b><span>모델·계약·지역·구성 차이를 확인하세요.</span></li>
            <li><b>언제 수집했나요?</b><span>과거 관측값은 현재 견적과 다를 수 있습니다.</span></li>
            <li><b>근거가 있나요?</b><span>출처 원문과 환산 기준까지 확인하세요.</span></li>
          </ol>
          <a href="#/dashboard">조건을 직접 선택해 비교하기 ↗</a>
        </div>
        <details class="chat-extras">
          <summary>더 많은 질문 예시 <span>⌄</span></summary>
          <div id="exQs" class="qlist">
            <button v-for="example in copilotExamples" :key="example" type="button" class="qbtn" :disabled="copilot.busy" @click="askCopilot(example)">{{ example }}</button>
          </div>
        </details>
        <details class="chat-extras">
          <summary>이번 대화의 질문 <span>⌄</span></summary>
          <div id="histQs" class="qlist">
            <template v-if="copilot.history.length">
              <button v-for="(item, index) in copilot.history.slice(0, 8)" :key="index" type="button" class="qbtn" :disabled="copilot.busy" @click="askCopilot(item)">{{ item }}</button>
            </template>
            <span v-else class="muted">아직 없음</span>
          </div>
        </details>
        <details class="chat-extras">
          <summary>대화 안내 <span>⌄</span></summary>
          <div id="usageBox">후속 질문에는 앞서 말한 조건이 이어집니다. 조건을 처음부터 설정하려면 ‘새 대화’를 누르세요. AI가 조회 SQL을 만들어 답하므로 답변까지 시간이 걸릴 수 있습니다.</div>
        </details>
      </aside>
    </div>
  </section>
</template>
