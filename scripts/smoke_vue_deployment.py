"""Check the nginx image and the Vue routes in a headless Chrome browser.

Run with the image serving localhost:8080 and ChromeDriver on PATH.
"""

import json
import os
import subprocess
import sys
import time
from contextlib import contextmanager
from html.parser import HTMLParser
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen

ORIGIN = os.environ.get("SMOKE_ORIGIN", "http://127.0.0.1:8080").rstrip("/")
DRIVER = "http://127.0.0.1:9515"


class EntryAssets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.modules = []
        self.stylesheets = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script" and attrs.get("type") == "module":
            self.modules.append(attrs["src"])
        if tag == "link" and attrs.get("rel") == "stylesheet":
            self.stylesheets.append(attrs["href"])


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def check_http():
    with urlopen(ORIGIN, timeout=5) as response:
        index = response.read()
        assert "no-cache" in response.headers["Cache-Control"]
    assets = EntryAssets()
    assets.feed(index.decode())
    assert assets.modules and assets.stylesheets, "Vue build assets missing from entry HTML"
    with urlopen(ORIGIN + "/index.html", timeout=5) as response:
        assert response.read() == index
    for paths, mime_types in [
        (assets.modules, {"text/javascript", "application/javascript"}),
        (assets.stylesheets, {"text/css"}),
    ]:
        for path in paths:
            assert path.startswith("/assets/"), path
            with urlopen(ORIGIN + path, timeout=5) as response:
                assert response.headers.get_content_type() in mime_types, path
                assert response.read(40).strip(), path

    opener = build_opener(NoRedirect)
    redirects = {
        "/app": "/", "/app/": "/", "/legacy/": "/", "/index-erd.html": "/",
        "/static/index-erd.html": "/", "/public-data": "/#/trend",
        "/static/public-data.html": "/#/trend",
    }
    for path, target in redirects.items():
        try:
            opener.open(ORIGIN + path, timeout=5)
        except HTTPError as error:
            assert error.code in (301, 302, 307, 308), (path, error.code)
            assert urljoin(ORIGIN, error.headers["Location"]) == ORIGIN + target, (path, error.headers)
        else:
            raise AssertionError(f"Expected redirect from {path}")
    for path in ("/static/app.js", "/assets/missing-smoke-asset.js"):
        try:
            urlopen(ORIGIN + path, timeout=5)
        except HTTPError as error:
            assert error.code == 404, (path, error.code)
        else:
            raise AssertionError(f"Unexpected asset or HTML fallback at {path}")
    print("nginx entry, compiled assets and compatibility redirects OK", flush=True)


def webdriver(path, data=None, method=None):
    body = None if data is None else json.dumps(data).encode()
    request = Request(DRIVER + path, data=body, method=method, headers={"Content-Type": "application/json"})
    try:
        with urlopen(request, timeout=15) as response:
            return json.load(response)["value"]
    except HTTPError as error:
        raise RuntimeError(error.read().decode()) from error


@contextmanager
def chrome():
    with subprocess.Popen(["chromedriver", "--port=9515"], stdout=sys.stderr) as driver:
        try:
            deadline = time.monotonic() + 10
            while True:
                try:
                    if webdriver("/status")["ready"]:
                        break
                except URLError:
                    if driver.poll() is not None:
                        raise
                if time.monotonic() >= deadline:
                    raise TimeoutError("ChromeDriver did not become ready")
                time.sleep(0.1)
            options = {"args": ["--headless=new", "--disable-dev-shm-usage", "--no-sandbox"]}
            session = webdriver("/session", {"capabilities": {"alwaysMatch": {
                "browserName": "chrome", "goog:chromeOptions": options,
                "goog:loggingPrefs": {"browser": "ALL"},
            }}})
            base = "/session/" + session["sessionId"]
            try:
                yield base
            finally:
                webdriver(base, method="DELETE")
        finally:
            driver.terminate()


