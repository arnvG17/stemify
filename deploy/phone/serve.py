"""Private, single-use sandbox. Only the coordinator can reach the audio."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import hmac
import json
import os
from pathlib import Path
import shutil
import tempfile
import threading
import time
from separate import model, separate

key = 'Bearer ' + os.environ.pop('STEMIFY_JOB_SECRET')
limit = int(os.environ.pop('STEMIFY_UPLOAD_BYTES'))
root = Path(tempfile.mkdtemp())
source = root / 'input'
mutex = threading.RLock()
status = {'state': 'waiting', 'progress': 0}
deadline = time.monotonic() + 150
session = None


def update(state, progress=0, eta=None):
    with mutex:
        status.update(state=state, progress=progress, eta=eta)


def process():
    global deadline
    try:
        separate(session, source, root, update)
        source.unlink(missing_ok=True)
        with mutex:
            deadline = time.monotonic() + 300
            update('ready', 1)
    except Exception:
        source.unlink(missing_ok=True)
        deadline = 0
        update('failed')


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def valid(self):
        return hmac.compare_digest(self.headers.get('Authorization', ''), key)

    def do_POST(self):
        global deadline
        if not self.valid() or self.path != '/upload':
            return self.send_error(403)
        with mutex:
            if status['state'] != 'waiting' or int(self.headers.get('Content-Length', -1)) != limit:
                return self.send_error(409)
            update('uploading')
        try:
            self.connection.settimeout(45)
            remaining = limit
            with source.open('xb') as f:
                while remaining:
                    block = self.rfile.read(min(65536, remaining))
                    if not block:
                        raise ValueError()
                    remaining -= f.write(block)
        except Exception:
            source.unlink(missing_ok=True)
            update('failed')
            return self.send_error(400)
        deadline = time.monotonic() + 900
        update('processing')
        threading.Thread(target=process, daemon=True).start()
        self.send_response(202)
        self.end_headers()

    def do_GET(self):
        if not self.valid():
            return self.send_error(403)
        with mutex:
            remaining = max(0, int((deadline - time.monotonic()) * 1000))
            if self.path == '/status':
                data = json.dumps(dict(status, remainingMs=remaining)).encode()
                self.send_response(200)
                self.send_header('Cache-Control', 'private, no-store')
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(data)
                return
            if remaining <= 0 or status['state'] != 'ready' or self.path not in (
                    '/Vocals.wav', '/Instrumental.wav', '/Vocals.mp3', '/Instrumental.mp3'):
                return self.send_error(410)
            f = (root / self.path[1:]).open('rb')
        with f:
            self.send_response(200)
            self.send_header('Content-Type', 'audio/mpeg' if self.path.endswith('mp3') else 'audio/wav')
            self.send_header('Cache-Control', 'private, no-store')
            self.send_header('Content-Length', str(os.fstat(f.fileno()).st_size))
            self.end_headers()
            shutil.copyfileobj(f, self.wfile)


def cleanup():
    while True:
        time.sleep(1)
        with mutex:
            if time.monotonic() >= deadline:
                update('failed')
                shutil.rmtree(root, ignore_errors=True)
                return


if __name__ == '__main__':
    session = model()
    threading.Thread(target=cleanup, daemon=True).start()
    ThreadingHTTPServer(('0.0.0.0', 8000), Handler).serve_forever()
