from django.middleware.gzip import GZipMiddleware


# Text responses shrink 70-90% with gzip. Media (video, PDF, images) is already
# compressed, and partial (Range) responses must keep their exact byte offsets.
COMPRESSIBLE_CONTENT_TYPES = (
    "application/json",
    "application/javascript",
    "application/xml",
    "image/svg+xml",
    "text/",
)


class TextOnlyGZipMiddleware(GZipMiddleware):
    """GZip JSON/text API responses to cut Render bandwidth; leave media untouched."""

    def process_response(self, request, response):
        content_type = response.get("Content-Type", "").lower()
        if response.status_code == 206 or response.has_header("Content-Range"):
            return response
        if not content_type.startswith(COMPRESSIBLE_CONTENT_TYPES):
            return response
        return super().process_response(request, response)
