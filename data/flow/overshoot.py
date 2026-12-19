"""Walking past 100%: keep taking the flow's steps after t = 1 and see what
happens, without rendering. Two ways to keep going: feed the network t held
at 1 ("hold"), or let t run past 1, which it never saw in training ("run").
For each stop: the judge's P(word) and P(lead); how Chaos-like the result is
(a classifier telling Chaos rolls from Randomize rolls by positions); the
distance to the nearest real lead; the word's own share of the move; and
how much of the result is pushed outside the box (clipped).
  python data/flow/overshoot.py <run> [guidance]
"""
import json, sys, itertools, numpy as np, torch
from sklearn.linear_model import LogisticRegression
from model import Flow, Judge, TokenFlow
from parts import Parts
OUT = "data/flow/out/"; RUN = sys.argv[1]; G = float(sys.argv[2]) if len(sys.argv) > 2 else 2.0
dev = "mps" if torch.backends.mps.is_available() else "cpu"
meta = json.load(open(OUT + "meta.json")); n, D, AXES = meta["n"], meta["dims"], meta["labelAxes"]
saved = torch.load(f"{OUT}runs/{RUN}/model.pt", weights_only=False); options = saved["options"]; K = [len(options[a]) for a in AXES]
L = np.array([[options[a].index(l[i]) for i, a in enumerate(AXES)] for l in meta["labels"]])
flow = (TokenFlow(D, K, Parts(OUT + "layout.json")) if saved.get("model") == "tokens" else Flow(D, K, h=saved.get("hidden", 1024))).to(dev)
flow.load_state_dict(saved["flow"]); flow.eval()
judge = Judge(D, K).to(dev); judge.load_state_dict(torch.load(OUT + "judge.pt")); judge.eval()
X0 = np.memmap(OUT + "starts.f16", dtype=np.float16, mode="r", shape=(n, D)); X1 = np.memmap(OUT + "targets.f16", dtype=np.float16, mode="r", shape=(n, D))
lead = options["type"].index("lead")
# Chaos-ness: Chaos rolls vs Randomize leads, from positions (training rows only).
tr = np.random.default_rng(0).choice(int(n * 0.95), 8000, replace=False)
leads = tr[L[tr, 0] == lead]
chaosy = LogisticRegression(C=0.05, max_iter=2000).fit(np.vstack([X0[tr[:3000]], X1[leads]]).astype(np.float32), [1] * 3000 + [0] * len(leads))
ref = torch.tensor(X1[leads].astype(np.float32), device=dev)
starts = torch.tensor(X0[n - 200:].astype(np.float32), device=dev); N = len(starts)
CW = ["buzzy", "dark", "bright", "metallic", "glassy", "warm"]
words = [("character", w) for w in CW] + [("motion", w) for w in ["wobble", "pulse", "vibrato", "chaotic"]]
STOPS = [0.9, 1.0, 1.1, 1.25, 1.5, 2.0]
def walk(a, w, mode):
    c = torch.tensor([[lead] + K[1:]] * N, device=dev); f = c.clone(); c[:, AXES.index(a)] = options[a].index(w)
    x = starts.clone(); keep = {}
    with torch.no_grad():
        for k in range(int(40 * max(STOPS))):
            tv = k / 40 if mode == "run" else min(k / 40, 1.0)
            t = torch.full((N,), tv, device=dev); vf = flow(x, t, f); x = x + (vf + G * (flow(x, t, c) - vf)) / 40
            s = round((k + 1) / 40, 4)
            if s in STOPS: keep[s] = x.clone()
    return keep
def score(x, a, w):
    with torch.no_grad():
        o = judge(x.clamp(-1, 1))
        pw = torch.softmax(o[AXES.index(a)], 1)[:, options[a].index(w)].mean().item(); pl = torch.softmax(o[0], 1)[:, lead].mean().item()
        near = torch.cdist(x.clamp(-1, 1), ref).min(1).values.mean().item()
    xn = x.clamp(-1, 1).cpu().numpy()
    return pw, pl, chaosy.predict_proba(xn)[:, 1].mean(), near, ((x < -1.001) | (x > 1.001)).float().mean().item()
with torch.no_grad(): base_near = torch.cdist(torch.tensor(X1[n - 400:][L[n - 400:, 0] == lead].astype(np.float32), device=dev), ref).min(1).values.mean().item()
print(f"guidance {G}; a real held-out lead is {base_near:.2f} from its nearest training lead; Chaos-ness of real leads {chaosy.predict_proba(X1[n - 400:][L[n - 400:, 0] == lead].astype(np.float32))[:, 1].mean():.2f}, of Chaos rolls {chaosy.predict_proba(X0[n - 400:].astype(np.float32))[:, 1].mean():.2f}")
for mode in ["hold", "run"]:
    ends = {w: walk(a, w, mode) for a, w in words}
    print(f"\n{mode}: {'stop':>5} {'P(word)':>8} {'P(lead)':>8} {'Chaos-ness':>11} {'to nearest lead':>16} {'word-specific':>14} {'outside box':>12}")
    for s in STOPS:
        sc = np.array([score(ends[w][s], a, w) for a, w in words]).mean(0)
        e = {w: ends[w][s].clamp(-1, 1).cpu().numpy() for _, w in words}; m = np.mean(list(e.values()), 0)
        spec = np.mean([np.linalg.norm(v - m, axis=1).mean() for v in e.values()])
        print(f"{'':6}{s:5g} {sc[0]:8.2f} {sc[1]:8.2f} {sc[2]:11.2f} {sc[3]:16.2f} {spec:14.2f} {sc[4]:12.3f}", flush=True)
