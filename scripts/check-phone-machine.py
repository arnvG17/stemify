"""Exercise one isolated server locally with a supplied model, FFmpeg and MP3."""
import io
import os
import json
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import threading
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError
import wave

model, ffmpeg, sample = map(Path, sys.argv[1:])
content = sample.read_bytes()
secret = secrets.token_hex(32)
os.environ['STEMIFY_JOB_SECRET'] = secret
os.environ['STEMIFY_UPLOAD_BYTES'] = str(len(content))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'deploy' / 'phone'))
import serve
from separate import separate

serve.session = serve.model(model)
serve.separate = lambda *args: separate(*args, ffmpeg=ffmpeg)
http = serve.ThreadingHTTPServer(('127.0.0.1', 0), serve.Handler)
threading.Thread(target=http.serve_forever, daemon=True).start()


def call(path, body=None, auth=secret):
    req = Request(f'http://127.0.0.1:{http.server_port}/' + path, data=body,
                  headers={'Authorization': 'Bearer ' + auth})
    try:
        with urlopen(req, timeout=15) as res:
            return res.status, res.read()
    except HTTPError as exc:
        return exc.code, b''


try:
    assert call('upload', content, auth='wrong')[0] == 403
    assert call('Vocals.mp3')[0] == 410
    assert call('upload', content)[0] == 202
    assert call('upload', content)[0] == 409
    start = time.monotonic()
    while time.monotonic() - start < 900:
        state = json.loads(call('status')[1])['state']
        assert state != 'failed'
        if state == 'ready':
            break
        time.sleep(.25)
    assert state == 'ready' and not serve.source.exists()
    durations = []
    for stem in ('Vocals', 'Instrumental'):
        with wave.open(io.BytesIO(call(stem + '.wav')[1])) as wav:
            durations.append(wav.getnframes() / wav.getframerate())
        mp3 = call(stem + '.mp3')[1]
        decoded = subprocess.check_output([str(ffmpeg), '-loglevel', 'error', '-i', 'pipe:0',
                                          '-f', 's16le', '-ar', '44100', '-ac', '2', 'pipe:1'], input=mp3)
        durations.append(len(decoded) / (4 * 44100))
    assert min(durations) > 0 and max(durations) - min(durations) < .1
    serve.deadline = time.monotonic() - 1
    assert call('Instrumental.mp3')[0] == 410
    serve.cleanup()
    assert not serve.root.exists()
    print('All four exports passed', durations, 'elapsed', round(time.monotonic() - start, 1))
finally:
    http.shutdown()
    http.server_close()
    shutil.rmtree(serve.root, ignore_errors=True)
