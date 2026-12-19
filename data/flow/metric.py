"""The audible pairing metric: how different two rolls would sound, from
their positions (the weights and costs come from weights.mjs, out of the
step-sensitivity sweep). Every term is a squared distance in the sweep's
units; see weights.mjs for what counts and how.

  Audible(path).cost(A, B) -> (len A, len B) matrix, numpy
  python data/flow/metric.py     runs the checks and compares pairings
"""
import json
import numpy as np


class Audible:
    def __init__(s, path):
        m = json.load(open(path))
        n = m["numbers"]
        s.num_idx = np.array([x["idx"] for x in n]); s.num_owner = np.array([x["owner"] for x in n]); s.num_w2 = np.array([x["w"] for x in n]) ** 2
        p = [x for x in m["parts"] if x["off"] > 0]
        s.part_idx = np.array([x["idx"] for x in p]); s.part_off2 = np.array([x["off"] for x in p]) ** 2
        s.choices = [(c["idx"], c["owner"], np.array(c["cost"])) for c in m["choices"]]
        # All choices at once: one-hot columns side by side, their cost tables on a block diagonal.
        s.ch_idx = np.array([k for k, _, _ in s.choices]); s.ch_owner = np.array([o for _, o, _ in s.choices])
        s.ch_K = np.array([len(c) for _, _, c in s.choices]); s.ch_off = np.concatenate([[0], np.cumsum(s.ch_K)[:-1]])
        s.ch_cost = np.zeros((s.ch_K.sum(),) * 2, np.float32)
        for o, (_, _, c) in zip(s.ch_off, s.choices): s.ch_cost[o:o + len(c), o:o + len(c)] = c
        s.routes = m["routes"]; r = m["route"]
        s.K = r["K"]; s.src_owner = np.array(r["sourceOwner"]); s.tgt_owner = np.array(r["targetOwner"]); s.tgt_w = np.array(r["targetWeight"])

    @staticmethod
    def _on(X, owner):
        """(B, len owner) bool: does each position's part sound (owner -1: always)."""
        return np.where(owner < 0, True, X[:, np.maximum(owner, 0)] > 0)

    @staticmethod
    def _pick(X, k, K):
        return np.clip(np.floor(X[:, k] * K).astype(int), 0, K - 1)

    def _onehot(s, X):
        """(B, sum K): each choice's pick, zeroed where its part is silent."""
        pick = np.clip(np.floor(X[:, s.ch_idx] * s.ch_K).astype(int), 0, s.ch_K - 1)
        O = np.zeros((len(X), s.ch_K.sum()), np.float32)
        O[np.arange(len(X))[:, None], s.ch_off + pick] = s._on(X, s.ch_owner)
        return O

    def parts(s, A, B):
        """The terms, each a (len A, len B) matrix: numbers, parts, choices, routes."""
        A, B = np.asarray(A, np.float32), np.asarray(B, np.float32)
        out = {}
        # Numbers of parts sounding in both.
        m0, m1 = s._on(A, s.num_owner).astype(np.float32), s._on(B, s.num_owner).astype(np.float32)
        a, b, w = A[:, s.num_idx], B[:, s.num_idx], s.num_w2.astype(np.float32)
        out["numbers"] = (m0 * w * a * a) @ m1.T + m0 @ (m1 * w * b * b).T - 2 * (m0 * w * a) @ (m1 * b).T
        # Parts on in one only.
        o0, o1, off2 = (A[:, s.part_idx] > 0).astype(np.float32), (B[:, s.part_idx] > 0).astype(np.float32), s.part_off2.astype(np.float32)
        out["parts"] = (o0 @ off2)[:, None] + (o1 @ off2)[None] - 2 * (o0 * off2) @ o1.T
        # Choices of parts sounding in both: one product for all of them.
        out["choices"] = (s._onehot(A) @ s.ch_cost) @ s._onehot(B).T
        # Routes: live amounts; same source, target and via compare, otherwise both count.
        r = np.zeros((len(A), len(B)), np.float32)
        def amount(X, rt):
            src, tgt = s._pick(X, rt["source"], s.K["source"]), s._pick(X, rt["target"], s.K["target"])
            sign = np.where(s._pick(X, rt["sign"], 2) == 0, 1.0, -1.0)
            depth = X[:, rt["depth"]]
            live = depth > 0
            live &= np.where(s.src_owner[src] < 0, True, X[np.arange(len(X)), np.maximum(s.src_owner[src], 0)] > 0)
            live &= np.where(s.tgt_owner[tgt] < 0, True, X[np.arange(len(X)), np.maximum(s.tgt_owner[tgt], 0)] > 0)
            return np.where(live, s.tgt_w[tgt] * sign * np.maximum(depth, 0), 0.0).astype(np.float32)
        for rt in s.routes:
            a0, a1 = amount(A, rt), amount(B, rt)
            # How alike two routes are: the same target is what matters most;
            # a different source (or via) makes them only half alike.
            eq = lambda f: (s._pick(A, rt[f], s.K[f])[:, None] == s._pick(B, rt[f], s.K[f])[None]).astype(np.float32)
            same = eq("target") * (0.5 + 0.25 * eq("source") + 0.25 * eq("via"))
            r += (a0 ** 2)[:, None] + (a1 ** 2)[None] - 2 * same * a0[:, None] * a1[None]
        out["routes"] = r
        return out

    def cost(s, A, B):
        return np.maximum(sum(s.parts(A, B).values()), 0)


