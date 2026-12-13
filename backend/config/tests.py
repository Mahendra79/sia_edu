import gzip

from django.http import HttpResponse
from django.test import RequestFactory, SimpleTestCase

from config.middleware import TextOnlyGZipMiddleware


class TextOnlyGZipMiddlewareTests(SimpleTestCase):
    def _process(self, response, accept_encoding="gzip, deflate, br"):
        request = RequestFactory().get("/", HTTP_ACCEPT_ENCODING=accept_encoding)
        middleware = TextOnlyGZipMiddleware(lambda _request: response)
        return middleware(request)

    def test_json_response_is_compressed(self):
        body = b'{"items": [' + b'{"title": "Quantum lesson"},' * 50 + b"{}]}"
        response = self._process(HttpResponse(body, content_type="application/json"))

        self.assertEqual(response["Content-Encoding"], "gzip")
        self.assertLess(len(response.content), len(body))
        self.assertEqual(gzip.decompress(response.content), body)

    def test_pdf_response_is_not_compressed(self):
        body = b"%PDF-1.7 " + b"x" * 1000
        response = self._process(HttpResponse(body, content_type="application/pdf"))

        self.assertFalse(response.has_header("Content-Encoding"))
        self.assertEqual(response.content, body)

    def test_partial_range_response_is_not_compressed(self):
        partial = HttpResponse(b"x" * 1000, content_type="text/plain", status=206)
        partial["Content-Range"] = "bytes 0-999/5000"
        response = self._process(partial)

        self.assertFalse(response.has_header("Content-Encoding"))

    def test_client_without_gzip_support_gets_plain_json(self):
        body = b'{"a": "' + b"b" * 500 + b'"}'
        response = self._process(HttpResponse(body, content_type="application/json"), accept_encoding="identity")

        self.assertFalse(response.has_header("Content-Encoding"))
        self.assertEqual(response.content, body)
