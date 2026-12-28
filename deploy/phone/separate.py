"""One isolated recording per process. No audio or keys in logs."""
import hashlib
import math
from pathlib import Path
import subprocess
import time
import urllib.request

import numpy as np
import onnxruntime as ort

MODEL = 'https://huggingface.co/aaatmy/uvr-mdx-net-onnx/resolve/1d1cf7c799e578a6ba1167c6ecbb010fe4c92649/Kim_Vocal_2.onnx'
DIGEST = 'ce74ef3b6a6024ce44211a07be9cf8bc6d87728cc852a68ab34eb8e58cde9c8b'
FFT, HOP, FRAMES, BINS = 7680, 1024, 128, 3072
CORE = (FRAMES - 1) * HOP - FFT
STEP = CORE * 3 // 4
WINDOW = np.hanning(FFT + 1)[:-1].astype('f')
RAMP = (np.arange(CORE - STEP, dtype='f') + 1) / (CORE - STEP + 1)


def model(path=None):
    if path:
        data = bytearray(Path(path).read_bytes())
    else:
        with urllib.request.urlopen(MODEL, timeout=40) as response:
            data = bytearray(response.read(66759215))
    if hashlib.sha256(data).hexdigest() != DIGEST:
        raise ValueError('Unexpected model')
    for pos in (66759163, 66759209):
        data[pos] = 1
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    return ort.InferenceSession(bytes(data), options, providers=['CPUExecutionProvider'])


def neighborhood(power):
    # Integral image of the local 5 x 5 time-frequency neighborhood.
    padded = np.pad(power, ((3, 2), (3, 2))).cumsum(0, dtype='d').cumsum(1)
    return padded[5:, 5:] - padded[:-5, 5:] - padded[5:, :-5] + padded[:-5, :-5]


def predict(session, pcm, start, count):
    period = 2 * (len(pcm) - 1)
    indices = (start - FFT + np.arange(CORE + FFT * 2)) % period
    segment = pcm[np.minimum(indices, period - indices)]
    frames = np.lib.stride_tricks.sliding_window_view(segment, FFT, axis=0)[::HOP]
    spectrum = np.fft.rfft(frames * WINDOW)[:, :, :BINS].transpose(1, 2, 0)
    spectrum[:, :3] = 0
    x = np.stack([spectrum.real, spectrum.imag], axis=1).reshape(1, 4, BINS, FRAMES).astype('f')
    y = session.run(['output'], {'input': x})[0] * 1.009
    if not np.isfinite(y).all():
        raise ValueError('Invalid output')
    # Same smooth bleed filter as the local desktop estimator.
    v = neighborhood(np.sum(y[0] ** 2, axis=0)).clip(0)
    b = neighborhood(np.sum((x[0] - y[0]) ** 2, axis=0)).clip(0)
    ratio = v / (v + b + 1e-14)
    y += .2 * ratio ** 8 * (x - y) - .35 * (1 - ratio) ** 8 * y
    values = (y[0, ::2] + 1j * y[0, 1::2]).transpose(2, 0, 1)
    audio = np.fft.irfft(values, n=FFT) * WINDOW
    output = np.zeros_like(segment)
    weights = np.zeros(len(output), dtype='f')
    for i in range(FRAMES):
        sl = slice(i * HOP, i * HOP + FFT)
        output[sl] += audio[i].T
        weights[sl] += WINDOW ** 2
    sl = slice(FFT, FFT + count)
    return output[sl] / weights[sl, None]


def separate(session, source, folder, update, ffmpeg=None):
    if not ffmpeg:
        from imageio_ffmpeg import get_ffmpeg_exe
        ffmpeg = get_ffmpeg_exe()
    cmd = [str(ffmpeg), '-nostdin', '-loglevel', 'error', '-y']
    # Limit the decoder to local audio and reject playlists and long inputs.
    raw = subprocess.check_output(cmd + ['-protocol_whitelist', 'file', '-format_whitelist',
        'mp3,wav,flac,ogg,mov,matroska,aac', '-i', str(source), '-map', '0:a:0', '-t', '600.1',
        '-ar', '44100', '-ac', '2', '-f', 'f32le', 'pipe:1'], timeout=60, stderr=subprocess.DEVNULL)
    pcm = np.frombuffer(raw, '<f4').reshape(-1, 2)
    if not 2 <= len(pcm) <= 44100 * 600 or not np.isfinite(pcm).all():
        raise ValueError('Invalid input')
    vocals = np.empty_like(pcm)
    total = 1 + math.ceil(max(0, len(pcm) - CORE) / STEP)
    started = time.monotonic()
    for i in range(total):
        start = i * STEP
        count = min(CORE, len(pcm) - start)
        estimate = predict(session, pcm, start, count)
        if i:
            estimate[:len(RAMP)] = estimate[:len(RAMP)] * RAMP[:, None] + vocals[start:start + len(RAMP)] * (1 - RAMP[:, None])
        vocals[start:start + count] = estimate
        elapsed = time.monotonic() - started
        update('processing', .94 * (i + 1) / total, elapsed * (total - i - 1) / (i + 1) + 6)
    for i, (name, data) in enumerate([('Vocals', vocals), ('Instrumental', pcm - vocals)]):
        update('exporting', .94 + i * .03, 6 - i * 3)
        subprocess.run(cmd + ['-f', 'f32le', '-ar', '44100', '-ac', '2', '-i', 'pipe:0',
            '-c:a', 'pcm_s16le', str(folder / (name + '.wav')), '-c:a', 'libmp3lame', '-b:a', '192k',
            str(folder / (name + '.mp3'))], input=data.tobytes(), check=True, timeout=90, stderr=subprocess.DEVNULL)