def check_routes(base):
    # These elements render independently of upstream availability. Smoke tests
    # run on the bundled production entry with no credentials or external data.
    routes = [
        ("/", "/home", "#v-home"),
        ("/#catalog/models/B300", "/catalog/models/B300", "#v-catalog"),
        ("/#/dashboard/general/aws-oracle", "/dashboard/general/aws-oracle", "#v-dashboard"),
        ("/public-data", "/trend", "#v-trend"),
        ("/#discounts", "/discounts", "#v-discounts"),
        ("/#cost", "/cost", "#costAgentHost > *"),
        ("/#cost/simulation", "/cost/simulation", "#reportSensitivityHost > *"),
        ("/#forecast", "/cost/forecast", "#costForecastHost #mfsRun"),
        ("/#bizcase", "/bizcase", "#v-bizcase"),
        ("/#decision", "/decision", "#v-decision"),
        ("/legacy/#agent", "/agent", "#v-agent"),
    ]
    for location, expected, selector in routes:
        webdriver(base + "/url", {"url": ORIGIN + location})
        deadline = time.monotonic() + 10
        while True:
            matched = webdriver(base + "/execute/sync", {
                "script": "return location.hash === '#' + arguments[0] && !!document.querySelector('#app[data-v-app] ' + arguments[1]);",
                "args": [expected, selector],
            })
            if matched:
                print(f"{location} → #{expected} OK", flush=True)
                break
            if time.monotonic() >= deadline:
                current = webdriver(base + "/url")
                raise AssertionError(f"{location} opened {current}, expected #{expected} with {selector}")
            time.sleep(0.15)
        logs = webdriver(base + "/se/log", {"type": "browser"})
        uncaught = [entry["message"] for entry in logs if entry["level"] == "SEVERE" and entry["source"] == "javascript"]
        assert not uncaught, (location, uncaught)


def check_workspace_motion(base):
    # Sample the actual animations on the first frame of a new Vue view.
    script = """
        const [target, back, done] = arguments;
        const main = document.querySelector('#content');
        const before = main.querySelector(':scope > .view');
        const observer = new MutationObserver(() => {
          const view = main.querySelector(':scope > .view');
          if (!view || view === before) return;
          observer.disconnect();
          requestAnimationFrame(() => {
            const page = view.getAnimations().find(a => a.id === 'workspace-enter');
            const band = document.querySelector('#band');
            done({
              view: view.id,
              duration: page?.effect.getTiming().duration ?? 0,
              banner: !!band?.getAnimations().some(a => a.id === 'workspace-enter'),
              shell: main.getAnimations().length + document.querySelector('.gnb').getAnimations().length,
            });
          });
        });
        observer.observe(main, {childList: true});
        if (back) history.back();
        else location.hash = target;
    """

    def navigate(target, view, duration=460, *, back=False, banner=False):
        actual = webdriver(base + "/execute/async", {"script": script, "args": [target, back]})
        assert actual == {"view": view, "duration": duration, "banner": banner, "shell": 0}, actual

    navigate("/catalog", "v-catalog")
    replayed = webdriver(base + "/execute/sync", {
        "script": """
            const banner = document.querySelector('#gpuExplorer > .gx-hero');
            const enter = banner.getAnimations().find(a => a.animationName === 'catalog-banner-enter');
            const view = document.querySelector('#v-catalog');
            const page = view.getAnimations().find(a => a.id === 'workspace-enter');
            enter.finish();
            document.querySelector('[data-ws-route="catalog"]').click();
            return enter.currentTime === 0 && view.getAnimations().some(a => a.id === 'workspace-enter' && a !== page);
        """,
        "args": [],
    })
    assert replayed, "Selecting the open catalog did not replay its banner"
    navigate("/agent", "v-agent", banner=True)
    navigate("/catalog", "v-catalog", back=True)
    webdriver(base + "/goog/cdp/execute", {"cmd": "Emulation.setEmulatedMedia", "params": {
        "features": [{"name": "prefers-reduced-motion", "value": "reduce"}],
    }})
    navigate("/agent", "v-agent", duration=0)
    print("Vue page entrance, catalog replay, history and reduced motion OK", flush=True)


if __name__ == "__main__":
    check_http()
    with chrome() as session_base:
        check_routes(session_base)
        check_workspace_motion(session_base)
