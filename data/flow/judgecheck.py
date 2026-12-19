"""How good is the judge? (out/judge.pt, trained in train.py)
1. On held-out Randomize rolls: accuracy, top-2, majority baseline, calibration, confusions.
2. Against your ears: the check-up's sounds you rated Good / OK / Bad for their word.
3. Against the audio: the sweep's renders, judge's P(word) vs measured traits.
"""
import json, numpy as np, torch, torch.nn.functional as F
from scipy.stats import spearmanr
from model import Judge
OUT = "data/flow/out/"
meta = json.load(open(OUT + "meta.json")); n, D, AXES = meta["n"], meta["dims"], meta["labelAxes"]
options = {a: sorted({l[i] for l in meta["labels"]}) for i, a in enumerate(AXES)}
L = np.array([[options[a].index(l[i]) for i, a in enumerate(AXES)] for l in meta["labels"]])
K = [len(options[a]) for a in AXES]
judge = Judge(D, K); judge.load_state_dict(torch.load(OUT + "judge.pt", map_location="cpu")); judge.eval()
def P(x):
    with torch.no_grad(): return [F.softmax(o, 1).numpy() for o in judge(torch.tensor(np.asarray(x, dtype=np.float32)))]

held = np.arange(int(n * 0.95), n)
X1 = np.memmap(OUT + "targets.f16", dtype=np.float16, mode="r", shape=(n, D))
p = P(X1[held]); y = L[held]
print("1. Held-out Randomize rolls (5,000)")
print(f"{'axis':10} {'acc':>6} {'top-2':>6} {'majority':>9} {'calibration':>12}")
for i, a in enumerate(AXES):
    acc = (p[i].argmax(1) == y[:, i]).mean(); top2 = (np.argsort(-p[i], 1)[:, :2] == y[:, [i]]).any(1).mean()
    maj = np.bincount(y[:, i], minlength=K[i]).max() / len(y)
    conf = p[i].max(1); bins = np.digitize(conf, [.4, .6, .8]); cal = " ".join(f"{conf[bins == b].mean():.2f}→{(p[i].argmax(1) == y[:, i])[bins == b].mean():.2f}" for b in range(4) if (bins == b).sum() > 50)
    print(f"{a:10} {acc:6.3f} {top2:6.3f} {maj:9.3f}   {cal}")
print("   (calibration: average confidence → how often right, in confidence bands)")
for a in ["character", "motion"]:
    i = AXES.index(a); pred = p[i].argmax(1)
    print(f"\n   {a}: per word, how often right, and what it's mistaken for")
    for w, name in enumerate(options[a]):
        m = y[:, i] == w
        if m.sum() < 20: continue
        wrong = np.bincount(pred[m], minlength=K[i]); wrong[w] = 0
        top = np.argsort(-wrong)[:2]
        print(f"   {name:10} right {(pred[m] == w).mean():.2f}  (n={m.sum()})  mistaken for " + ", ".join(f"{options[a][t]} {wrong[t] / m.sum():.2f}" for t in top))

rows = json.load(open(OUT + "judgecheck.json"))
X = np.fromfile(OUT + "judgecheck.f32", dtype=np.float32).reshape(len(rows), D)
pc = P(X)
print("\n2. Your check-up ratings (sounds you rated as fitting their word or not)")
for a in ["character", "motion", "quality"]:
    i = AXES.index(a)
    idx = [k for k, r in enumerate(rows) if r["set"] == "checkup" and r["pass"] == a and r["option"] in options[a]]
    pw = np.array([pc[i][k, options[a].index(rows[k]["option"])] for k in idx])
    right = np.array([pc[i][k].argmax() == options[a].index(rows[k]["option"]) for k in idx])
    rating = np.array([rows[k]["rating"] for k in idx])
    s = "  ".join(f"{r}: P(word) {pw[rating == r].mean():.2f}, top pick {right[rating == r].mean():.2f} (n={(rating == r).sum()})" for r in ["good", "ok", "bad"] if (rating == r).any())
    print(f"   {a:10} {s}")
    if a == "character":
        print("     per word (good-rated sounds): judge's top pick is the word")
        for w in options[a]:
            m = np.array([rows[k]["option"] == w for k in idx]) & (rating == "good")
            if m.sum(): print(f"       {w:10} {right[m].mean():.2f} (n={m.sum()})")

print("\n3. The sweep's renders: does the judge's P(word) follow the measured sound? (Spearman, within each Type)")
sw = [k for k, r in enumerate(rows) if r["set"] == "sweep"]
types = np.array([rows[k]["labels"]["type"] for k in sw])
def meas(name): return np.array([rows[k]["measures"].get(name, np.nan) for k in sw], dtype=float)
def judgep(a, w): return pc[AXES.index(a)][sw, options[a].index(w)]
def labelled(a, w): return np.array([rows[k]["labels"].get(a) == w for k in sw], dtype=float)
tests = [("character", "bright", "centroid", "+"), ("character", "dark", "centroid", "-"), ("character", "buzzy", "roughness", "+"),
         ("character", "gritty", "roughness", "+"), ("character", "metallic", "peakiness", "+"), ("character", "warm", "centroid", "-"),
         ("motion", "still", "heldCentStd", "-"), ("motion", "wobble", "heldCentStd", "+"), ("motion", "vibrato", "heldCentStd", "+"),
         ("motion", "pulse", "heldDbStd", "+"), ("motion", "chaotic", "flux", "+"), ("quality", "industrial", "hfShare", "+")]
print(f"   {'word':20} {'measure':12} {'judge':>6} {'label':>6}   (label = the roll's own word, as a ceiling-ish reference)")
for a, w, m, sign in tests:
    v = meas(m); jp = judgep(a, w); lb = labelled(a, w)
    rs, rl = [], []
    for t in set(types):
        q = (types == t) & ~np.isnan(v)
        if q.sum() > 100 and lb[q].std() > 0:
            rs.append(spearmanr(jp[q], v[q])[0]); rl.append(spearmanr(lb[q], v[q])[0])
    print(f"   {a + ':' + w:20} {m:12} {np.nanmean(rs):6.2f} {np.nanmean(rl):6.2f}   expected {sign}")
