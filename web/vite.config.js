import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// Vue 앱이 사이트 전체(/)를 맡는다. 이미지·글꼴은 public/static/ 에 두어 기존 /static/... 주소를 그대로 쓴다.
// 개발 서버는 Spring(/api/v1), 원가 에이전트(/agent), 가격 질의 에이전트(/query)로 요청을 넘긴다.
const spring = process.env.GPU_SPRING_BASE_URL || 'http://127.0.0.1:18092';
const costAgent = process.env.GPU_COST_AGENT_URL || 'http://127.0.0.1:18096';
const queryAgent = process.env.GPU_QUERY_AGENT_URL || 'http://127.0.0.1:18097';

export default defineConfig({
  base: '/',
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      '/api/v1': spring,
      // '/agent/' 처럼 끝에 / 를 붙여, Copilot 화면 주소 /agent 는 프록시하지 않고 앱이 연다
      '/agent/': { target: costAgent, rewrite: path => path.replace(/^\/agent/, '') },
      '/query/': { target: queryAgent, rewrite: path => path.replace(/^\/query/, '') },
    },
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    chunkSizeWarningLimit: 900,
  },
});
