"""How strong should guidance be? For each guidance, walk 300 held-out Chaos
rolls to 10 words (Type lead) and report how much of the result is specific
to the word, how far apart two words land from the same roll, the judge's
P(word), whether it still reads as a lead, and how much leaves the box.
  python data/flow/guidance.py <run>
"""
import json, sys, itertools, numpy as np, torch
from model import Flow, Judge, TokenFlow
from parts import Parts
OUT = "data/flow/out/"; RUN = sys.argv[1]; dev = "mps" if torch.backends.mps.is_available() else "cpu"
meta = json.load(open(OUT + "meta.json")); n, D, AXES = meta["n"], meta["dims"], meta["labelAxes"]
saved = torch.load(f"{OUT}runs/{RUN}/model.pt", weights_only=False); options = saved["options"]; K = [len(options[a]) for a in AXES]
flow = (TokenFlow(D, K, Parts(OUT + "layout.json")) if saved.get("model") == "tokens" else Flow(D, K, h=saved.get("hidden", 1024))).to(dev)
flow.load_state_dict(saved["flow"]); flow.eval()
judge = Judge(D, K).to(dev); judge.load_state_dict(torch.load(OUT + "judge.pt")); judge.eval()
X0 = np.memmap(OUT + "starts.f16", dtype=np.float16, mode="r", shape=(n, D))
starts = torch.tensor(X0[n - 300:].astype(np.float32), device=dev); N = len(starts)
lead = options["type"].index("lead")
CW = ["buzzy", "dark", "bright", "metallic", "glassy", "warm"]
words = [("character", w) for w in CW] + [("motion", w) for w in ["wobble", "pulse", "vibrato", "chaotic"]]
def run(a, w, g):
    c = torch.tensor([[lead] + K[1:]] * N, device=dev); f = c.clone(); c[:, AXES.index(a)] = options[a].index(w); x = starts.clone()
    with torch.no_grad():
        for k in range(40):
            t = torch.full((N,), k / 40, device=dev); vf = flow(x, t, f); x = x + (vf + g * (flow(x, t, c) - vf)) / 40
        o = judge(x)
        return x.cpu().numpy(), torch.softmax(o[AXES.index(a)], 1)[:, options[a].index(w)].mean().item(), torch.softmax(o[0], 1)[:, lead].mean().item()
print(f"{'guidance':>8} {'word-specific':>14} {'same roll, 2 words':>19} {'judge P(word)':>14} {'still a lead':>13} {'outside box':>12}")
for g in [float(v) for v in (sys.argv[2].split(",") if len(sys.argv) > 2 else "1,2,4,6,8,12".split(","))]:
    ends, ps, pts = {}, [], []
    for a, w in words:
        ends[w], p, pt = run(a, w, g); ps.append(p); pts.append(pt)
    m = np.mean(list(ends.values()), 0)
    spec = np.mean([np.linalg.norm(e - m, axis=1).mean() for e in ends.values()])
    two = np.mean([np.linalg.norm(ends[a] - ends[b], axis=1).mean() for a, b in itertools.combinations(CW, 2)])
    out = np.mean([((e < -1.001) | (e > 1.001)).mean() for e in ends.values()])
    print(f"{g:8g} {spec:14.2f} {two:19.2f} {np.mean(ps):14.2f} {np.mean(pts):13.2f} {out:12.3f}", flush=True)
