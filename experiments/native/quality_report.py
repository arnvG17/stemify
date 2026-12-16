"""Validate actual comparison WAVs, measure parity, and build listening files."""
from pathlib import Path
import hashlib
import html
import json
import math
import random
import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[2]
DEST = ROOT / "experiments/results/dermot-quality"
INPUT = json.loads((DEST / "input.json").read_text())
CASES = {row["label"]: row for row in INPUT["excerpts"]}
CASES["full"] = {"path": INPUT["canonical"], "samples": INPUT["samples"]}


def read(path, start=0, frames=-1):
    audio, rate = sf.read(path, dtype="float32", always_2d=True, start=start, frames=frames)
    if rate != 44100 or audio.shape[1] != 2 or not np.isfinite(audio).all():
        raise ValueError("Invalid WAV: " + str(path))
    return audio


def stats(reference, actual):
    if reference.shape != actual.shape:
        raise ValueError("Unaligned comparison arrays.")
    flat_a, flat_b = reference.reshape(-1), actual.reshape(-1)
    energy = error = cross = actual_energy = 0.
    maximum = 0.
    for offset in range(0, flat_a.size, 262144):
        a = flat_a[offset:offset + 262144].astype(np.float64)
        b = flat_b[offset:offset + 262144].astype(np.float64)
        difference = a - b
        energy += float(np.sum(a * a))
        actual_energy += float(np.sum(b * b))
        cross += float(np.sum(a * b))
        error += float(np.sum(difference * difference))
        maximum = max(maximum, float(np.max(np.abs(difference))))
    return {
        "snrDb": 10 * math.log10(max(energy, 1e-30) / max(error, 1e-30)),
        "maxAbs": maximum, "rmsDifference": math.sqrt(error / max(1, flat_a.size)),
        "correlation": cross / max(1e-30, math.sqrt(energy * actual_energy)),
        "sampleIdentical": bool(np.array_equal(reference, actual)),
    }


runs = {}
validation = []
for path in sorted(DEST.glob("*/*/run.json")):
    report = json.loads(path.read_text())
    if report.get("stage") != "passed" or report.get("sourceSha256") != INPUT["canonicalSha256"]:
        continue
    method, case = report["method"], report["label"]
    for track in report["tracks"]:
        audio = read(track["file"])
        if audio.shape[0] != CASES[case]["samples"]:
            raise ValueError("Wrong sample count: " + track["file"])
        if hashlib.sha256(Path(track["file"]).read_bytes()).hexdigest() != track["sha256"]:
            raise ValueError("WAV changed after export: " + track["file"])
    runs[(method, case)] = report
    validation.append({"method": method, "case": case, "samples": CASES[case]["samples"], "tracks": len(report["tracks"]), "stage": "passed"})


def track_path(method, case, name):
    report = runs.get((method, case))
    if not report:
        return None
    return next((Path(row["file"]) for row in report["tracks"] if row["name"].lower() == name), None)


comparisons = []
pairs = [
    ("native-pytorch", "browser-stems-webgpu", ["drums", "bass", "other", "vocals"]),
    ("native-pytorch", "browser-stems-wasm", ["drums", "bass", "other", "vocals"]),
    ("native-onnx", "browser-stems-webgpu", ["drums", "bass", "other", "vocals"]),
    ("native-onnx", "browser-stems-wasm", ["drums", "bass", "other", "vocals"]),
    ("native-pytorch", "native-onnx", ["drums", "bass", "other", "vocals"]),
    ("native-pytorch", "native-reference", ["drums", "bass", "other", "vocals"]),
    ("browser-stems-webgpu", "browser-vocals-webgpu", ["vocals"]),
    ("browser-stems-webgpu", "website-stems-webgpu", ["drums", "bass", "other", "vocals"]),
    ("browser-vocals-webgpu", "website-vocals-webgpu", ["vocals", "instrumental"]),
]
for reference, actual, names in pairs:
    for case in CASES:
        for name in names:
            ref_path, actual_path = track_path(reference, case, name), track_path(actual, case, name)
            if ref_path and actual_path:
                result = {"reference": reference, "actual": actual, "case": case, "stem": name, **stats(read(ref_path), read(actual_path))}
                comparisons.append(result)
                print(json.dumps(result), flush=True)

