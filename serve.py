"""Serve the built Vue site with local service proxies. Use --legacy for a comparison."""
import argparse
import re
import subprocess
from functools import partial
from http.client import HTTPException
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from os import environ
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
WEB = ROOT / 'web'
DIST = WEB / 'dist'
STATIC = ROOT / 'docker_erd_20261117/app/web/static'
SPRING = environ.get('GPU_SPRING_BASE_URL', 'http://127.0.0.1:18092').rstrip('/')
LEGACY = environ.get('GPU_LEGACY_BASE_URL', 'http://127.0.0.1:18093').rstrip('/')
COST_AGENT = environ.get('GPU_COST_AGENT_BASE_URL', environ.get('GPU_COST_AGENT_URL', 'http://127.0.0.1:18096')).rstrip('/')
QUERY_AGENT = environ.get('GPU_QUERY_AGENT_BASE_URL', environ.get('GPU_QUERY_AGENT_URL', 'http://127.0.0.1:18097')).rstrip('/')
AGENT_SESSION_PATH = '/api/v1/agent-sessions/'
AGENT_SESSION_ROUTE = re.compile(AGENT_SESSION_PATH + r'[A-Za-z0-9_-]{1,100}')
REPORT_GET = re.compile(r'/agent/v1/agent/(?:jobs/[A-Za-z0-9_-]+|sessions/[A-Za-z0-9_-]+(?:/report\.(?:html|xlsx))?)')
REPORT_POST = re.compile(r'/agent/v1/agent/(?:jobs|sessions(?:/[A-Za-z0-9_-]+/answer)?)')


def frontend(legacy=False):
    if legacy:
        return STATIC
    index = DIST / 'index.html'
    if index.exists():
        built = index.stat().st_mtime_ns
        inputs = [WEB / name for name in ('index.html', 'package.json', 'package-lock.json', 'vite.config.js')]
        for directory in ('src', 'public'):
            inputs.extend(p for p in (WEB / directory).rglob('*') if p.is_file())
        if all(p.stat().st_mtime_ns <= built for p in inputs):
            return DIST
    # A current build can be served without invoking Node.
    try:
        installed = WEB / 'node_modules/.package-lock.json'
        if not installed.is_file() or installed.stat().st_mtime_ns < (WEB / 'package-lock.json').stat().st_mtime_ns:
            subprocess.run(['npm', 'ci', '--no-audit', '--no-fund'], cwd=WEB, check=True)
        subprocess.run(['npm', 'run', 'build'], cwd=WEB, check=True)
    except FileNotFoundError:
        raise SystemExit('Vue 빌드에 필요한 npm을 찾지 못했습니다. Node.js와 npm을 설치해 주세요.') from None
    except subprocess.CalledProcessError as error:
        raise SystemExit(f'Vue 빌드 준비 실패 (종료 코드 {error.returncode}).') from None
    return DIST


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--legacy', action='store_true', help='기존 정적 화면을 비교용으로 실행')
    return parser.parse_args()


class Handler(SimpleHTTPRequestHandler):
    legacy = False
    open_request = staticmethod(urlopen)

    def api_target(self, path):
        if path.startswith('/api/'):
            host = SPRING if path.startswith('/api/v1/') else LEGACY
            return host + self.path if host else None
        if path.startswith('/query/'):
            return QUERY_AGENT + self.path.removeprefix('/query') if QUERY_AGENT else None
        return COST_AGENT + self.path.removeprefix('/agent') if COST_AGENT else None

    def upstream_headers(self):
        return {key: self.headers[key] for key in ('Content-Type', 'Accept', 'X-Settings-Token') if self.headers.get(key)}

    def proxy(self):
        path = urlsplit(self.path).path
        target = self.api_target(path)
        if not target:
            self.send_error(503, 'Backend unavailable')
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
        except ValueError:
            self.send_error(400, 'Invalid Content-Length')
            return
        if length < 0:
            self.send_error(400, 'Invalid Content-Length')
            return
        limit = (25 if path.startswith('/agent/') else 2) * 1024 * 1024
        if length > limit:
            self.send_error(413, 'Request body too large')
            return
        body = self.rfile.read(length) if length else None
        request = Request(target, data=body, headers=self.upstream_headers(), method=self.command)
        try:
            response = self.open_request(request, timeout=300 if path.startswith('/agent/') else 120)
        except HTTPError as error:
            response = error
        except (URLError, TimeoutError):
            self.send_error(502, 'Backend unavailable')
            return
        with response:
            self.send_response(response.status)
            for key in ('Content-Type', 'Content-Disposition', 'Content-Length'):
                if response.headers.get(key):
                    self.send_header(key, response.headers[key])
            self.end_headers()
            # HTTP/1.0 closes the response when its body has no length. read1 also
            # forwards SSE tokens immediately when the upstream uses chunked encoding.
            if self.command != 'HEAD' and response.status not in (204, 304):
                try:
                    while chunk := response.read1(64 * 1024):
                        self.wfile.write(chunk)
                        self.wfile.flush()
                except (OSError, HTTPException):
                    self.close_connection = True

    def log_request(self, code='-', size='-'):
        if getattr(self, 'path', '').startswith(AGENT_SESSION_PATH):
            self.log_message('"%s %s[redacted] %s" %s %s',
                             self.command, AGENT_SESSION_PATH, self.request_version, code, size)
        else:
            super().log_request(code, size)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def route_file(self):
        path = urlsplit(self.path).path
        if self.legacy:
            if path in ('/', '/index.html'):
                self.path = '/index-erd.html'
            elif path.startswith('/static/'):
                self.path = self.path[len('/static'):]
            elif path.rstrip('/') == '/public-data':
                self.path = '/public-data.html'
            return True
        if path == '/favicon.ico':
            self.path = '/static/favicon.ico'
            return True
        public_data = path.rstrip('/') in ('/public-data', '/public-data.html', '/static/public-data', '/static/public-data.html')
        old_entry = path.rstrip('/') in ('/legacy', '/index-erd.html', '/static/index-erd.html', '/static/index.html', '/app') or path.startswith('/app/')
        if public_data or old_entry:
            self.send_response(302)
            self.send_header('Location', '/#/trend' if public_data else '/')
            self.end_headers()
            return False
        return True

    def do_GET(self):
        path = urlsplit(self.path).path
        if REPORT_GET.fullmatch(path) or path.startswith('/api/'):
            return self.proxy()
        if self.route_file():
            return super().do_GET()

    def do_HEAD(self):
        if self.route_file():
            return super().do_HEAD()

    def do_POST(self):
        path = urlsplit(self.path).path
        if path.startswith('/api/') or REPORT_POST.fullmatch(path) or path == '/query/v1/messages':
            return self.proxy()
        self.send_error(404)

    def do_DELETE(self):
        if AGENT_SESSION_ROUTE.fullmatch(urlsplit(self.path).path):
            return self.proxy()
        self.send_error(404)


if __name__ == '__main__':
    Handler.legacy = arguments().legacy
    directory = frontend(Handler.legacy)
    host = environ.get('GPU_FE_HOST', '127.0.0.1')
    port = int(environ.get('GPU_FE_PORT', '18091'))
    print(f'화면: http://{host}:{port}', flush=True)
    with ThreadingHTTPServer((host, port), partial(Handler, directory=str(directory))) as server:
        server.serve_forever()
