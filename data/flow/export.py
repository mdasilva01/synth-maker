"""A flat run's weights for the listening page's shuffle (flowWorker.js walks
new Chaos rolls in the browser): every tensor in float16, one after another,
in out/runs/<run>/weights.bin, and their names, shapes and offsets (plus the
words) in weights.json. The judge (out/judge.pt) goes in too, as judge.*, so the
page can keep the best of several rolls.
  python data/flow/export.py <run>
"""
import json, sys, numpy as np, torch
RUN = f"data/flow/out/runs/{sys.argv[1]}/"
saved = torch.load(RUN + "model.pt", weights_only=False, map_location="cpu")
assert saved.get("model", "flat") == "flat", "only the flat model runs in the browser"
tensors, at, parts = [], 0, []
judge = torch.load("data/flow/out/judge.pt", map_location="cpu")
for name, w in [*saved["flow"].items(), *((f"judge.{k}", v) for k, v in judge.items())]:
    a = w.numpy().astype(np.float16).ravel()
    tensors.append({"name": name, "shape": list(w.shape), "offset": at}); parts.append(a); at += a.size
np.concatenate(parts).tofile(RUN + "weights.bin")
json.dump({"axes": saved["axes"], "options": saved["options"], "tensors": tensors}, open(RUN + "weights.json", "w"))
print(f"{at:,} numbers, {at * 2 / 1e6:.1f} MB")
