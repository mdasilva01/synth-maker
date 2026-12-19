"""Every Character x Motion combo, Type lead, walked from the same 4 held-out
Chaos rolls (the listening page's #1-4) with joint guidance: the push is
(all the words together) minus (all free). Stops 0, 1/2, 90%, end, 125%,
150% (t runs on past 1). The judge's report is P(character) x P(motion) on
200 Chaos rolls; "rolls" is the same for real held-out rolls of that combo.
Writes data/flow/out/runs/<run>-combos/paths.json (then listen.mjs).
  python data/flow/combos.py <run> [guidance]
"""
import json, os, sys, numpy as np, torch
from model import Flow, Judge, TokenFlow
from parts import Parts
OUT = "data/flow/out/"; RUN = sys.argv[1]; G = float(sys.argv[2]) if len(sys.argv) > 2 else 2.0
dev = "mps" if torch.backends.mps.is_available() else "cpu"
STOPS = (0, .5, .9, 1, 1.25, 1.5)
meta = json.load(open(OUT + "meta.json")); n, D, AXES = meta["n"], meta["dims"], meta["labelAxes"]
saved = torch.load(f"{OUT}runs/{RUN}/model.pt", weights_only=False); options = saved["options"]; K = [len(options[a]) for a in AXES]
L = np.array([[options[a].index(l[i]) for i, a in enumerate(AXES)] for l in meta["labels"]])
flow = (TokenFlow(D, K, Parts(OUT + "layout.json")) if saved.get("model") == "tokens" else Flow(D, K, h=saved.get("hidden", 1024))).to(dev)
flow.load_state_dict(saved["flow"]); flow.eval()
judge = Judge(D, K).to(dev); judge.load_state_dict(torch.load(OUT + "judge.pt")); judge.eval()
X0 = np.memmap(OUT + "starts.f16", dtype=np.float16, mode="r", shape=(n, D)); X1 = np.memmap(OUT + "targets.f16", dtype=np.float16, mode="r", shape=(n, D))
held = np.arange(int(n * 0.95), n); lead = options["type"].index("lead")
C, M = AXES.index("character"), AXES.index("motion")
F32 = lambda a: torch.tensor(np.asarray(a, dtype=np.float32), device=dev)
starts = np.vstack([X0[held[:4]], X0[held[100:296]]]).astype(np.float32)  # 4 to hear + 196 more to score
N = len(starts)
def both(x, ci, mi):
    with torch.no_grad(): o = judge(F32(x))
    return (torch.softmax(o[C], 1)[:, ci] * torch.softmax(o[M], 1)[:, mi]).cpu().numpy()
paths, report = [], {}
free = torch.tensor([[lead] + K[1:]] * N, device=dev)
for cw in options["character"]:
    for mw in options["motion"]:
        ci, mi = options["character"].index(cw), options["motion"].index(mw)
        c = free.clone(); c[:, C] = ci; c[:, M] = mi
        x = F32(starts); keep = {0: starts}
        with torch.no_grad():
            for k in range(int(40 * max(STOPS))):
                t = torch.full((N,), k / 40, device=dev); vf = flow(x, t, free); x = x + (vf + G * (flow(x, t, c) - vf)) / 40
                if round((k + 1) / 40, 4) in STOPS: keep[round((k + 1) / 40, 4)] = x.clamp(-1, 1).cpu().numpy()
        real = held[(L[held, C] == ci) & (L[held, M] == mi)]
        key = f"{cw}:{cw} + {mw}"
        report[key] = {"stops": {f"{t:g}": round(float(both(v, ci, mi).mean()), 3) for t, v in keep.items()}, "rolls": round(float(both(X1[real], ci, mi).mean()), 3) if len(real) else 0}
        for j in range(4):
            paths.append({"chaos": int(held[j]), "axis": cw, "word": f"{cw} + {mw}", "points": {f"{t:g}": [round(float(u), 5) for u in v[j]] for t, v in keep.items()}})
    print(cw, {mw: report[f"{cw}:{cw} + {mw}"]["stops"]["1.5"] for mw in options["motion"]}, flush=True)
dest = f"{OUT}runs/{RUN}-combos/"; os.makedirs(dest, exist_ok=True)
json.dump({"run": f"{RUN}-combos", "type": "lead", "guidance": G, "paths": paths, "report": report}, open(dest + "paths.json", "w"))