intermediates = []
for case in INPUT["excerpts"]:
    paths = [DEST / method / case["label"] / "first-chunk.npz" for method in ["native-pytorch", "native-onnx"]]
    if all(path.exists() for path in paths):
        with np.load(paths[0]) as original, np.load(paths[1]) as exported:
            for branch in ["waveform", "spec", "frequency", "time", "combined"]:
                intermediates.append({"case": case["label"], "branch": branch, **stats(original[branch], exported[branch])})

boundaries = []
for case, test_case in CASES.items():
    length = test_case["samples"]
    joins = np.zeros(length, dtype=bool)
    for offset in range(int(343980 * .75), length, int(343980 * .75)):
        joins[max(0, offset - 2048):min(length, offset + 2048)] = True
    tail = np.arange(length) >= max(0, length - 343980)
    for name in ["drums", "bass", "other", "vocals"]:
        a, b = track_path("native-pytorch", case, name), track_path("native-reference", case, name)
        if a and b:
            original, reference = read(a), read(b)
            for region, mask in [("joins", joins & ~tail), ("interior", ~joins & ~tail), ("lastModelWindow", tail)]:
                if mask.any():
                    boundaries.append({"case": case, "stem": name, "region": region, **stats(original[mask], reference[mask])})

mixtures = []
for (method, case), run in runs.items():
    paths = [track_path(method, case, name) for name in ["drums", "bass", "other", "vocals"]]
    if all(paths):
        source = read(CASES[case]["path"])
        combined = np.zeros_like(source)
        for path in paths:
            combined += read(path)
        mixtures.append({"method": method, "case": case, **stats(source, combined)})
    vocals = track_path(method, case, "vocals")
    instrumental = track_path(method, case, "instrumental")
    if vocals and instrumental:
        mixtures.append({"method": method + " vocal pair", "case": case, **stats(read(CASES[case]["path"]), read(vocals) + read(instrumental))})

# Listening-only copies use matched RMS and a shared safety scale. Original
# full-length outputs retain the unnormalized model samples.
listening = DEST / "listening"
listening.mkdir(exist_ok=True)
listening_manifest = []
for case in INPUT["excerpts"]:
    label = case["label"]
    for name in ["vocals", "instrumental", "drums", "bass", "other"]:
        sources = []
        renders = {}
        for method in sorted({key[0] for key in runs}):
            full_path = track_path(method, "full", name)
            path = track_path(method, label, name)
            if full_path:
                sources.append((method, read(full_path, start=case["start"] * 44100, frames=case["samples"])))
                renders[method] = "full-song render"
            elif path:
                sources.append((method, read(path)))
                renders[method] = "excerpt-only render"
            elif name == "instrumental":
                full_vocal_path = track_path(method, "full", "vocals")
                vocal_path = track_path(method, label, "vocals")
                if full_vocal_path:
                    sources.append((method, read(INPUT["canonical"], start=case["start"] * 44100, frames=case["samples"]) - read(full_vocal_path, start=case["start"] * 44100, frames=case["samples"])))
                    renders[method] = "full-song render"
                elif vocal_path:
                    sources.append((method, read(case["path"]) - read(vocal_path)))
                    renders[method] = "excerpt-only render"
        if not sources:
            continue
        rms_values = [float(np.sqrt(np.mean(data.astype(np.float64) ** 2))) for _, data in sources]
        target = float(np.median([rms for rms in rms_values if rms > 1e-8])) if any(rms > 1e-8 for rms in rms_values) else 0.
        gains = [target / max(rms, 1e-8) for rms in rms_values]
        largest = max(float(np.max(np.abs(data))) * gain for (_, data), gain in zip(sources, gains))
        safety = min(1., .95 / max(largest, 1e-8))
        group = listening / label / name
        group.mkdir(parents=True, exist_ok=True)
        order = list(range(len(sources)))
        random.Random(42 + int.from_bytes(hashlib.sha256((label + name).encode()).digest()[:4], "little")).shuffle(order)
        for position, index in enumerate(order):
            method, data = sources[index]
            gain = gains[index] * safety
            path = group / (chr(65 + position) + ".wav")
            sf.write(path, data * gain, 44100, subtype="FLOAT")
            listening_manifest.append({"case": label, "stem": name, "label": chr(65 + position), "method": method, "render": renders[method], "file": str(path.relative_to(DEST)).replace("\\", "/"), "gain": gain})

