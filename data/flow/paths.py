"""The listening page's paths for a run at another guidance: one path per word
of every describing axis, each from its own held-out Chaos roll, with the
judge's report on 500.
Stops past 1 keep walking (t runs on past 1, as overshoot.py's "run").
Writes data/flow/out/runs/<run>-g<guidance>[-past]/paths.json (then listen.mjs).
  python data/flow/paths.py <run> <guidance> [past]
"""
import json, os, sys, numpy as np, torch
from model import Flow, Judge, TokenFlow
from parts import Parts
OUT = "data/flow/out/"; RUN, G = sys.argv[1], float(sys.argv[2]); dev = "mps" if torch.backends.mps.is_available() else "cpu"
PAST = len(sys.argv) > 3 and sys.argv[3] == "past"
STOPS = (0, .25, .5, .75, .9, 1) + ((1.25, 1.5, 1.75, 2) if PAST else ())
meta = json.load(open(OUT + "meta.json")); n, D, AXES = meta["n"], meta["dims"], meta["labelAxes"]
saved = torch.load(f"{OUT}runs/{RUN}/model.pt", weights_only=False); options = saved["options"]; K = [len(options[a]) for a in AXES]
L = np.array([[options[a].index(l[i]) for i, a in enumerate(AXES)] for l in meta["labels"]])
flow = (TokenFlow(D, K, Parts(OUT + "layout.json")) if saved.get("model") == "tokens" else Flow(D, K, h=saved.get("hidden", 1024))).to(dev)
flow.load_state_dict(saved["flow"]); flow.eval()
judge = Judge(D, K).to(dev); judge.load_state_dict(torch.load(OUT + "judge.pt")); judge.eval()
X0 = np.memmap(OUT + "starts.f16", dtype=np.float16, mode="r", shape=(n, D))
X1 = np.memmap(OUT + "targets.f16", dtype=np.float16, mode="r", shape=(n, D))
held = np.arange(int(n * 0.95), n); lead = options["type"].index("lead")
F32 = lambda a: torch.tensor(np.asarray(a, dtype=np.float32), device=dev)
def cond(axis, word, count):
    row = [lead] + K[1:]
    if axis: row[AXES.index(axis)] = options[axis].index(word)
    return torch.tensor([row] * count, device=dev)
def sample(x0, c, f):
    x = F32(x0); path = {0: x.cpu().numpy()}
    with torch.no_grad():
        for k in range(int(40 * max(STOPS))):
            t = torch.full((len(x),), k / 40, device=dev); vf = flow(x, t, f); x = x + (vf + G * (flow(x, t, c) - vf)) / 40
            if any(abs((k + 1) / 40 - q) < 1e-9 for q in STOPS): path[(k + 1) / 40] = x.cpu().numpy()
    return path
def judged(x, a, w):
    with torch.no_grad(): return torch.softmax(judge(F32(x))[AXES.index(a)], 1)[:, options[a].index(w)].cpu().numpy()
LISTEN = [(a, w) for a in ["character", "motion", "quality", "density"] for w in options[a]]
starts = X0[held][:500]; report = {}; paths = []
for a, w in LISTEN:
    p = sample(starts, cond(a, w, 500), cond(None, None, 500))
    wi = options[a].index(w); real = held[(L[held, AXES.index(a)] == wi)]
    report[f"{a}:{w}"] = {"stops": {f"{t:g}": round(float(judged(x, a, w).mean()), 3) for t, x in p.items()}, "rolls": round(float(judged(X1[real], a, w).mean()), 3)}
    j = len(paths)  # word j walks from held roll j, so no two words share a roll
    paths.append({"chaos": int(held[j]), "axis": a, "word": w, "points": {f"{t:g}": [round(float(v), 5) for v in x[j]] for t, x in p.items()}})
    print(a, w, report[f"{a}:{w}"]["stops"]["1"], flush=True)
name = f"{RUN}-g{G:g}" + ("-past" if PAST else ""); dest = f"{OUT}runs/{name}/"; os.makedirs(dest, exist_ok=True)
json.dump({"run": name, "type": "lead", "guidance": G, "paths": paths, "report": report}, open(dest + "paths.json", "w"))
