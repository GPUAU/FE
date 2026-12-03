"""Exercise the actual request handlers without a listener or external services."""
import io
import tempfile
import unittest
from http import HTTPStatus
from pathlib import Path
from unittest.mock import patch

import preview_local
import serve


class Connection:
    def __init__(self, command, path, data=b'', headers=''):
        self.input = io.BytesIO(f'{command} {path} HTTP/1.0\r\nContent-Length: {len(data)}\r\n{headers}\r\n'.encode() + data)
        self.output = io.BytesIO()

    def makefile(self, *_args):
        return self.input

    def sendall(self, data):
        self.output.write(data)


def request(handler, conn, directory):
    with patch.object(handler, 'log_message'):
        handler(conn, ('127.0.0.1', 9876), None, directory=directory)
    return conn.output.getvalue()


class PreviewTests(unittest.TestCase):
    def test_vue_entry_and_legacy_bookmarks(self):
        with tempfile.TemporaryDirectory() as directory:
            Path(directory, 'index.html').write_text('vue-root')
            Path(directory, 'index-erd.html').write_text('old-root')
            for handler in (serve.Handler, preview_local.Handler):
                response = request(handler, Connection('GET', '/?cache=1'), directory)
                self.assertTrue(response.endswith(b'vue-root'))
                self.assertIn(b'Location: /#/trend', request(handler, Connection('GET', '/public-data'), directory))
                self.assertIn(b'Location: /\r\n', request(handler, Connection('GET', '/static/index-erd.html'), directory))
                with patch.object(handler, 'legacy', True):
                    self.assertTrue(request(handler, Connection('GET', '/'), directory).endswith(b'old-root'))

    def test_sse_forwarded_before_reading_the_next_event(self):
        for handler, target in ((serve.Handler, serve.QUERY_AGENT + '/v1/messages'),
                                (preview_local.Handler, preview_local.UPSTREAM + '/query/v1/messages')):
            conn = Connection('POST', '/query/v1/messages', b'{"message":"test"}', 'Content-Type: application/json\r\n')
            first, second = b'data: first\n\n', b'data: second\n\n'
            class Events(io.BytesIO):
                status = HTTPStatus.OK
                headers = {'Content-Type': 'text/event-stream'}
                def read1(inner, size=-1):
                    if inner.tell() >= len(first):
                        self.assertIn(first, conn.output.getvalue())
                    return inner.read(len(first))
            def upstream(req, timeout):
                self.assertEqual(req.full_url, target)
                self.assertEqual(req.data, b'{"message":"test"}')
                return Events(first + second)
            with patch.object(handler, 'open_request', staticmethod(upstream)):
                result = request(handler, conn, '.')
            self.assertIn(b'text/event-stream', result)
            self.assertTrue(result.endswith(first + second))

    def test_agent_accepts_multi_file_envelope_and_preserves_multipart(self):
        content_type = 'multipart/form-data; boundary=documents'
        body = b'--documents\r\n' + b'0' * (6 * 1024 * 1024) + b'\r\n--documents--'
        conn = Connection('POST', '/agent/v1/agent/jobs', body, 'Content-Type: ' + content_type + '\r\n')
        class Accepted(io.BytesIO):
            status = HTTPStatus.ACCEPTED
            headers = {'Content-Type': 'application/json'}
        def upstream(req, timeout):
            self.assertEqual(req.data, body)
            self.assertEqual(req.get_header('Content-type'), content_type)
            return Accepted(b'{"jobId":"test"}')
        with patch.object(preview_local.Handler, 'open_request', staticmethod(upstream)):
            self.assertIn(b'202 Accepted', request(preview_local.Handler, conn, '.'))
        too_large = Connection('POST', '/agent/v1/agent/jobs')
        too_large.input = io.BytesIO(b'POST /agent/v1/agent/jobs HTTP/1.0\r\nContent-Length: 26214401\r\n\r\n')
        self.assertIn(b'413 ', request(preview_local.Handler, too_large, '.'))

    def test_workbook_export_keeps_download_name(self):
        class File(io.BytesIO):
            status = HTTPStatus.OK
            headers = {'Content-Disposition': 'attachment; filename=report.xlsx', 'Content-Type': 'application/octet-stream'}
        with patch.object(preview_local.Handler, 'open_request', staticmethod(lambda *a, **k: File(b'PK'))):
            result = request(preview_local.Handler, Connection('GET', '/agent/v1/agent/sessions/demo/report.xlsx'), '.')
        self.assertIn(b'Content-Disposition: attachment; filename=report.xlsx', result)
        self.assertTrue(result.endswith(b'PK'))


if __name__ == '__main__':
    unittest.main()
