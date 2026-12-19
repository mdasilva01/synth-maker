"""What the first flow learned: held-out loss against baselines, what each
word pushes (500 held-out Chaos rolls, Type lead, against no word), and one
path step by step. Writes data/flow/out/learned.json (learned.mjs reads it
out in settings)."""
import json
import numpy as np, torch
from scipy.optimize import linear_sum_assignment
from model import Flow, Judge

OUT = "data/flow/out/"
dev = "mps" if torch.backends.mps.is_available() else "cpu"
torch.manual_seed(1); np.random.seed(1)
meta = json.load(open(OUT + "meta.json")); n, D = meta["n"], meta["dims"]
X1 = np.fromfile(OUT + "targets.f16", dtype=np.float16).reshape(n, D).astype(np.float32)
X0 = np.fromfile(OUT + "starts.f16", dtype=np.float16).reshape(n, D).astype(np.float32)
saved = torch.load(OUT + "model.pt", weights_only=False); options = saved["options"]
AXES = saved["axes"]
K = [len(options[a]) for a in AXES]
L = np.array([[options[a].index(l[i]) for i, a in enumerate(AXES)] for l in meta["labels"]])
flow = Flow(D, K, h=saved["hidden"]).to(dev); flow.load_state_dict(saved["flow"]); flow.eval()
T = lambda a: torch.tensor(a, device=dev)
held = np.where(np.arange(n) >= int(n * 0.95))[0]; tr = np.where(np.arange(n) < int(n * 0.95))[0]

# --- Loss: held-out vs training, against baselines, by time ---
vmean = (X1[tr[:20000]] - X0[tr[:20000]]).mean(0)
def losses(rows, batches=40, B=512):
    out = {"flow": [], "flow, words left free": [], "zero velocity": [], "average velocity": []}; by_t = np.zeros((5, 2))
    for _ in range(batches):
        b1, b0 = np.random.choice(rows, B), np.random.choice(rows, B)
        x0, x1 = T(X0[b0]), T(X1[b1])
        r, c = linear_sum_assignment(torch.cdist(x0, x1).cpu().numpy()); x0 = x0[T(r[np.argsort(c)])]
        t = torch.rand(B, device=dev); xt = (1 - t[:, None]) * x0 + t[:, None] * x1; v = x1 - x0
        with torch.no_grad():
            e = ((flow(xt, t, T(L[b1])) - v) ** 2).mean(1)
            ef = ((flow(xt, t, T(np.array([K] * B))) - v) ** 2).mean(1)
        out["flow"].append(e.mean().item()); out["flow, words left free"].append(ef.mean().item())
        out["zero velocity"].append((v ** 2).mean().item()); out["average velocity"].append(((v - T(vmean)) ** 2).mean().item())
        for k, (tt, ee) in enumerate(zip(t.cpu().numpy(), e.cpu().numpy())): by_t[min(4, int(tt * 5))] += [ee, 1]
    return {k: round(float(np.mean(v)), 4) for k, v in out.items()} | {"flow by t (fifths)": [round(a / b, 4) for a, b in by_t]}
metrics = {"held out": losses(held), "training": losses(tr)}
for k, v in metrics.items(): print(k, v)

def sample(x0, cond, free, w=2.0, steps=32, every=False):
    x = T(np.asarray(x0, dtype=np.float32)); c, f = T(cond), T(free); path = [x.cpu().numpy()]
    with torch.no_grad():
        for k in range(steps):
            t = torch.full((len(x),), k / steps, device=dev)
            vf = flow(x, t, f); x = x + (vf + w * (flow(x, t, c) - vf)) / steps
            if every or k == steps - 1: path.append(x.cpu().numpy())
    return path

# --- What each word pushes: ends with the word vs with no word ---
lead = options["type"].index("lead"); starts = X0[held][:500]
row = lambda ci=None: [lead] + [ci if (a == "character" and ci is not None) else K[i] for i, a in enumerate(AXES) if i > 0]
free = np.array([row()] * len(starts))
ends = {"(no word)": sample(starts, free, free)[-1]}
for ci, word in enumerate(options["character"]):
    ends[word] = sample(starts, np.array([row(ci)] * len(starts)), free)[-1]
# --- One path, every step: the first held-out Chaos roll toward Buzzy ---
path = sample(starts[:1], np.array([row(options["character"].index("buzzy"))]), free[:1], every=True)
json.dump({"metrics": metrics, "chaos": int(held[0]), "starts": starts[:500].round(5).tolist(),
           "ends": {w: e.round(5).tolist() for w, e in ends.items()}, "path": [p[0].round(5).tolist() for p in path]}, open(OUT + "learned.json", "w"))
print("wrote", OUT + "learned.json")
