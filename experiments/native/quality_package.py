"""Package validated, unnormalized full-length quality outputs for listening."""
from pathlib import Path
import hashlib
import json
import zipfile
import soundfile as sf
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
DEST = ROOT / "experiments/results/dermot-quality"
source = json.loads((DEST / "input.json").read_text())
archives = []
for method, filename in [
    ("bs-roformer", "BS-RoFormer-full-song.zip"),
    ("htdemucs-ft", "HTDemucs-FT-full-song.zip"),
]:
    report = json.loads((DEST / method / "full/run.json").read_text())
    if report["stage"] != "passed" or report["sourceSha256"] != source["canonicalSha256"]:
        raise ValueError("Missing or stale full-length quality result: " + method)
    output = DEST / filename
    partial = output.with_suffix(".zip.partial")
    with zipfile.ZipFile(partial, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=1, allowZip64=True) as archive:
        for track in report["tracks"]:
            path = Path(track["file"])
            audio, rate = sf.read(path, dtype="float32", always_2d=True)
            if rate != 44100 or audio.shape != (source["samples"], 2) or not np.isfinite(audio).all():
                raise ValueError("Invalid full-length output: " + str(path))
            if hashlib.sha256(path.read_bytes()).hexdigest() != track["sha256"]:
                raise ValueError("Changed full-length output: " + str(path))
            archive.write(path, arcname=path.name)
        archive.writestr("settings.json", json.dumps(report, indent=2))
        archive.writestr("README.txt",
            "Full-length 44.1 kHz stereo Float32 WAVs from the supplied recording.\n"
            "Model audio is unnormalized. No denoising or noise gate was applied.\n"
            "Vocals plus Instrumental reconstruct the supplied mix up to Float32 rounding.\n"
            "See settings.json and the accompanying comparison report for the exact model settings.\n")
    with zipfile.ZipFile(partial) as archive:
        if archive.testzip() is not None:
            raise ValueError("Archive integrity failed: " + filename)
    partial.replace(output)
    archives.append({"method": method, "file": str(output), "bytes": output.stat().st_size})
    print("PACKAGED " + str(output), flush=True)
(DEST / "archives.json").write_text(json.dumps(archives, indent=2), encoding="utf8")
