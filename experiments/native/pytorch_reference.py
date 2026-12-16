"""Unexported PyTorch reference; requires the separate Python 3.11 environment.

This is intentionally separate from the working Python 3.14 ONNX experiment.
Use requirements-pytorch.txt; do not mix these environments.
"""
from pathlib import Path
import json
import time
try:
    import torch
    import numpy as np
    import soundfile as sf
    from demucs.pretrained import get_model
except ImportError as error:
    raise SystemExit('Create a Python 3.11 environment and install requirements-pytorch.txt first.') from error

root = Path(__file__).resolve().parents[2]
audio, rate = sf.read(root/'experiments/results/fixture.wav',dtype='float32',always_2d=True)
if rate != 44100 or audio.shape[1] != 2:
    raise SystemExit('Use the generated stereo 44.1 kHz fixture.')
torch.set_num_threads(4)
started = time.perf_counter()
model = get_model('htdemucs').eval().cpu()
load = time.perf_counter()-started
mix = torch.from_numpy(audio.T.copy())
reference = mix.mean(0)
mean, std = reference.mean(), reference.std().clamp_min(1e-8)
normalized = (mix-mean)/std
size, overlap = 343980,343980//4
stride = size-overlap
window = torch.ones(size)
window[:overlap] = torch.arange(1,overlap+1)/(overlap+1)
window[-overlap:] = window[:overlap].flip(0)
output = torch.zeros(4,2,mix.shape[1])
weights = torch.zeros(mix.shape[1])
starts=[0]
while starts[-1]+size < mix.shape[1]:
    starts.append(starts[-1]+stride)
inference_started=time.perf_counter()
with torch.inference_mode():
    for start in starts:
        length=min(size,mix.shape[1]-start)
        chunk=torch.zeros(1,2,size)
        chunk[0,:,:length]=normalized[:,start:start+length]
        predicted=model(chunk)[0]
        output[:,:,start:start+length]+=predicted[:,:,:length]*window[:length]
        weights[start:start+length]+=window[:length]
output=output/weights.clamp_min(1e-8)*std+mean
for index,name in enumerate(model.sources):
    np.asarray(output[index].numpy(),dtype='<f4').tofile(root/f'experiments/results/pytorch-{index}.f32')
    sf.write(root/f'experiments/results/pytorch-{name}.wav',output[index].numpy().T,rate,subtype='FLOAT')
report={'runtime':torch.__version__,'model':'htdemucs','sourceSignature':'955717e8','sampleRate':rate,'samples':mix.shape[1],'loadSeconds':load,'inferenceSeconds':time.perf_counter()-inference_started,'note':'Compare these separately against ONNX outputs; do not assume a mirror has identical source weights.'}
(root/'experiments/results/pytorch.json').write_text(json.dumps(report,indent=2))
print(json.dumps(report,indent=2))