report = {
    "source": INPUT, "validation": validation, "comparisons": comparisons,
    "intermediates": intermediates, "boundaryComparisons": boundaries, "mixtureReconstruction": mixtures, "listening": listening_manifest,
    "interpretation": "SNR and correlation compare implementations on the same recording. They are not separation quality scores or ground-truth SDR. No listening verdict is inferred from numeric parity alone.",
}
(DEST / "comparison.json").write_text(json.dumps(report, indent=2), encoding="utf8")
(listening / "mapping.json").write_text(json.dumps(listening_manifest, indent=2), encoding="utf8")

groups = {}
for item in listening_manifest:
    groups.setdefault((item["case"], item["stem"]), []).append(item)
sections = []
friendly_names = {
    "browser-stems-webgpu": "Current Stem Splitter · GPU",
    "browser-stems-wasm": "Current Stem Splitter · CPU",
    "browser-vocals-webgpu": "Current Vocal Remover · GPU",
    "native-onnx": "Native ONNX HTDemucs",
    "native-pytorch": "Original PyTorch HTDemucs · matched segmentation",
    "native-reference": "Original PyTorch HTDemucs · reference segmentation",
    "htdemucs-ft": "HTDemucs FT · 75% overlap · four shifts",
    "bs-roformer": "BS-RoFormer ep-317 · 75% overlap",
    "website-stems-webgpu": "Website Stem Splitter · selected GPU recipe",
    "website-vocals-webgpu": "Website Vocal Remover · selected GPU recipe",
}
for (case, stem), items in groups.items():
    controls = []
    for item in items:
        controls.append('<div><strong>' + item["label"] + '</strong><audio controls preload="none" src="../' + html.escape(item["file"], quote=True) + '"></audio><details><summary>Reveal model</summary>' + html.escape(friendly_names.get(item["method"], item["method"])) + '</details></div>')
    source_control = '<div><strong>Original mix</strong><audio controls preload="none" src="../' + html.escape(case, quote=True) + '.wav"></audio></div>'
    sections.append("<section><h2>" + html.escape(case + " · " + stem) + "</h2>" + source_control + "".join(controls) + "</section>")
(listening / "index.html").write_text(
    '<!doctype html><meta charset="utf-8"><title>Dermot separation comparison</title>'
    '<style>body{font:16px system-ui;max-width:1000px;margin:36px auto;padding:20px;background:#111;color:#eee}section{border-top:1px solid #555;padding:20px 0}section>div{display:inline-block;vertical-align:top;padding:12px}audio{display:block;margin:10px 0}summary{cursor:pointer}p{line-height:1.6}</style>'
    '<h1>Dermot separation comparison</h1><p>Matching 30-second excerpts, RMS level matched with shared headroom. Full-song renders are used when available. Listen for ringing, missing words, metallic tails and damaged transients. Letters hide the model names until revealed. Playing a clip pauses the others. Full-length WAVs remain unnormalized.</p>' + "".join(sections)
    + '<script>document.addEventListener("play",event=>{if(event.target instanceof HTMLAudioElement)document.querySelectorAll("audio").forEach(audio=>{if(audio!==event.target)audio.pause()})},true)</script>',
    encoding="utf8",
)
print("Validated " + str(len(validation)) + " runs; wrote comparison.json and listening/index.html", flush=True)

lines = [
    "# Dermot separation comparison", "",
    "Input: the user-supplied Fred again.. MP3. All runs use the application's single decoded Float32 stereo source at 44,100 Hz.",
    "Decoded length: " + str(INPUT["samples"]) + " samples per channel (" + str(round(INPUT["duration"], 6)) + " seconds).",
    "Source MP3 SHA-256: " + INPUT["sourceSha256"] + ".", "",
    "## Findings", "",
]
identity_path = DEST / "checkpoint-identity.json"
if identity_path.exists():
    identity = json.loads(identity_path.read_text())
    lines.append("- Learned-parameter identity: " + str(identity["exactMatchedElements"]) + " / " + str(identity["elements"]) + " elements exactly match official HTDemucs, including exported transposed matrices.")
gpu_reference = [row for row in comparisons if row["reference"] == "native-pytorch" and row["actual"] == "browser-stems-webgpu"]
cpu_reference = [row for row in comparisons if row["reference"] == "native-pytorch" and row["actual"] == "browser-stems-wasm"]
for name, measurements in [("Browser GPU versus original PyTorch", gpu_reference), ("Browser CPU versus original PyTorch", cpu_reference)]:
    if measurements:
        lines.append("- " + name + ": " + str(round(min(row["snrDb"] for row in measurements), 2)) + " to " + str(round(max(row["snrDb"] for row in measurements), 2)) + " dB waveform agreement; largest absolute sample difference " + str(max(row["maxAbs"] for row in measurements)) + ".")
