// Spring 응답 형식: { isSuccess, code, message, result, meta }
// 기존 화면은 /api/v1 만 사용한다(레거시 호환 /api/* 는 배포 환경에 없다).

export class ApiError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/** 본문(JSON)을 그대로 돌려준다. 기존 모듈(spring-*.js)이 쓰는 request 함수 형식. */
export async function requestJson(path, { method = 'GET', body, signal, headers = {} } = {}) {
  const init = { method, headers: { Accept: 'application/json', ...headers }, signal };
  if (body !== undefined) {
    init.method = method === 'GET' ? 'POST' : method;
    init.headers['Content-Type'] = 'application/json';
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(path, init);
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('서버에 연결하지 못했습니다. 네트워크 상태를 확인해 주세요.');
  }
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(json?.message || `서버 오류 (${response.status})`, { status: response.status, code: json?.code });
  }
  return json;
}

/** 기존 화면의 api(path, body) 와 같은 호출 방식: body 가 있으면 POST. */
export const api = (path, body) => requestJson(path, body === undefined ? {} : { body });

export async function apiGet(path, { signal } = {}) {
  const body = await requestJson(path, { signal });
  if (!body?.isSuccess) {
    throw new ApiError(body?.message || '응답을 확인할 수 없습니다.', { code: body?.code });
  }
  return body.result;
}

export async function apiPost(path, payload, { signal } = {}) {
  const body = await requestJson(path, { body: payload, signal });
  if (!body?.isSuccess) {
    throw new ApiError(body?.message || '응답을 확인할 수 없습니다.', { code: body?.code });
  }
  return body.result;
}

export function summarizeCatalog(catalog) {
  return {
    models: catalog?.models?.length ?? 0,
    providers: catalog?.providers?.length ?? 0,
    regions: catalog?.regions?.length ?? 0,
  };
}
