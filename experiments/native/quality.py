"""Real-recording native references and quality runs. Never uploads audio."""
from pathlib import Path
import argparse
import gc
import hashlib
import json
import math
import os
import random
import sys
import threading
import time

import numpy as np
import psutil
import soundfile as sf

ROOT = Path(__file__).resolve().parents[2]
DEST = ROOT / "experiments/results/dermot-quality"
MODELS = ROOT / "experiments/models/quality"
INPUT = json.loads((DEST / "input.json").read_text())
RATE, SIZE = 44100, 343980
NAMES = ["drums", "bass", "other", "vocals"]
ONNX_HASH = "e5e425c17683f163a472462eb5f5a4ffcd11c31858d57fbd0833b012d8b88077"
parser = argparse.ArgumentParser()
parser.add_argument("--method", choices=["identity", "onnx", "pytorch", "reference", "ft", "roformer"], required=True)
parser.add_argument("--scope", choices=["excerpts", "full"], default="excerpts")
parser.add_argument("--threads", type=int, default=4)
args = parser.parse_args()


def sha(path):
    digest = hashlib.sha256()
    with open(path, "rb") as file:
        for block in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2), encoding="utf8")


def write_progress(path, value):
    # A transient file-sync lock must not discard a long neural inference pass.
    try:
        write_json(path, value)
    except OSError as error:
        print("Progress snapshot unavailable: " + str(error), file=sys.stderr, flush=True)


def read_audio(path):
    data, rate = sf.read(path, dtype="float32", always_2d=True)
    if rate != RATE or data.shape[1] != 2 or not np.isfinite(data).all():
        raise ValueError("Expected finite stereo 44.1 kHz shared PCM.")
    return data.T.copy()


def normalization(mix):
    mono = mix.astype(np.float64).mean(axis=0)
    mean = mono.mean()
    mono_std = mono.std(ddof=1) if mono.size > 1 else 0.0
    stereo_std = np.sqrt(np.mean((mix.astype(np.float64) - mean) ** 2))
    std = max(1e-8, stereo_std if mono_std < stereo_std * 1e-4 else mono_std)
    return float(mean), float(std)


def starts(length, overlap=.25):
    step = max(1, int(SIZE * (1 - overlap)))
    result = [0]
    while result[-1] + SIZE < length:
        result.append(result[-1] + step)
    return result


