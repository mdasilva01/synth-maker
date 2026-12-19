"""The flow: from Chaos rolls to Randomize rolls, steered by every word a roll
records (Type, Character, Motion, Quality, and the hidden Density, FX
variant, unison spread and wide pan), in walk positions (compact layout,
src/lib/walk/positions.js).

Rectified flow: x_t = (1 - t) x0 + t x1, x0 a Chaos roll, x1 a Randomize roll,
pairs matched within each batch by optimal transport, and optionally part by
part (parts.py: the Chaos roll's slots reordered to line up with the
target's). Pairing: "random" doesn't match at all; "plain" minimises the squared distance of all positions;
"audible" minimises how different the pair would sound (metric.py: weights
from the step-sensitivity sweep, silent settings left out); "match" is plain
then part by part. A network learns the velocity x1 - x0 from x_t, t and the labels
(each hidden 30% of the time, so any can be left free). Sampling: Euler
steps with classifier-free guidance on the words given.

Two networks (model.py): "flat" reads the whole list at once; "tokens" reads
one token per part with shared weights per kind.

A judge reads a roll's labels from its positions alone (no rendering); it's
trained once (out/judge.pt) so every run is scored by the same judge.

  python data/flow/train.py [steps] [flat|tokens] [random|plain|audible|match] [name]
  (writes data/flow/out/runs/<name, default model-pairing>/; saves a checkpoint
  every 2,500 steps and picks up from it if one is there)
"""
import json, os, sys, time
import numpy as np, torch, torch.nn.functional as F
from scipy.optimize import linear_sum_assignment
from model import Flow, Judge, TokenFlow
from parts import Parts
from metric import Audible

torch.manual_seed(0); np.random.seed(0)
OUT = "data/flow/out/"
STEPS = int(sys.argv[1]) if len(sys.argv) > 1 else 30000
MODEL = sys.argv[2] if len(sys.argv) > 2 else "tokens"
PAIRING = sys.argv[3] if len(sys.argv) > 3 else "match"
RUN = f"{OUT}runs/{sys.argv[4] if len(sys.argv) > 4 else f'{MODEL}-{PAIRING}'}/"
os.makedirs(RUN, exist_ok=True)
STOPS = (0, .25, .5, .75, .9, 1)
B = 512
dev = "mps" if torch.backends.mps.is_available() else "cpu"
meta = json.load(open(OUT + "meta.json"))
n, D, AXES = meta["n"], meta["dims"], meta["labelAxes"]
options = {a: sorted({l[i] for l in meta["labels"]}) for i, a in enumerate(AXES)}
L = np.array([[options[a].index(l[i]) for i, a in enumerate(AXES)] for l in meta["labels"]])
K = [len(options[a]) for a in AXES]
held = np.arange(n) >= int(n * 0.95)
tr = np.where(~held)[0]
T = lambda a: torch.tensor(a, device=dev)
F32 = lambda a: T(np.asarray(a, dtype=np.float32))


class Batches(torch.utils.data.IterableDataset):
    """Training batches, paired (and part-matched) in worker processes."""
    def __init__(self, start=0): self.start = start  # a resumed run draws fresh batches

    def __iter__(self):
        info = torch.utils.data.get_worker_info()
        rng = np.random.default_rng([1000 + (info.id if info else 0), self.start])
        # In memory (about 420 MB a worker): random rows from the file on disk took ~90 ms a batch.
        X0 = np.fromfile(OUT + "starts.f16", dtype=np.float16).reshape(n, D)
        X1 = np.fromfile(OUT + "targets.f16", dtype=np.float16).reshape(n, D)
        parts = Parts(OUT + "layout.json") if PAIRING == "match" else None
        audible = Audible(OUT + "metric.json") if PAIRING == "audible" else None
        while True:
            b1, b0 = np.sort(rng.choice(tr, B)), np.sort(rng.choice(tr, B))
            x1, x0 = X1[b1].astype(np.float32), X0[b0].astype(np.float32)
            if PAIRING != "random":  # random: the batch's own order, no matching (plain flow matching)
                cost = audible.cost(x0, x1) if audible else (x0 ** 2).sum(1)[:, None] + (x1 ** 2).sum(1)[None] - 2 * x0 @ x1.T
                r, c = linear_sum_assignment(cost)
                x0 = x0[r[np.argsort(c)]]
            if parts: x0 = parts.match(x0, x1).astype(np.float32)
            yield x0, x1, L[b1]