if __name__ == "__main__":
    from scipy.optimize import linear_sum_assignment
    OUT = "data/flow/out/"
    meta = json.load(open(OUT + "meta.json")); n, D = meta["n"], meta["dims"]
    names = json.load(open(OUT + "layout.json"))["names"]; at = names.index
    X0 = np.memmap(OUT + "starts.f16", dtype=np.float16, mode="r", shape=(n, D)); X1 = np.memmap(OUT + "targets.f16", dtype=np.float16, mode="r", shape=(n, D))
    M = Audible(OUT + "metric.json")
    rolls = np.vstack([X0[:20], X1[:20]]).astype(np.float64)

    print("checks")
    d = M.cost(rolls, rolls)
    print(f"  a roll against itself: largest {np.abs(np.diag(d)).max():.2e} (want 0)")
    off = [i for i in range(len(rolls)) if rolls[i, at("osc8.gain")] <= 0][0]
    x = rolls[off].copy(); y = x.copy(); y[at("osc8.detune")] = 1 - y[at("osc8.detune")]; y[at("osc8.wave.h5")] = -y[at("osc8.wave.h5")]
    print(f"  changing a switched-off oscillator's settings: {M.cost(x[None], y[None])[0, 0]:.2e} (want 0)")
    on = [i for i in range(len(rolls)) if rolls[i, at("chorusMix")] > 0][0]
    x = rolls[on].copy(); y = x.copy(); y[at("chorusMix")] = -0.5
    want = [p for p in json.load(open(OUT + "metric.json"))["parts"] if p["part"] == "chorus"][0]["off"] ** 2
    print(f"  switching chorus off: {M.cost(x[None], y[None])[0, 0]:.4f} (want {want:.4f}, its off cost squared)")
    dr = [i for i in range(len(rolls)) if rolls[i, at("drive")] > 0][0]
    x = rolls[dr].copy(); y = x.copy(); y[at("distortionType")] = (np.floor(x[at("distortionType")] * 5) + 1) % 5 / 5 + 0.1
    ch = [c for c in M.choices if c[0] == at("distortionType")][0][2]
    print(f"  a different distortion type: {M.cost(x[None], y[None])[0, 0]:.4f} (want {ch[int(x[at('distortionType')] * 5), int(y[at('distortionType')] * 5)]:.4f})")

    print("\nold pairing (squared distance of all positions) vs audible pairing, 5 batches of 512")
    rng = np.random.default_rng(0); res = {"plain": [], "audible": []}; parts = {"plain": {}, "audible": {}}; moved = {}
    import time
    for _ in range(5):
        a = X0[np.sort(rng.choice(95000, 512))].astype(np.float64); b = X1[np.sort(rng.choice(95000, 512))].astype(np.float64)
        t0 = time.time(); terms = M.parts(a, b); aud = np.maximum(sum(terms.values()), 0); tm = time.time() - t0
        plain = ((a[:, None] - b[None]) ** 2).sum(-1)
        for name, cost in [("plain", plain), ("audible", aud)]:
            r, c = linear_sum_assignment(cost)
            res[name].append((plain[r, c].mean(), aud[r, c].mean()))
            for k, v in terms.items(): parts[name][k] = parts[name].get(k, 0) + v[r, c].mean() / 5
    print(f"  (audible cost matrix for 512 x 512: {tm:.2f} s)")
    for name in res:
        p, a = np.mean(res[name], 0)
        print(f"  {name:8} pairing: partners' plain distance {p:7.1f}, audible distance {a:7.3f}   audible terms: " + ", ".join(f"{k} {v:.3f}" for k, v in parts[name].items()))