def window(overlap=.25):
    result = np.ones(SIZE, np.float32)
    fade = min(SIZE // 2, int(SIZE * overlap))
    weights = (np.arange(fade, dtype=np.float32) + 1) / (fade + 1)
    result[:fade] = weights
    result[-fade:] = weights[::-1]
    return result


FFT_WINDOW = (.5 * (1 - np.cos(2 * np.pi * np.arange(4096) / 4096))).astype(np.float32)


def spectrum(channel):
    padded = np.pad(np.pad(channel, (1536, 1620), mode="reflect"), (2048, 2048), mode="reflect")
    frames = np.lib.stride_tricks.sliding_window_view(padded, 4096)[::1024]
    return np.fft.rfft(frames * FFT_WINDOW, norm="ortho")[2:338, :2048].T


def inverse(real, imag):
    padded = np.zeros((340, 2049), np.complex64)
    padded[2:338, :2048] = (real + 1j * imag).T
    frames = np.fft.irfft(padded, n=4096, norm="ortho").astype(np.float32)
    output = np.zeros(339 * 1024 + 4096, np.float32)
    weight = np.zeros_like(output)
    for frame in range(340):
        offset = frame * 1024
        output[offset:offset + 4096] += frames[frame] * FFT_WINDOW
        weight[offset:offset + 4096] += FFT_WINDOW ** 2
    output /= np.maximum(weight, 1e-8)
    return output[3584:3584 + SIZE]


process = psutil.Process()
peak = [process.memory_info().rss]
stop = threading.Event()


def monitor():
    while not stop.wait(.2):
        peak[0] = max(peak[0], process.memory_info().rss)


threading.Thread(target=monitor, daemon=True).start()
torch = None
if args.method != "onnx":
    import torch
    torch.set_num_threads(args.threads)
    torch.set_num_interop_threads(1)
    torch.manual_seed(42)
    random.seed(42)
    torch.hub.set_dir(str(MODELS))


def load_demucs(name):
    from demucs.pretrained import get_model
    # Official downloads are cached in the workspace and hash checked upstream.
    loaded = get_model(name)
    model = loaded.models[0] if name == "htdemucs" else loaded
    return model.eval().cpu()


if args.method == "identity":
    import onnx
    from onnx import numpy_helper
    model = load_demucs("htdemucs")
    path = ROOT / "experiments/models/htdemucs_embedded.onnx"
    if sha(path) != ONNX_HASH:
        raise ValueError("Current ONNX model integrity failed.")
    graph = onnx.load(path)
    initializers = {item.name: numpy_helper.to_array(item) for item in graph.graph.initializer}
    by_digest = {}
    for name, value in initializers.items():
        by_digest.setdefault(hashlib.sha256(value.tobytes()).hexdigest(), []).append(name)
        if value.ndim == 2:
            by_digest.setdefault(hashlib.sha256(value.T.copy().tobytes()).hexdigest(), []).append(name + " [transposed]")
    records = []
    for name, parameter in model.named_parameters():
        value = parameter.detach().numpy()
        same_name = next((key for key in initializers if key == name or key.endswith("." + name)), None)
        exact = by_digest.get(hashlib.sha256(value.tobytes()).hexdigest(), [])
        record = {"parameter": name, "shape": list(value.shape), "elements": value.size, "exactMatches": exact}
        if same_name:
            exported = initializers[same_name]
            record["initializer"] = same_name
            record["sameShape"] = exported.shape == value.shape
            if exported.shape == value.shape:
                record["maxAbs"] = float(np.max(np.abs(exported - value)))
        records.append(record)
    total = sum(row["elements"] for row in records)
    matched = sum(row["elements"] for row in records if row["exactMatches"])
    report = {
        "checkpoint": "955717e8-8726e21a.th", "checkpointSha256": sha(MODELS / "checkpoints/955717e8-8726e21a.th"),
        "onnxSha256": ONNX_HASH, "parameters": len(records), "elements": total,
        "exactMatchedElements": matched, "exactMatchedFraction": matched / total,
        "initializerNames": list(initializers)[:40], "records": records,
        "note": "Hash matches cover direct and transposed matrices; unmatched parameters need inspection before claiming identical weights.",
    }
    write_json(DEST / "checkpoint-identity.json", report)
    print(json.dumps({key: value for key, value in report.items() if key not in ["records", "initializerNames"]}, indent=2), flush=True)
    stop.set()
    raise SystemExit(0)


def save_tracks(output_dir, predicted, mix, names):
    tracks = []
    for name, channel_pair in zip(names, predicted):
        if channel_pair.shape != mix.shape or not np.isfinite(channel_pair).all():
            raise ValueError("Invalid output samples: " + name)
        path = output_dir / (name + ".wav")
        sf.write(path, channel_pair.T, RATE, subtype="FLOAT")
        check = read_audio(path)
        if not np.array_equal(check, channel_pair):
            raise ValueError("Export changed Float32 samples: " + name)
        tracks.append({
            "name": name, "file": str(path), "samples": mix.shape[-1], "sampleRate": RATE,
            "peak": float(np.max(np.abs(channel_pair))), "rms": float(np.sqrt(np.mean(channel_pair.astype(np.float64) ** 2))), "sha256": sha(path),
        })
    if "vocals" in names:
        residual = mix - predicted[names.index("vocals")]
        path = output_dir / "instrumental.wav"
        sf.write(path, residual.T, RATE, subtype="FLOAT")
        tracks.append({"name": "instrumental", "file": str(path), "samples": mix.shape[-1], "sampleRate": RATE, "peak": float(np.max(np.abs(residual))), "sha256": sha(path)})
    return tracks


def reusable(report_path, expected):
    if not report_path.exists():
        return None
    report = json.loads(report_path.read_text())
    if report.get("stage") != "passed" or report.get("sourceSha256") != INPUT["canonicalSha256"] or report.get("settings") != expected:
        return None
    for track in report["tracks"]:
        data = read_audio(track["file"])
        if data.shape[-1] != track["samples"] or sha(track["file"]) != track["sha256"]:
            return None
    print("REUSED " + str(report_path.parent), flush=True)
    return report


def baseline(mix, case_dir, session=None, model=None):
    mean, std = normalization(mix)
    length = mix.shape[-1]
    result = np.zeros((4, 2, length), np.float32)
    weight = np.zeros(length, np.float32)
    offsets = starts(length)
    blend = window()
    for index, offset in enumerate(offsets):
        count = min(SIZE, length - offset)
        chunk = np.zeros((1, 2, SIZE), np.float32)
        chunk[0, :, :count] = (mix[:, offset:offset + count].astype(np.float64) - mean) / std
        if session is not None:
            left, right = spectrum(chunk[0, 0]), spectrum(chunk[0, 1])
            spec = np.stack([left.real, left.imag, right.real, right.imag])[None].astype(np.float32)
            outputs = session.run(None, {session.get_inputs()[0].name: chunk, session.get_inputs()[1].name: spec})
            time_out = next(value for value in outputs if value.shape == (1, 4, 2, SIZE))
            freq_out = next(value for value in outputs if value.shape == (1, 4, 4, 2048, 336))
            predicted = time_out[0].copy()
            for row in range(4):
                for channel in range(2):
                    predicted[row, channel] += inverse(freq_out[0, row, channel * 2], freq_out[0, row, channel * 2 + 1])
            if index == 0 and args.scope == "excerpts":
                np.savez(case_dir / "first-chunk.npz", waveform=chunk, spec=spec, time=time_out, frequency=freq_out, combined=predicted)
        else:
            with torch.inference_mode():
                tensor = torch.from_numpy(chunk)
                captures = {}
                original_spec, original_ispec = model._spec, model._ispec
                if index == 0 and args.scope == "excerpts":
                    def capture_spec(value):
                        spec = original_spec(value)
                        captures["spec"] = torch.view_as_real(spec).permute(0, 1, 4, 2, 3).reshape(1, 4, 2048, 336).numpy()
                        return spec
                    def capture_ispec(value, *a, **kw):
                        captures["frequency"] = torch.view_as_real(value).permute(0, 1, 2, 5, 3, 4).reshape(1, 4, 4, 2048, 336).numpy()
                        restored = original_ispec(value, *a, **kw)
                        captures["restored"] = restored.numpy()
                        return restored
                    model._spec, model._ispec = capture_spec, capture_ispec
                try:
                    predicted = model(tensor)[0].numpy()
                finally:
                    model._spec, model._ispec = original_spec, original_ispec
                if captures:
                    np.savez(case_dir / "first-chunk.npz", waveform=chunk, spec=captures["spec"], frequency=captures["frequency"], time=predicted[None] - captures["restored"], combined=predicted)
        if not np.isfinite(predicted).all():
            raise ValueError("Invalid model output.")
        result[:, :, offset:offset + count] += predicted[:, :, :count] * blend[:count]
        weight[offset:offset + count] += blend[:count]
        print(args.method + " " + case_dir.name + " segment " + str(index + 1) + "/" + str(len(offsets)), flush=True)
    result /= np.maximum(weight, 1e-8)
    # Match the JS final multiply/add before Float32 storage.
    result = (result.astype(np.float64) * std + mean).astype(np.float32)
    return result, {"segments": len(offsets), "mean": mean, "std": std}


def fine_tuned(mix, case_dir):
    from demucs.apply import apply_model
    mean, std = normalization(mix)
    normalized = torch.from_numpy(((mix.astype(np.float64) - mean) / std).astype(np.float32))
    output = np.zeros((4, *mix.shape), np.float32)
    signatures = ["f7e0c4bc", "d12395a8", "92cfc3b6", "04573f0d"]
    completed = []
    for row, signature in enumerate(signatures):
        partial_path = case_dir / ("checkpoint-" + signature + "-" + INPUT["canonicalSha256"][:12] + "-o75-s4.npy")
        if partial_path.exists():
            try:
                partial = np.load(partial_path)
                if partial.shape == mix.shape and np.isfinite(partial).all():
                    output[row] = partial
                    completed.append(signature)
                    print("REUSED FT checkpoint " + signature, flush=True)
                    continue
            except (OSError, ValueError, EOFError):
                print("Recomputing incomplete FT checkpoint " + signature, flush=True)
        model = load_demucs(signature)
        if list(model.sources) != NAMES:
            raise ValueError("Unexpected fine-tuned source ordering.")
        # One checkpoint at a time; official FT bag uses one source from each.
        random.seed(42 + row)
        counts = [0]
        source_started = time.perf_counter()
        estimated_chunks = math.ceil((mix.shape[-1] + RATE // 2) / int(SIZE * .25)) * 4
        def completed_chunk(_model, _inputs, _output):
            counts[0] += 1
            print("ft " + case_dir.name + " " + NAMES[row] + " completed chunk " + str(counts[0]), flush=True)
            elapsed = time.perf_counter() - source_started
            write_progress(case_dir / "progress.json", {
                "method": "htdemucs-ft", "source": NAMES[row], "sourceIndex": row + 1,
                "completedChunks": counts[0], "estimatedChunks": estimated_chunks,
                "elapsedSeconds": elapsed,
                "estimatedSourceSecondsRemaining": elapsed / counts[0] * max(0, estimated_chunks - counts[0]),
            })
        hook = model.register_forward_hook(completed_chunk)
        try:
            with torch.inference_mode():
                predicted = apply_model(model, normalized[None], shifts=4, split=True, overlap=.75, transition_power=1, device="cpu", num_workers=0, progress=False)[0, row].numpy()
        finally:
            hook.remove()
        output[row] = (predicted.astype(np.float64) * std + mean).astype(np.float32)
        np.save(partial_path, output[row])
        completed.append(signature)
        del model, predicted
        gc.collect()
    return output, {"checkpoints": completed, "mean": mean, "std": std}


def reference_prediction(mix, model):
    from demucs.apply import apply_model
    mean, std = normalization(mix)
    normalized = torch.from_numpy(((mix.astype(np.float64) - mean) / std).astype(np.float32))
    with torch.inference_mode():
        predicted = apply_model(model, normalized[None], shifts=0, split=True, overlap=.25, device="cpu", num_workers=0, progress=True)[0].numpy()
    return (predicted.astype(np.float64) * std + mean).astype(np.float32), {"officialApplyModel": True, "mean": mean, "std": std}


def load_roformer():
    import yaml
    sys.path.insert(0, str(MODELS / "reference-code"))
    from models.bs_roformer.bs_roformer import BSRoformer
    config = yaml.load((MODELS / "model_bs_roformer_ep_317_sdr_12.9755.yaml").read_text(), Loader=yaml.FullLoader)
    model = BSRoformer(**config["model"]).eval().cpu()
    checkpoint_path = MODELS / "model_bs_roformer_ep_317_sdr_12.9755.ckpt"
    state = torch.load(checkpoint_path, map_location="cpu", weights_only=True)
    if "state_dict" in state:
        state = state["state_dict"]
    model.load_state_dict(state, strict=True)
    return model, config


def roformer(mix, case_dir, model, config):
    # Reference RoFormer inference: native STFT/iSTFT inside the original model,
    # reflect borders, 75% overlap, tapered overlap-add, FP32 batch size one.
    import torch.nn.functional as F
    size = int(config["audio"]["chunk_size"])
    step = size // 4
    border = size - step
    tensor = torch.from_numpy(mix)
    padded = F.pad(tensor, (border, border), mode="reflect")
    length = padded.shape[-1]
    output = torch.zeros_like(padded)
    weights = torch.zeros(length)
    fade = size // 10
    blend = torch.ones(size)
    blend[:fade] = torch.linspace(0, 1, fade)
    blend[-fade:] = torch.linspace(1, 0, fade)
    offsets = list(range(0, length, step))
    started = time.perf_counter()
    with torch.inference_mode():
        for index, offset in enumerate(offsets):
            count = min(size, length - offset)
            chunk = padded[:, offset:offset + count]
            if count < size:
                chunk = F.pad(chunk, (0, size - count), mode="reflect" if count > size // 2 else "constant")
            predicted = model(chunk[None])[0]
            if predicted.ndim == 3:
                predicted = predicted[0]
            current = blend.clone()
            if offset == 0:
                current[:fade] = 1
            if offset + count == length:
                current[-fade:] = 1
            output[:, offset:offset + count] += predicted[:, :count] * current[:count]
            weights[offset:offset + count] += current[:count]
            print("roformer " + case_dir.name + " segment " + str(index + 1) + "/" + str(len(offsets)), flush=True)
            elapsed = time.perf_counter() - started
            write_progress(case_dir / "progress.json", {
                "method": "bs-roformer", "completedChunks": index + 1, "chunks": len(offsets),
                "elapsedSeconds": elapsed,
                "estimatedSecondsRemaining": elapsed / (index + 1) * (len(offsets) - index - 1),
            })
    output /= weights.clamp_min(1e-8)
    return output[:, border:border + mix.shape[-1]].numpy()[None], {"segments": len(offsets), "chunkSamples": size, "zeroDc": model.zero_dc, "checkpointSha256": sha(MODELS / "model_bs_roformer_ep_317_sdr_12.9755.ckpt")}


cases = INPUT["excerpts"] if args.scope == "excerpts" else [{"label": "full", "path": INPUT["canonical"], "samples": INPUT["samples"]}]
method = {"onnx": "native-onnx", "pytorch": "native-pytorch", "reference": "native-reference", "ft": "htdemucs-ft", "roformer": "bs-roformer"}[args.method]
settings = {"protocolVersion": 1, "precision": "float32", "threads": args.threads, "overlap": .25 if args.method in ["onnx", "pytorch", "reference"] else .75, "shifts": 4 if args.method == "ft" else 0}
if args.method == "ft":
    settings["sourceSeeds"] = {name: 42 + row for row, name in enumerate(NAMES)}
session = model = config = None
load_started = time.perf_counter()
if args.method == "onnx":
    import onnxruntime as ort
    path = ROOT / "experiments/models/htdemucs_embedded.onnx"
    if sha(path) != ONNX_HASH:
        raise ValueError("Current ONNX model integrity failed.")
    options = ort.SessionOptions()
    options.intra_op_num_threads = args.threads
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])
elif args.method in ["pytorch", "reference"]:
    model = load_demucs("htdemucs")
elif args.method == "roformer":
    model, config = load_roformer()
load_seconds = time.perf_counter() - load_started
reports = []
try:
    for case in cases:
        output_dir = DEST / method / case["label"]
        output_dir.mkdir(parents=True, exist_ok=True)
        report_path = output_dir / "run.json"
        prior = reusable(report_path, settings)
        if prior:
            reports.append(prior)
            continue
        mix = read_audio(case["path"])
        if mix.shape[-1] != case["samples"]:
            raise ValueError("Input alignment mismatch.")
        started = time.perf_counter()
        if args.method in ["onnx", "pytorch"]:
            predicted, detail = baseline(mix, output_dir, session=session, model=model)
            names = NAMES
        elif args.method == "ft":
            predicted, detail = fine_tuned(mix, output_dir)
            names = NAMES
        elif args.method == "reference":
            predicted, detail = reference_prediction(mix, model)
            names = NAMES
        else:
            predicted, detail = roformer(mix, output_dir, model, config)
            names = ["vocals"]
        inference_seconds = time.perf_counter() - started
        tracks = save_tracks(output_dir, predicted, mix, names)
        report = {
            "stage": "passed", "method": method, "label": case["label"], "input": case["path"],
            "sourceSha256": INPUT["canonicalSha256"], "sampleRate": RATE, "samples": mix.shape[-1],
            "settings": settings, "loadSeconds": load_seconds, "inferenceSeconds": inference_seconds,
            "peakProcessBytes": peak[0], "versions": {"python": sys.version, "numpy": np.__version__, "torch": torch.__version__ if torch is not None else None, "onnxruntime": ort.__version__ if args.method == "onnx" else None},
            "details": detail, "tracks": tracks,
        }
        write_json(report_path, report)
        reports.append(report)
        print("PASSED " + method + "/" + case["label"] + " in " + str(round(inference_seconds, 2)) + " s", flush=True)
        del mix, predicted
        gc.collect()
    write_json(DEST / method / (args.scope + ".json"), reports)
finally:
    stop.set()