if __name__ == "__main__":
    X1 = np.fromfile(OUT + "targets.f16", dtype=np.float16).reshape(n, D)
    X0 = np.fromfile(OUT + "starts.f16", dtype=np.float16).reshape(n, D)
    print(MODEL, PAIRING, {a: len(o) for a, o in options.items()}, "train", len(tr), "held out", held.sum(), "positions", D, "device", dev, flush=True)

    # --- The judge (shared by every run) ---
    judge = Judge(D, K).to(dev)
    if os.path.exists(OUT + "judge.pt"): judge.load_state_dict(torch.load(OUT + "judge.pt"))
    else:
        opt = torch.optim.AdamW(judge.parameters(), 2e-3, weight_decay=1e-4)
        for step in range(8000):
            b = np.random.choice(tr, 1024)
            loss = sum(F.cross_entropy(o, T(L[b, i])) for i, o in enumerate(judge(F32(X1[b]))))
            opt.zero_grad(); loss.backward(); opt.step()
        torch.save(judge.state_dict(), OUT + "judge.pt")
    judge.eval()
    def judged(x):
        with torch.no_grad(): return [F.softmax(o, 1).cpu().numpy() for o in judge(F32(x))]
    pj = judged(X1[held])
    print("judge accuracy on held-out rolls:", {a: round(float((pj[i].argmax(1) == L[held, i]).mean()), 3) for i, a in enumerate(AXES)})

    # --- The flow ---
    flow = (Flow(D, K, h=1024) if MODEL == "flat" else TokenFlow(D, K, Parts(OUT + "layout.json"))).to(dev)
    opt = torch.optim.AdamW(flow.parameters(), 5e-4 if MODEL == "flat" else 3e-4, weight_decay=1e-5)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, STEPS)
    print("flow weights:", sum(p.numel() for p in flow.parameters()), flush=True)
    start = 0
    if os.path.exists(RUN + "checkpoint.pt"):
        ck = torch.load(RUN + "checkpoint.pt", weights_only=False, map_location=dev)
        flow.load_state_dict(ck["flow"]); opt.load_state_dict(ck["opt"]); sched.load_state_dict(ck["sched"]); start = ck["step"] + 1
        print("picked up from the checkpoint at step", ck["step"], flush=True)
    loader = iter(torch.utils.data.DataLoader(Batches(start), batch_size=None, num_workers=6, prefetch_factor=4, persistent_workers=True))
    t0 = time.time(); free_all = T(K)
    for step in range(start, STEPS):
        x0, x1, lab = next(loader)
        x0, x1, cond = x0.to(dev), x1.to(dev), lab.to(dev).clone()
        drop = torch.rand(cond.shape, device=dev) < 0.3
        cond[drop] = free_all.expand_as(cond)[drop]
        t = torch.rand(B, device=dev)
        xt = (1 - t[:, None]) * x0 + t[:, None] * x1
        loss = F.mse_loss(flow(xt, t, cond), x1 - x0)
        opt.zero_grad(); loss.backward()
        torch.nn.utils.clip_grad_norm_(flow.parameters(), 1.0)
        opt.step(); sched.step()
        if step % 2500 == 0 or step == STEPS - 1: print(f"step {step} loss {loss.item():.4f} ({time.time() - t0:.0f} s)", flush=True)
        if step % 2500 == 2499: torch.save({"flow": flow.state_dict(), "opt": opt.state_dict(), "sched": sched.state_dict(), "step": step}, RUN + "checkpoint.pt")
    torch.save({"flow": flow.state_dict(), "options": options, "axes": AXES, "model": MODEL, "pairing": PAIRING}, RUN + "model.pt")
    flow.eval()

    # Held-out loss, each run with its own pairing.
    with torch.no_grad():
        Xh0, Xh1 = X0[held].astype(np.float32), X1[held].astype(np.float32)
        losses = []
        for _ in range(20):
            b1, b0 = np.random.choice(len(Xh1), B), np.random.choice(len(Xh0), B)
            x0, x1 = Xh0[b0], Xh1[b1]
            if PAIRING != "random":
                r, c = linear_sum_assignment(Audible(OUT + "metric.json").cost(x0, x1) if PAIRING == "audible" else torch.cdist(F32(x0), F32(x1)).cpu().numpy() ** 2)
                x0 = x0[r[np.argsort(c)]]
            if PAIRING == "match": x0 = Parts(OUT + "layout.json").match(x0, x1).astype(np.float32)
            t = torch.rand(B, device=dev); a, b = F32(x0), F32(x1)
            losses.append(F.mse_loss(flow((1 - t[:, None]) * a + t[:, None] * b, t, T(L[held][b1])), b - a).item())
    print("held-out loss:", round(float(np.mean(losses)), 4), flush=True)

    def sample(x0, cond, free, w=2.0, steps=40):
        """Euler steps from x0, guided toward cond against free; keeps each stop in STOPS."""
        x = F32(x0); c, f = T(cond), T(free); path = {0: x.cpu().numpy()}
        with torch.no_grad():
            for k in range(steps):
                t = torch.full((len(x),), k / steps, device=dev)
                vf = flow(x, t, f); x = x + (vf + w * (flow(x, t, c) - vf)) / steps
                tk = (k + 1) / steps
                if any(abs(tk - q) < 1e-9 for q in STOPS): path[tk] = x.cpu().numpy()
        return path

    # Conditions: Type lead plus one word on one axis, the rest left free.
    lead = options["type"].index("lead")
    def cond_for(axis, word, count):
        row = list(K); row[0] = lead
        if axis: row[AXES.index(axis)] = options[axis].index(word)
        return np.array([row] * count)

    # --- Does Chaos -> word read as the word? 500 held-out Chaos rolls, Type lead. ---
    starts = X0[held][:500]
    free = cond_for(None, None, len(starts))
    report = {}
    for axis in ["character", "motion", "quality", "density"]:
        a = AXES.index(axis)
        for word in options[axis]:
            wi = options[axis].index(word)
            path = sample(starts, cond_for(axis, word, len(starts)), free)
            real = float(pj[a][L[held, a] == wi, wi].mean())
            report[f"{axis}:{word}"] = {"stops": {f"{t:g}": round(float(judged(x)[a][:, wi].mean()), 3) for t, x in path.items()}, "rolls": round(real, 3)}
    print("\njudge's P(word) along the path from Chaos (t=0) to the word (t=1), Type lead, guidance 2; 'rolls' = real Randomize rolls of that word")
    print("word".ljust(22), *[f"t={t:<5g}" for t in STOPS], "rolls")
    for w, r in report.items(): print(w.ljust(22), *[f"{v:<7}" for v in r["stops"].values()], r["rolls"])

    # Variety: do different Chaos rolls give different results?
    bz = cond_for("character", "buzzy", 200)
    end = sample(starts[:200], bz, bz)[1]
    pd = lambda a: float(np.mean(np.linalg.norm(a[:len(a) // 2].astype(np.float32) - a[len(a) // 2:2 * (len(a) // 2)].astype(np.float32), axis=1)))
    same = X1[held][(L[held, 0] == lead) & (L[held, AXES.index("character")] == options["character"].index("buzzy"))]
    moved = float(np.mean(np.linalg.norm(end - starts[:200].astype(np.float32), axis=1)))
    print(f"\nvariety (mean distance between two results): flowed buzzy leads {pd(end):.2f}, real buzzy leads {pd(same[:200]):.2f}, Chaos rolls {pd(starts[:200]):.2f}; moved from the Chaos roll {moved:.2f}")

    # Paths to listen to: 6 held-out Chaos rolls x 10 words, Type lead.
    LISTEN = [("character", w) for w in ["buzzy", "dark", "bright", "metallic", "glassy", "warm"]] + [("motion", w) for w in ["wobble", "pulse", "vibrato", "chaotic"]]
    idx = np.where(held)[0][:6]
    paths = []
    for axis, word in LISTEN:
        p = sample(X0[idx], cond_for(axis, word, 6), cond_for(None, None, 6))
        for j, k in enumerate(idx):
            paths.append({"chaos": int(k), "axis": axis, "word": word, "points": {f"{t:g}": [round(float(v), 5) for v in x[j]] for t, x in p.items()}})
    json.dump({"run": f"{MODEL}-{PAIRING}", "type": "lead", "guidance": 2.0, "paths": paths, "report": report}, open(RUN + "paths.json", "w"))
    print("wrote", RUN + "paths.json")
