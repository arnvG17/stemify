"""Observe only the test-owned Chrome process tree; write Windows memory peaks."""
import json
from pathlib import Path
import sys
import time
import psutil

root = psutil.Process(int(sys.argv[1]))
destination = Path(sys.argv[2])
peak_rss = peak_private = samples = 0
started = time.perf_counter()
while root.is_running():
    try:
        processes = [root, *root.children(recursive=True)]
    except psutil.NoSuchProcess:
        break
    rss = private = 0
    for process in processes:
        try:
            info = process.memory_info()
            rss += info.rss
            private += getattr(info, 'private', info.vms)
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            pass
    peak_rss, peak_private = max(peak_rss, rss), max(peak_private, private)
    samples += 1
    destination.write_text(json.dumps({
        'peakSummedWorkingSetBytes': peak_rss,
        'peakSummedPrivateCommitBytes': peak_private,
        'samples': samples,
        'elapsedSeconds': time.perf_counter() - started,
        'note': 'Owned Chrome tree only; working-set sums may double-count shared pages. GPU memory is not independently measured.'
    }, indent=2))
    time.sleep(1)
