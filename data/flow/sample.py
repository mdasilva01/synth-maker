"""Samples for the render check (measure.mjs): N held-out Chaos rolls walked to
each listening word with a run's flow, kept at 90% and the end, plus N real
held-out Randomize leads of each word. Positions only; measure.mjs decodes.
  python data/flow/sample.py <run> [N] [past]
"past" samples only flowed results at 125% and 150% (t runs on past 1),
from the same Chaos rolls, into samples-past.json.
"""
import json, sys, numpy as np, torch
from model import Flow, Judge, TokenFlow
from parts import Parts
OUT = "data/flow/out/"; RUN = sys.argv[1]; N = int(sys.argv[2]) if len(sys.argv) > 2 else 20
PAST = len(sys.argv) > 3 and sys.argv[3] == "past"; KEEP = {50: "1.25", 60: "1.5"} if PAST else {36: "0.9", 40: "1"}
dev = "mps" if torch.backends.mps.is_available() else "cpu"
meta = json.load(open(OUT + "meta.json")); n, D, AXES = meta["n"], meta["dims"], meta["labelAxes"]
saved = torch.load(f"{OUT}runs/{RUN}/model.pt", weights_only=False); options = saved["options"]
K = [len(options[a]) for a in AXES]
L = np.array([[options[a].index(l[i]) for i, a in enumerate(AXES)] for l in meta["labels"]])
flow = (TokenFlow(D, K, Parts(OUT + "layout.json")) if saved.get("model") == "tokens" else Flow(D, K, h=saved.get("hidden", 1024))).to(dev)
flow.load_state_dict(saved["flow"]); flow.eval()
judge = Judge(D, K).to(dev); judge.load_state_dict(torch.load(OUT + "judge.pt")); judge.eval()
X0 = np.memmap(OUT + "starts.f16", dtype=np.float16, mode="r", shape=(n, D))
X1 = np.memmap(OUT + "targets.f16", dtype=np.float16, mode="r", shape=(n, D))
held = np.arange(int(n * 0.95), n)
starts = held[100:100 + N]  # not the listening page's rolls, not the 500 scored in training... overlap is fine
lead = options["type"].index("lead")
WORDS = [("character", w) for w in ["buzzy", "dark", "bright", "metallic", "glassy", "warm"]] + [("motion", w) for w in ["wobble", "pulse", "vibrato", "chaotic"]]
F32 = lambda a: torch.tensor(np.asarray(a, dtype=np.float32), device=dev)
def judged(x, a, w):
    with torch.no_grad(): return torch.softmax(judge(F32(x))[AXES.index(a)], 1)[:, options[a].index(w)].cpu().numpy()
rows = [] if PAST else [{"group": "chaos", "id": f"chaos{k}", "u": X0[k].astype(np.float32)} for k in starts]
for a, w in WORDS:
    c = np.array([[lead] + K[1:]] * N); c[:, AXES.index(a)] = options[a].index(w); f = np.array([[lead] + K[1:]] * N)
    x = F32(X0[starts]); ct, ft = torch.tensor(c, device=dev), torch.tensor(f, device=dev)
    with torch.no_grad():
        kept = {}
        for k in range(max(KEEP)):
            t = torch.full((N,), k / 40, device=dev); vf = flow(x, t, ft); x = x + (vf + 2.0 * (flow(x, t, ct) - vf)) / 40
            if k + 1 in KEEP: kept[KEEP[k + 1]] = x.clamp(-1, 1).cpu().numpy()
    for stop, xs in kept.items():
        p = judged(xs, a, w)
        rows += [{"group": "flow", "axis": a, "word": w, "stop": stop, "id": f"{w}.{stop}.{j}", "judge": float(p[j]), "u": xs[j]} for j in range(N)]
    if PAST: continue
    real = held[(L[held, 0] == lead) & (L[held, AXES.index(a)] == options[a].index(w))][:N]
    p = judged(X1[real], a, w)
    rows += [{"group": "real", "axis": a, "word": w, "id": f"{w}.real.{j}", "judge": float(p[j]), "u": X1[k].astype(np.float32)} for j, k in enumerate(real)]
for r in rows: r["u"] = [round(float(v), 5) for v in np.clip(r["u"], -1, 1)]
json.dump(rows, open(f"{OUT}runs/{RUN}/samples{'-past' if PAST else ''}.json", "w"))
print(len(rows), "samples")
