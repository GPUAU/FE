"""Local integrated preview using the team's deployed API and cost agent."""
import base64
from functools import partial
from getpass import getpass
from http.server import ThreadingHTTPServer
import os
import threading
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen, build_opener, HTTPRedirectHandler
import webbrowser

import serve

UPSTREAM = os.environ.get('GPU_PREVIEW_BACKEND', 'https://u1-3.skala-us.com').rstrip('/')
AUTH = None


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


OPENER = build_opener(NoRedirect)


class Handler(serve.Handler):
    open_request = staticmethod(OPENER.open)

    def api_target(self, path):
        return UPSTREAM + self.path

    def upstream_headers(self):
        headers = super().upstream_headers()
        if AUTH:
            headers['Authorization'] = AUTH
        return headers

    def do_GET(self):
        if self.path.startswith('/agent/'):
            return self.proxy()
        return super().do_GET()

    def do_POST(self):
        if self.path.startswith('/agent/'):
            return self.proxy()
        return super().do_POST()

    def do_PUT(self):
        if self.path.startswith('/agent/v1/bills/'):
            return self.proxy()
        self.send_error(404)


def main():
    global AUTH
    Handler.legacy = serve.arguments().legacy
    directory = serve.frontend(Handler.legacy)
    port = int(os.environ.get('GPU_FE_PORT', '18115'))
    server = ThreadingHTTPServer(('127.0.0.1', port), partial(Handler, directory=str(directory)))
    try:
        try:
            OPENER.open(UPSTREAM + '/agent/health', timeout=10).close()
        except HTTPError as error:
            if error.code == 401:
                print('팀 배포 사이트의 Basic 인증 정보를 입력하세요. 파일에는 저장하지 않습니다.')
                user = input('아이디: ')
                password = getpass('비밀번호: ')
                AUTH = 'Basic ' + base64.b64encode((user + ':' + password).encode()).decode()
                del password
                try:
                    OPENER.open(Request(UPSTREAM + '/agent/health', headers={'Authorization': AUTH}), timeout=10).close()
                except HTTPError as auth_error:
                    if auth_error.code in (401, 403):
                        raise RuntimeError('배포 사이트 인증 실패. 아이디와 비밀번호를 확인하세요.') from None
                    print('원가 에이전트 응답 오류:', auth_error.code)
            else:
                print('원가 에이전트 응답 오류:', error.code)
        except (URLError, TimeoutError):
            print('팀 API 연결을 확인하지 못했습니다. 화면은 열리지만 데이터 조회는 실패할 수 있습니다.')
        if Handler.legacy:
            from montecarlo.launch import ensure_started
            ensure_started()
        url = f'http://127.0.0.1:{port}/' + ('#home' if Handler.legacy else '#/home')
        print('로컬 통합본:', url, flush=True)
        print('종료: Ctrl+C', flush=True)
        threading.Thread(target=lambda: webbrowser.open(url), daemon=True).start()
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
