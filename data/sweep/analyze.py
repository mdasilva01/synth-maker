"""Step sensitivity: how much each step along each setting changes the sound.

Usage (from the repo root, free_coding env):
    python data/sweep/analyze.py [run]

Reads data/sweep/<run>/sounds.json (from make.mjs) and the renders in
data/checkup/renders/sweep-<run>.jsonl. Prints the tables and writes
data/sweep/<run>/summary.json.

The distance between two renders is the drift test's combined distance
(data/nudge/analyze.py): 14 measures, each in units of its spread across
round 3's 480 Randomize sounds, root-mean-squared. The noise floor is the
same distance between two renders of the same base sound.

For a slider, step k is the change from grid point k-1 to k. Its "length"
is the sum of the steps, each less the noise floor (never below 0), so it
counts only change you could tell from render noise.
"""
import gzip
import json
import os
import sys
from collections import defaultdict

import numpy as np

run = sys.argv[1] if len(sys.argv) > 1 else "main"
HERE = os.path.dirname(os.path.abspath(__file__))
RUN = os.path.join(HERE, run)
RENDERS = os.path.join(HERE, "..", "checkup", "renders")

data = json.load(open(os.path.join(RUN, "sounds.json")))
grid, rows = data["grid"], data["rows"]
path = os.path.join(RENDERS, f"sweep-{run}.jsonl")
measures = {}
for line in (gzip.open(path + ".gz", "rt") if not os.path.exists(path) else open(path)):
    rec = json.loads(line)
    measures[rec["id"]] = rec["measures"]
print(f"{len(measures)} of {len(rows)} rendered")


def lg(x):
    return np.log2(max(x, 1e-6)) if x is not None else np.nan


CORE = {
    "loudness": lambda m: m["loudness"],
    "brightness_oct": lambda m: lg(m["centroid"]),
    "rolloff_oct": lambda m: lg(m["rolloff"]),
    "noisiness": lambda m: m["flatness"],
    "highs": lambda m: m["hfShare"],
    "width": lambda m: m["width"],
    "crest": lambda m: m["crestDb"],
    "attack_oct": lambda m: lg(m["attack"]),
    "ring_out": lambda m: m["ringOut"],
    "tail": lambda m: m["tailShare"],
    "held_level_wobble": lambda m: m["heldDbStd"],
    "held_pitch_wobble": lambda m: m["heldCentStd"],
    "flux": lambda m: m["flux"],
    "roughness": lambda m: m["roughness"],
}


def val(m, f):
    try:
        v = f(m)
        return np.nan if v is None else float(v)
    except Exception:
        return np.nan


r3 = [json.loads(l)["measures"] for l in gzip.open(os.path.join(RENDERS, "round3.jsonl.gz"), "rt")]
SCALE = {k: np.nanstd([val(m, f) for m in r3]) for k, f in CORE.items()}


def dist(a, b):
    """Combined distance and the per-measure z changes (b - a)."""
    z = {k: (val(b, f) - val(a, f)) / SCALE[k] for k, f in CORE.items() if SCALE[k] > 0}
    zs = [v for v in z.values() if np.isfinite(v)]
    return (float(np.sqrt(np.mean(np.square(zs)))) if zs else np.nan), z


q = lambda x, p: float(np.nanpercentile(x, p)) if len(x) else float("nan")

# --- Noise floor ----------------------------------------------------------------
floors = {}
for s in data["sounds"]:
    a, b = measures.get(f"{s['id']}.base.0"), measures.get(f"{s['id']}.base.1")
    if a and b:
        floors[s["id"]] = dist(a, b)[0]
floor_values = list(floors.values())
floor_all = q(floor_values, 90) if floors else 0.0
print(f"\nNOISE FLOOR (same sound rendered twice): median {q(floor_values, 50):.3f}, 90th pct {floor_all:.3f}")

# --- Sliders --------------------------------------------------------------------
sweeps = defaultdict(dict)  # (sound, setting) -> {k: measures}
meta = {}
for r in rows:
    if r["kind"] == "slider" and r["id"] in measures:
        sweeps[(r["sound"], r["setting"])][r["k"]] = measures[r["id"]]
        meta[(r["sound"], r["setting"])] = r["group"]

K = len(grid) - 1
by_group = defaultdict(lambda: {"steps": [[] for _ in range(K)], "length": [], "drivers": defaultdict(list)})
for key, pts in sweeps.items():
    if len(pts) < K + 1:
        continue
    g = by_group[meta[key]]
    floor = floors.get(key[0], floor_all)
    total = 0.0
    for k in range(1, K + 1):
        d, z = dist(pts[k - 1], pts[k])
        g["steps"][k - 1].append(d)
        total += max(0.0, d - floor)
        for name, v in z.items():
            if np.isfinite(v):
                g["drivers"][name].append(abs(v))
    g["length"].append(total)

summary = {"run": run, "grid": grid, "floor": {"median": q(floor_values, 50), "p90": floor_all}, "sliders": {}, "choices": {}, "off": {}}
print("\nSLIDERS: change per step (median [10th-90th pct]) and total length (median), by setting")
print(f"{'setting':22s} {'n':>3s}  " + "  ".join(f"step{k + 1:<14d}" for k in range(K)) + "  length  top measures")
for group, g in sorted(by_group.items(), key=lambda x: -np.median(x[1]["length"])):
    steps = [{"p10": q(s, 10), "p25": q(s, 25), "median": q(s, 50), "p75": q(s, 75), "p90": q(s, 90), "values": s} for s in g["steps"]]
    drivers = sorted(((k, float(np.mean(v))) for k, v in g["drivers"].items()), key=lambda x: -x[1])[:3]
    summary["sliders"][group] = {"n": len(g["length"]), "steps": steps, "length": {"median": q(g["length"], 50), "p10": q(g["length"], 10), "p90": q(g["length"], 90), "values": g["length"]}, "drivers": drivers}
    cells = "  ".join(f"{s['median']:.2f} [{s['p10']:.2f}-{s['p90']:.2f}]".ljust(18) for s in steps)
    print(f"{group:22s} {len(g['length']):3d}  {cells}  {q(g['length'], 50):6.2f}  {', '.join(k for k, _ in drivers)}")

# --- Choices and parts off --------------------------------------------------------
for kind, key in (("choice", "choices"), ("off", "off")):
    groups = defaultdict(list)
    for r in rows:
        if r["kind"] != kind or r["id"] not in measures:
            continue
        base = measures.get(f"{r['sound']}.base.0")
        if not base:
            continue
        d = dist(base, measures[r["id"]])[0]
        label = f"{r['group']}: {r['from']} -> {r['option']}" if kind == "choice" else r["group"]
        groups[r["group"]].append(d)
        if kind == "choice":
            groups[label].append(d)
    print(f"\n{'CHOICES (switching to another option)' if kind == 'choice' else 'PARTS SWITCHED OFF'}: distance from the base sound, median [10th-90th pct]")
    for label, ds in sorted(groups.items(), key=lambda x: (x[0].split(':')[0], -np.median(x[1]))):
        summary[key][label] = {"n": len(ds), "median": q(ds, 50), "p10": q(ds, 10), "p90": q(ds, 90), "values": ds}
        print(f"  {label:44s} n={len(ds):3d}  {q(ds, 50):.2f} [{q(ds, 10):.2f}-{q(ds, 90):.2f}]")

json.dump(summary, open(os.path.join(RUN, "summary.json"), "w"))
print(f"\nwrote data/sweep/{run}/summary.json")
