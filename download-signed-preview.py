#!/usr/bin/env python3
"""Download an owned signed preview, identifying Itsends honestly to Cloudflare.

Read JSON {url, outputPath, expectedSha256?} from stdin. Never log the capability.
No credentials, browser impersonation, redirects, overwrite or remote execution.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

USER_AGENT = 'itsends-asset-reader/1.0'
MAX_BYTES = 50 * 1024 * 1024


class PreviewError(Exception):
    pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def download_preview(data, opener=None):
    if not isinstance(data, dict) or set(data) - {'url', 'outputPath', 'expectedSha256'}:
        raise PreviewError('unsupported_fields')
    url = data.get('url', '')
    if not isinstance(url, str) or len(url) > 2048 or any(c.isspace() for c in url):
        raise PreviewError('invalid_preview_url')
    try:
        parsed = urllib.parse.urlsplit(url)
        fields = urllib.parse.parse_qs(parsed.query, strict_parsing=True)
        valid = (parsed.scheme == 'https' and parsed.netloc == 'api.content.solfaia.com'
                 and parsed.path == '/asset-download' and not parsed.fragment
                 and set(fields) == {'token'} and len(fields['token']) == 1
                 and re.fullmatch(r'asset_token_[A-Za-z0-9-]{8,100}', fields['token'][0]))
    except (ValueError, KeyError):
        valid = False
    if not valid:
        raise PreviewError('invalid_preview_url')
    output = data.get('outputPath')
    if not isinstance(output, str) or not Path(output).is_absolute():
        raise PreviewError('absolute_output_path_required')
    expected = data.get('expectedSha256')
    if expected is not None and (not isinstance(expected, str) or not re.fullmatch('[a-f0-9]{64}', expected)):
        raise PreviewError('invalid_expected_sha256')
    path = Path(output)
    # Caller chooses an existing directory. Exclusive/no-follow creation preserves files.
    if path.exists() or path.is_symlink():
        raise PreviewError('output_exists')
    request = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    client = opener or urllib.request.build_opener(NoRedirect())
    try:
        response = client.open(request, timeout=30)
    except urllib.error.HTTPError as error:
        raise PreviewError('preview_http_' + str(error.code)) from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise PreviewError('preview_network_error') from None
    created = False
    try:
        with response:
            if response.status != 200:
                raise PreviewError('preview_http_' + str(response.status))
            content_type = response.headers.get('Content-Type', '').split(';')[0].strip().lower()
            if content_type not in {'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'}:
                raise PreviewError('raster_image_required')
            length = response.headers.get('Content-Length')
            if length and (not length.isdigit() or int(length) > MAX_BYTES):
                raise PreviewError('preview_size_limit')
            flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_NOFOLLOW', 0)
            fd = os.open(path, flags, 0o600)
            created = True
            digest, size = hashlib.sha256(), 0
            with os.fdopen(fd, 'wb') as file:
                while True:
                    chunk = response.read(65536)
                    if not chunk:
                        break
                    size += len(chunk)
                    if size > MAX_BYTES:
                        raise PreviewError('preview_size_limit')
                    digest.update(chunk)
                    file.write(chunk)
            if not size or length and size != int(length):
                raise PreviewError('incomplete_preview')
            sha = digest.hexdigest()
            if expected is not None and sha != expected:
                raise PreviewError('preview_hash_mismatch')
        return {'filePath': str(path), 'sizeBytes': size, 'sha256': sha, 'contentType': content_type,
                'client': USER_AGENT, 'hashVerified': expected is not None}
    except BaseException:
        if created:
            path.unlink(missing_ok=True)
        raise


if __name__ == '__main__':
    try:
        data = json.loads(sys.stdin.read(8193))
        print(json.dumps(download_preview(data)))
    except Exception as error:
        # Do not echo exceptions containing signed URLs, filesystem data or response bodies.
        code = str(error) if isinstance(error, PreviewError) else 'preview_input_or_file_error'
        print(json.dumps({'error': code}), file=sys.stderr)
        sys.exit(1)
