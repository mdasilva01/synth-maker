"""The render check's comparison: does the flow game the judge?
For each word, flowed leads (90% and end) vs real Randomize leads of that word
vs the Chaos rolls they started from, on measured audio. Each measure is
shown as a z-score against all real leads in the check (0 = an average real
lead), so 'flowed ~ real-of-word' and both far from 'chaos' means the walk
really changed the sound toward the word.
  python data/flow/measure.py <run>
"""
import json, sys, numpy as np
RUN = sys.argv[1]
import os
rows = {r["id"]: r for r in json.load(open(f"data/flow/out/runs/{RUN}/samples.json"))}
if os.path.exists(f"data/flow/out/runs/{RUN}/samples-past.json"): rows.update({r["id"]: r for r in json.load(open(f"data/flow/out/runs/{RUN}/samples-past.json"))})
meas = {}
for line in open(f"data/checkup/renders/sweep-flowcheck-{RUN}.jsonl"):
    r = json.loads(line); meas[r["id"]] = r["measures"]
NAMES = {"loudness": "loudness", "centroid": "brightness", "hfShare": "highs >4k", "roughness": "roughness", "peakiness": "peakiness",
         "flatness": "noisiness", "heldDbStd": "level wobble", "heldCentStd": "bright wobble", "flux": "spectral change"}
def vals(ids, m):
    v = np.array([meas[i].get(m, np.nan) for i in ids if i in meas], dtype=float)
    return np.log(np.maximum(v, 1)) if m == "centroid" else v
real_all = [i for i, r in rows.items() if r["group"] == "real"]
chaos = [i for i, r in rows.items() if r["group"] == "chaos"]
mu = {m: np.nanmean(vals(real_all, m)) for m in NAMES}; sd = {m: np.nanstd(vals(real_all, m)) + 1e-9 for m in NAMES}
z = lambda ids, m: (np.nanmean(vals(ids, m)) - mu[m]) / sd[m]
print(f"rendered {len(meas)} of {len(rows)}")
silent = [i for i in meas if (meas[i].get("loudness") if meas[i].get("loudness") is not None else -99) < -60]  # None = silent
print("silent (< -60 LUFS):", {g: sum(rows[i]["group"] == g for i in silent) for g in ["chaos", "flow", "real"]})
words = sorted({(r["axis"], r["word"]) for r in rows.values() if r["group"] == "real"})
print("\nmean z-score vs all real leads (0 = average real lead)")
print(f"{'word':10} {'group':7}" + "".join(f"{NAMES[m][:13]:>14}" for m in NAMES) + "   judge")
for a, w in words:
    g = {"chaos": chaos, "flow 90%": [i for i, r in rows.items() if r.get("word") == w and r.get("stop") == "0.9"],
         "flow end": [i for i, r in rows.items() if r.get("word") == w and r.get("stop") == "1"],
         **{f"flow {round(float(s) * 100)}%": [i for i, r in rows.items() if r.get("word") == w and r.get("stop") == s] for s in ["1.25", "1.5"] if any(r.get("stop") == s for r in rows.values())},
         f"real": [i for i, r in rows.items() if r.get("word") == w and r["group"] == "real"]}
    for name, ids in g.items():
        j = np.mean([rows[i]["judge"] for i in ids]) if name != "chaos" else float("nan")
        print(f"{w if name == 'chaos' else '':10} {name:9}" + "".join(f"{z(ids, m):14.2f}" for m in NAMES) + (f"   {j:.2f}" if j == j else ""))
    print()

# Gaming, directly: train a small audio-only classifier (measures -> word) on
# the real leads, and ask it what the flowed ends sound like.
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
feat = [k for k in next(iter(meas.values())) if isinstance(next(iter(meas.values()))[k], (int, float))]
def X(ids): return np.nan_to_num(np.array([[meas[i][k] for k in feat] for i in ids if i in meas], dtype=float))
for a in ["character", "motion"]:
    ws = [w for aa, w in words if aa == a]
    tr = [(i, rows[i]["word"]) for i in real_all if rows[i]["axis"] == a and i in meas]
    sc = StandardScaler().fit(X([i for i, _ in tr]))
    clf = LogisticRegression(C=0.3, max_iter=3000).fit(sc.transform(X([i for i, _ in tr])), [w for _, w in tr])
    # leave-one-out-ish reference: cross-validated accuracy on the real leads
    from sklearn.model_selection import cross_val_score
    cv = cross_val_score(LogisticRegression(C=0.3, max_iter=3000), sc.transform(X([i for i, _ in tr])), [w for _, w in tr], cv=5).mean()
    print(f"audio-only {a} classifier, trained on the real leads (cross-validated accuracy {cv:.2f}, chance {1 / len(ws):.2f}):")
    for w in ws:
        for stop in [s for s in ["0.9", "1", "1.25", "1.5"] if any(r.get("stop") == s for r in rows.values())]:
            ids = [i for i, r in rows.items() if r.get("word") == w and r.get("stop") == stop and i in meas]
            pred = clf.predict(sc.transform(X(ids)))
            print(f"   flowed {w:9} {('90%' if stop == '0.9' else 'end' if stop == '1' else f'{round(float(stop) * 100)}%'):4}: heard as {w} {np.mean(pred == w):.2f}   most often: " + ", ".join(f"{p} {c}" for p, c in sorted(zip(*np.unique(pred, return_counts=True)), key=lambda x: -x[1])[:3]))
    ids = [i for i in chaos if i in meas]
    pred = clf.predict(sc.transform(X(ids)))
    print(f"   chaos starts      : most often " + ", ".join(f"{p} {c}" for p, c in sorted(zip(*np.unique(pred, return_counts=True)), key=lambda x: -x[1])[:3]))