if gpu_reference and min(row["snrDb"] for row in gpu_reference) >= 60:
    lines.append("- The tested browser GPU output closely matches the original model with identical segmentation. These results do not support a large browser/GPU calculation error as the explanation for the reported ringing.")
tool_vocals = [row for row in comparisons if row["reference"] == "browser-stems-webgpu" and row["actual"] == "browser-vocals-webgpu"]
if tool_vocals and all(row["sampleIdentical"] for row in tool_vocals):
    lines.append("- Stem Splitter and Vocal Remover GPU vocal samples are exactly identical in every completed matched comparison, including the full song when present.")
lines.extend([
    "- Vocal Remover estimates vocals and subtracts them from the original mix. Stem Splitter independently estimates all four sources. Only the vocal-pair construction is guaranteed to reconstruct the mixture up to rounding.",
    "- The official reference segmentation is tested separately from identical-segmentation parity. See boundaryComparisons in comparison.json for joins, interiors and the final model window.",
    "- SNR here measures agreement between implementations, not separation accuracy. No original isolated stems are available for ground-truth SDR.",
    "- No claim that ringing disappeared, or that one model sounds best, is inferred from numerical agreement. Use the blinded listening excerpts to assess the generated profiles.",
    "- FT changes the checkpoint and inference budget together. Its comparison does not attribute any improvement to just one of those changes.",
    "", "## Completed runs", "",
    "| Method | Section | Inference seconds | Tracks |",
    "| --- | --- | ---: | ---: |",
])
for (method, case), run in sorted(runs.items()):
    seconds = run.get("inferenceSeconds", run.get("metrics", {}).get("inferenceMs", 0) / 1000)
    lines.append("| " + method + " | " + case + " | " + str(round(seconds, 2)) + " | " + str(len(run["tracks"])) + " |")
lines.extend(["", "## Full-length downloads", ""])
for (method, case), run in sorted(runs.items()):
    if case == "full":
        links = ["[" + row["name"] + "](" + str(Path(row["file"]).relative_to(DEST)).replace("\\", "/") + ")" for row in run["tracks"]]
        lines.append("- **" + method + "**: " + ", ".join(links))
lines.extend([
    "", "## Selected website recipe", "",
    "The user auditioned browser-stems-webgpu/full/vocals.wav, selected that output, and requested only that configuration in the website. The remaining native model candidates were stopped.",
    "Both website separation tools now use the pinned HTDemucs model, WebGPU, 25% overlap, no shifted ensemble and Float32 stereo WAV export. GPU failures are reported rather than retried on CPU. BPM and tempo DSP remain unchanged.",
    "Separation previews start with vocals soloed, and selecting another solo switches the audition to that stem. Exported samples retain their original levels.",
    "The earlier ringing output and its settings were not supplied, so its cause cannot be established from this comparison. The approved GPU output is the reproduction target.",
])
website_checks = [row for row in comparisons if row["actual"].startswith("website-")]
if website_checks:
    lines.append("Website/reference checks: " + str(sum(row["sampleIdentical"] for row in website_checks)) + " of " + str(len(website_checks)) + " track comparisons are sample-identical.")
lines.extend([
    "", "## Listening and reproducibility", "",
    "- Open [the blinded, level-matched listening page](listening/index.html). Model identities are hidden until revealed.",
    "- Listening copies have matched RMS and shared peak headroom. Full-length model WAVs remain unnormalized Float32.",
    "- [Detailed measurements](comparison.json) include output integrity, per-stem comparisons, intermediate branches and mixture reconstruction.",
    "- input.json records source hashes and exact excerpt boundaries. environment.json and requirements-lock.txt identify the native environment.",
    "- Model download hashes and reference-code revision are recorded in experiments/models/quality/downloads.json.",
    "- All audio processing ran locally. The application BPM and tempo DSP were not changed.",
    "", "The selected website profile preserves the accepted GPU separation algorithm. No candidate-model upgrade, denoiser, noise gate or extra separation pass has been added.",
])
(DEST / "REPORT.md").write_text("\n".join(lines) + "\n", encoding="utf8")
