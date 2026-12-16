"""Self-created fixture and native ONNX reference. No server or audio uploads.

Run from the repository root with .venv/Scripts/python experiments/native/benchmark.py.
The fixture is synthetic test material; it does not establish music separation quality.
"""
import argparse
import hashlib
import json
from pathlib import Path
import threading
import time
import numpy as np
import onnxruntime as ort
import psutil
import soundfile as sf

parser = argparse.ArgumentParser()
parser.add_argument('--seconds', type=float, default=30)
parser.add_argument('--fixture-only', action='store_true')
parser.add_argument('--waveform', action='store_true', help='Compare the original convolution-FFT export instead')
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]
destination = root / 'experiments/results'
destination.mkdir(parents=True, exist_ok=True)
rate = 44100
n = int(args.seconds * rate)
t = np.arange(n, dtype=np.float64) / rate
envelope = (0.6 + 0.4 * np.sin(2 * np.pi * 0.35 * t))
lead = 0.12 * (np.sin(2*np.pi*440*t) + 0.3*np.sin(2*np.pi*880*t)) * envelope
bass = 0.15 * np.sin(2*np.pi*110*t)
beat = t % 0.6
drums = 0.35 * np.sin(2*np.pi*(65*beat + 100*beat**2)) * np.exp(-beat*35)
rng = np.random.default_rng(42)
snare_beat = (t + 0.6) % 1.2
drums += 0.05 * rng.normal(size=n) * np.exp(-snare_beat*45)
chord = sum(0.035*np.sin(2*np.pi*f*t) for f in [261.6256,329.6276,391.9954])
mix = np.stack([lead+bass+drums+chord, lead*0.8+bass+drums*0.9+chord*1.2]).astype(np.float32)
sf.write(destination / 'fixture.wav', mix.T, rate, subtype='FLOAT')
if args.fixture_only:
    print(json.dumps({'fixture': str(destination / 'fixture.wav'), 'seconds': args.seconds}))
    raise SystemExit(0)
model = root / ('experiments/models/htdemucs_fp16weights.onnx' if args.waveform else 'experiments/models/htdemucs_embedded.onnx')
expected = 'd05c269d0178d2a72ad484b10b11dd370193fc923201c3b27a99f848745db70a' if args.waveform else 'e5e425c17683f163a472462eb5f5a4ffcd11c31858d57fbd0833b012d8b88077'
assert hashlib.sha256(model.read_bytes()).hexdigest() == expected, 'Model integrity failure'
process = psutil.Process()
peak = [process.memory_info().rss]
stop = threading.Event()
def monitor():
    while not stop.wait(0.05):
        peak[0] = max(peak[0], process.memory_info().rss)
thread = threading.Thread(target=monitor, daemon=True)
thread.start()
started = time.perf_counter()
options = ort.SessionOptions()
options.intra_op_num_threads = 4
session = ort.InferenceSession(str(model), options, providers=['CPUExecutionProvider'])
print('Inputs:', [(i.name,i.shape) for i in session.get_inputs()],flush=True)
load_s = time.perf_counter()-started
segment = 343980
overlap = segment//4
stride = segment-overlap
window = np.ones(segment, np.float32)
fade = (np.arange(overlap, dtype=np.float32)+1)/(overlap+1)
window[:overlap] = fade
window[-overlap:] = fade[::-1]
mono = (mix[0].astype(np.float64)+mix[1].astype(np.float64))/2
mean = mono.mean()
std = max(1e-8, np.sqrt(((mono-mean)**2).sum()/max(1,n-1)))
output = np.zeros((4,2,n), np.float32)
weight = np.zeros(n, np.float32)
starts = [0]
while starts[-1]+segment < n:
    starts.append(starts[-1]+stride)
inference_start = time.perf_counter()
window_fft = (0.5*(1-np.cos(2*np.pi*np.arange(4096)/4096))).astype(np.float32)
def spectrum(channel):
    padded = np.pad(channel,(1536,1620),mode='reflect')
    padded = np.pad(padded,(2048,2048),mode='reflect')
    frames = np.lib.stride_tricks.sliding_window_view(padded,4096)[::1024]
    return np.fft.rfft(frames*window_fft,norm='ortho')[2:338,:2048].T
def inverse(real,imag):
    padded = np.zeros((340,2049),np.complex64)
    padded[2:338,:2048] = (real+1j*imag).T
    frames = np.fft.irfft(padded,n=4096,norm='ortho').astype(np.float32)
    reconstructed = np.zeros(339*1024+4096,np.float32)
    weights = np.zeros_like(reconstructed)
    for frame in range(340):
        offset = frame*1024
        reconstructed[offset:offset+4096] += frames[frame]*window_fft
        weights[offset:offset+4096] += window_fft**2
    reconstructed /= np.maximum(weights,1e-8)
    return reconstructed[3584:3584+segment]
for index, start in enumerate(starts):
    count = min(segment,n-start)
    x = np.zeros((1,2,segment), np.float32)
    x[0,:,:count] = (mix[:,start:start+count]-mean)/std
    if args.waveform:
        predicted = session.run(['stems'], {'mix':x})[0][0]
    else:
        left,right = spectrum(x[0,0]),spectrum(x[0,1])
        spec = np.stack([left.real,left.imag,right.real,right.imag])[None].astype(np.float32)
        outputs = session.run(None,{session.get_inputs()[0].name:x,session.get_inputs()[1].name:spec})
        time_out = next(value for value in outputs if value.shape==(1,4,2,segment))
        freq_out = next(value for value in outputs if value.shape==(1,4,4,2048,336))
        predicted = time_out[0]
        for row in range(4):
            for channel in range(2):
                predicted[row,channel] += inverse(freq_out[0,row,channel*2],freq_out[0,row,channel*2+1])
    output[:,:,start:start+count] += predicted[:,:,:count]*window[:count]
    weight[start:start+count] += window[:count]
    print(f'Segment {index+1}/{len(starts)}', flush=True)
inference_s = time.perf_counter()-inference_start
output = output / np.maximum(weight,1e-8) * std + mean
stop.set()
for index,name in enumerate(['drums','bass','other','vocals']):
    np.asarray(output[index], dtype='<f4').tofile(destination/f'reference-{index}.f32')
    sf.write(destination/f'{name}.wav',output[index].T,rate,subtype='FLOAT')
report = {'runtime':ort.__version__,'graph':'waveform' if args.waveform else 'external-fft','provider':'CPUExecutionProvider','threads':4,'sampleRate':rate,'samples':n,'seconds':args.seconds,'segments':len(starts),'loadSeconds':load_s,'inferenceSeconds':inference_s,'peakProcessBytes':peak[0],'fixture':'self-created synthetic diagnostic; not a music-quality benchmark','modelSha256':expected}
(destination/'native.json').write_text(json.dumps(report,indent=2))
print(json.dumps(report,indent=2),flush=True)
