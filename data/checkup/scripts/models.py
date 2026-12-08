# Rating models from both check-ups, tested on sounds they didn't see.
#
# Round 1 (data/checkup/ratings.json.gz): 1,195 sounds rated outright, no
# quota (960 Good, 176 OK, 59 Bad). Round 2 (round2/ratings.json.gz): 1,157
# sounds rated on a quota within each row (1 Good, 3 OK, 1 Bad of 5; 1-1-1 of
# 3), so only the order within a row means anything.
#
# Every model gives a sound one score (higher = better):
# - chance: random scores.
# - old judge: the app's taste judge (src/lib/tasteModel.json), minus its
#   chance of "not Good". Trained on all of round 1, so its round 1 numbers
#   are on sounds it has seen.
# - round 1 only / round 2 only / both / both + variant: a linear score on
#   audio measures (each standardised within its round and Type), with
#   weights shared by all Types plus a smaller adjustment per group (Pitched,
#   Drums, FX). Round 2 teaches the order within a row: which sound is your
#   Bad and which your Good (a softmax over the row). Round 1 teaches where
#   the cutoffs between Bad, OK and Good fall (ordinal logistic, cutoffs per
#   Type). "+ variant" adds the randomizer's variant (rimshot, crash, noise
#   wash, ...) as an input.
#
# Held-out testing: 5 folds. Round 2 holds out whole passes of a Type (a
# column is the same sound down a pass, so rows of one pass aren't
# independent); round 1 holds out one seed. Every number reported is for
# sounds outside the training folds, except the old judge on round 1.
#
# Usage: python models.py            six core measures -> ../round2/models.json
#        FEATS=all python models.py  all 18 measures   -> ../round2/models-all.json
# (round2.py first: it finds the near-duplicates.)

import gzip, json, math, os, sys
from collections import Counter, defaultdict

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
torch.manual_seed(0)
rng = np.random.default_rng(3)

GROUP = {}
for g, ts in {"Pitched": ["lead", "pad", "bass", "pluck"], "Drums": ["kick", "snare", "clap", "hat", "cymbal", "tom", "rim", "perc"],
              "FX": ["riser", "downlifter", "impact", "zap", "drone"]}.items():
    for t in ts:
        GROUP[t] = g
GROUPS = ["Pitched", "Drums", "FX"]
LEVEL = {"bad": 0, "ok": 1, "good": 2}

FEATURES_ALL = ["roughness", "crestDb", "centroid", "b2000_4000", "b1000_2000", "b120_250", "b20_120", "flux", "heldCentStd",
            "tailShare", "ringOut", "hfShare", "flatness", "lateHfShare", "loudness", "width", "clicks", "attack"]
# The six that held up in round2.py's analysis across Types.
FEATURES_CORE = ["roughness", "crestDb", "centroid", "b2000_4000", "b120_250", "flux"]
FEATURES = FEATURES_ALL if os.environ.get("FEATS") == "all" else FEATURES_CORE
PEN = float(os.environ.get("PEN", "1"))


def transform(m):
    f = {}
    for k in FEATURES:
        v = m.get(k)
        if v is None:
            f[k] = None
        elif k == "centroid":
            f[k] = math.log2(max(v, 20))
        elif k == "clicks":
            f[k] = math.log1p(v)
        else:
            f[k] = float(v)
    return f


# ---- data ------------------------------------------------------------------
def load_round(ratings_path, renders_path, round_no):
    export = json.load(gzip.open(ratings_path))
    rated = {s["id"]: s for s in export["sounds"] if s.get("rating")}
    measures = {}
    with gzip.open(renders_path, "rt") as f:
        for line in f:
            rec = json.loads(line)
            m = rec["renders"]["full"] if "renders" in rec else rec["measures"]
            measures[rec["id"]] = m
    out = []
    for i, s in rated.items():
        if i not in measures:
            continue
        out.append({
            "uid": f"r{round_no}:{i}", "id": i, "round": round_no, "pass": s["pass"], "type": s["type"], "option": s["option"],
            "seed": s["seed"], "column": s.get("column", s["seed"]), "rating": s["rating"], "tags": s.get("tags", []),
            "comments": [c["text"] for c in s.get("comments", [])], "variant": (s.get("picks") or {}).get("variant"),
            "cats": {ax: (s.get("categories") or s["patch"]["randomizer"]).get(ax) for ax in ("character", "motion", "quality")},
            "raw": measures[i], "f": transform(measures[i]),
        })
    return out


r1 = load_round(os.path.join(ROOT, "ratings.json.gz"), os.path.join(ROOT, "renders", "original.jsonl.gz"), 1)
r2 = load_round(os.path.join(ROOT, "round2", "ratings.json.gz"), os.path.join(ROOT, "renders", "round2.jsonl.gz"), 2)
analysis = json.load(open(os.path.join(ROOT, "round2", "analysis.json")))
sounds = r1 + r2
print(f"round 1: {len(r1)} sounds, round 2: {len(r2)}")

# Duplicate weights (round 2): a sound in a near-duplicate group of k counts 1/k.
cluster_of, weight = {}, defaultdict(lambda: 1.0)
for n, c in enumerate(analysis["duplicates"]["clusters"]):
    for i in c["ids"]:
        cluster_of["r2:" + i] = n
        weight["r2:" + i] = 1.0 / len(c["ids"])
one_column = {k for k, v in analysis["column_consistency"].items() if v["rows"] > 3 and max(v["top_good_share"], v["top_bad_share"]) >= 0.8}

# Standardise each feature within its round and Type; missing reads as the
# Type's average (0). Round 1 has no roughness, so it's 0 there.
by_rt = defaultdict(list)
for s in sounds:
    by_rt[(s["round"], s["type"])].append(s)
for group in by_rt.values():
    for k in FEATURES:
        vals = np.array([s["f"][k] for s in group if s["f"][k] is not None], float)
        mu, sd = (vals.mean(), vals.std()) if len(vals) > 1 else (0.0, 0.0)
        for s in group:
            v = s["f"][k]
            s.setdefault("z", {})[k] = 0.0 if v is None or not sd > 1e-9 else float(np.clip((v - mu) / sd, -4, 4))

TYPES = sorted({s["type"] for s in sounds})
VARIANTS = sorted({f'{s["type"]}:{s["variant"]}' for s in sounds if s["variant"]})
for k, s in enumerate(sounds):
    s["k"] = k
X = torch.tensor([[s["z"][f] for f in FEATURES] for s in sounds], dtype=torch.float32)
G = torch.tensor([GROUPS.index(GROUP[s["type"]]) for s in sounds])
T = torch.tensor([TYPES.index(s["type"]) for s in sounds])
V = torch.zeros(len(sounds), len(VARIANTS))
for s in sounds:
    if s["variant"]:
        V[s["k"], VARIANTS.index(f'{s["type"]}:{s["variant"]}')] = 1.0
Y = torch.tensor([LEVEL[s["rating"]] for s in sounds])

# Categories: each sound's Character, Motion and Quality options.
OPTIONS = sorted({f"{ax}:{o}" for s in sounds for ax, o in s["cats"].items() if o})
C = torch.zeros(len(sounds), len(OPTIONS))
for s in sounds:
    for ax, o in s["cats"].items():
        if o:
            C[s["k"], OPTIONS.index(f"{ax}:{o}")] = 1.0
# What each option usually sounds like: each measure's typical shift for it
# (in Type SDs, the three options adding up), fitted on every sound's
# measures with no ratings involved. Centring takes it away, so a sound is
# judged against what its categories ask for: an Industrial sound against
# how rough Industrial sounds usually are.
_ridge = 5.0
OFFSETS = torch.linalg.solve(C.T @ C + _ridge * torch.eye(len(OPTIONS)), C.T @ X)
XC = X - C @ OFFSETS

rows2 = defaultdict(list)
for s in r2:
    rows2[(s["pass"], s["type"], s["option"])].append(s)
rows1 = defaultdict(list)
for s in r1:
    rows1[(s["pass"], s["type"], s["option"])].append(s)

# Folds: round 2 by pass and Type, round 1 by seed.
blocks = sorted({(s["pass"], s["type"]) for s in r2})
order = rng.permutation(len(blocks))
fold_of_block = {blocks[j]: n % 5 for n, j in enumerate(order)}
seeds1 = sorted({s["seed"] for s in r1})
fold_of = {}
for s in r2:
    fold_of[s["uid"]] = fold_of_block[(s["pass"], s["type"])]
for s in r1:
    fold_of[s["uid"]] = seeds1.index(s["seed"]) % 5


# ---- the model -------------------------------------------------------------
class Scorer(torch.nn.Module):
    def __init__(self, variant, centre=False, adjust=False):
        super().__init__()
        self.centre, self.adjust = centre, adjust
        # Per option, a change to what's rewarded (Industrial might mind roughness less).
        self.u = torch.nn.Parameter(torch.zeros(len(OPTIONS), len(FEATURES)))
        self.w = torch.nn.Parameter(torch.zeros(len(FEATURES)))
        self.wg = torch.nn.Parameter(torch.zeros(len(GROUPS), len(FEATURES)))
        self.variant = variant
        self.v = torch.nn.Parameter(torch.zeros(len(VARIANTS)))
        self.cut1 = torch.nn.Parameter(torch.full((len(TYPES),), -2.0))  # Bad | OK
        self.gap = torch.nn.Parameter(torch.full((len(TYPES),), 0.0))    # OK | Good, above cut1

    def score(self, idx):
        x = XC[idx] if self.centre else X[idx]
        weights = self.w + self.wg[G[idx]]
        if self.adjust:
            weights = weights + C[idx] @ self.u
        s = (x * weights).sum(1)
        if self.variant:
            s = s + V[idx] @ self.v
        return s

    def penalty(self):
        return PEN * (0.02 * (self.w ** 2).sum() + 0.1 * (self.wg ** 2).sum() + 0.05 * (self.v ** 2).sum() + 0.3 * (self.u ** 2).sum())

    def ordinal_logp(self, idx):
        s = self.score(idx)
        c1 = self.cut1[T[idx]]
        c2 = c1 + torch.nn.functional.softplus(self.gap[T[idx]])
        p_ge_ok = torch.sigmoid(s - c1)
        p_good = torch.sigmoid(s - c2)
        probs = torch.stack([1 - p_ge_ok, p_ge_ok - p_good, p_good], 1).clamp_min(1e-6)
        return probs.log()


def row_terms(rows, keep):
    """Round 2 rows as (members, bad member, good members, weights)."""
    terms = []
    for members in rows.values():
        members = [s for s in members if keep(s)]
        bad = [s for s in members if s["rating"] == "bad"]
        good = [s for s in members if s["rating"] == "good"]
        if len(members) < 2 or not bad or not good:
            continue
        b = bad[0]
        same = any(cluster_of.get(g["uid"], -1) == cluster_of.get(b["uid"], -2) for g in good)
        terms.append(([s["k"] for s in members], [members.index(b)], [members.index(g) for g in good],
                      weight[b["uid"]], 0.0 if same else min(weight[b["uid"]], min(weight[g["uid"]] for g in good))))
    return terms


def fit(train, use_r1, use_r2, variant, centre=False, adjust=False):
    model = Scorer(variant, centre, adjust)
    opt = torch.optim.LBFGS(model.parameters(), lr=0.5, max_iter=300, line_search_fn="strong_wolfe")
    terms = row_terms(rows2, lambda s: s["uid"] in train) if use_r2 else []
    idx1 = torch.tensor([s["k"] for s in r1 if s["uid"] in train]) if use_r1 else None
    # Pad round 2 rows to one tensor.
    if terms:
        width = max(len(t[0]) for t in terms)
        idx = torch.tensor([t[0] + [t[0][0]] * (width - len(t[0])) for t in terms])
        mask = torch.tensor([[1.0] * len(t[0]) + [0.0] * (width - len(t[0])) for t in terms])
        bad_at = torch.tensor([t[1][0] for t in terms])
        good_at = [t[2] for t in terms]
        wb = torch.tensor([t[3] for t in terms])
        wg = torch.tensor([t[4] for t in terms])

    def closure():
        opt.zero_grad()
        loss = model.penalty()
        if terms:
            s = model.score(idx.reshape(-1)).reshape(idx.shape)
            neg = torch.where(mask > 0, -s, torch.tensor(-1e9))
            pos = torch.where(mask > 0, s, torch.tensor(-1e9))
            lp_bad = torch.log_softmax(neg, 1)[torch.arange(len(terms)), bad_at]
            lp_pos = torch.log_softmax(pos, 1)
            lp_good = torch.stack([lp_pos[r, good_at[r]].mean() for r in range(len(terms))])
            loss = loss - (wb * lp_bad).sum() / wb.sum() - (wg * lp_good).sum() / max(float(wg.sum()), 1e-9)
        if use_r1:
            lp = model.ordinal_logp(idx1)
            loss = loss - lp[torch.arange(len(idx1)), Y[idx1]].mean()
        loss.backward()
        return loss

    for _ in range(3):
        opt.step(closure)
    return model


MODELS = {
    "round 1 only": dict(use_r1=True, use_r2=False, variant=False),
    "round 2 only": dict(use_r1=False, use_r2=True, variant=False),
    "both": dict(use_r1=True, use_r2=True, variant=False),
    "both + variant": dict(use_r1=True, use_r2=True, variant=True),
    "round 1 only + categories": dict(use_r1=True, use_r2=False, variant=False, centre=True, adjust=True),
    "both, centred on categories": dict(use_r1=True, use_r2=True, variant=False, centre=True),
    "both, categories adjust weights": dict(use_r1=True, use_r2=True, variant=False, adjust=True),
    "both + categories": dict(use_r1=True, use_r2=True, variant=False, centre=True, adjust=True),
}

scores = {name: np.zeros(len(sounds)) for name in MODELS}
level_probs = {name: np.full((len(sounds), 3), np.nan) for name in MODELS}
for fold in range(5):
    train = {s["uid"] for s in sounds if fold_of[s["uid"]] != fold}
    test = torch.tensor([s["k"] for s in sounds if fold_of[s["uid"]] == fold])
    for name, opts in MODELS.items():
        model = fit(train, **opts)
        with torch.no_grad():
            scores[name][test.numpy()] = model.score(test).numpy()
            if opts["use_r1"]:
                level_probs[name][test.numpy()] = model.ordinal_logp(test).exp().numpy()
    print("fold", fold, "done")

# The old judge, as the app has it.
taste = json.load(open(os.path.join(ROOT, "..", "..", "src", "lib", "tasteModel.json")))
old_measure = {
    "centroid_oct": lambda m: None if m.get("centroid") is None else math.log2(max(m["centroid"], 20)),
    "hfShare": lambda m: m.get("hfShare"), "flatness": lambda m: m.get("flatness"),
    "lateHfShare": lambda m: m.get("lateHfShare"), "ringOut": lambda m: m.get("ringOut"),
}


def not_good_chance(t, m):
    if t not in taste["types"]:
        return None
    inputs = [1.0 if x == t else 0.0 for x in taste["types"]]
    for name in taste["measures"]:
        v = old_measure[name](m)
        mean, sd = taste["typeStats"][t][name]
        inputs.append(0.0 if v is None or not sd > 0 else min(6, max(-6, (v - mean) / sd)))
    z = taste["bias"] + sum((v - c) / sc * w for v, c, sc, w in zip(inputs, taste["center"], taste["scale"], taste["weights"]))
    return 1 / (1 + math.exp(-z))


old = np.array([np.nan if (p := not_good_chance(s["type"], s["raw"])) is None else -p for s in sounds])
scores["old judge"] = old
scores["chance"] = rng.standard_normal(len(sounds))

# Final fits on everything, for their weights.
final = {}
for name, opts in MODELS.items():
    m = fit({s["uid"] for s in sounds}, **opts)
    w = (m.w.detach().numpy())
    final[name] = {
        "shared": dict(zip(FEATURES, map(float, w))),
        "groups": {g: dict(zip(FEATURES, map(float, w + m.wg.detach().numpy()[n]))) for n, g in enumerate(GROUPS)},
        "variants": dict(zip(VARIANTS, map(float, m.v.detach().numpy()))) if opts["variant"] else {},
        "options": {o: dict(zip(FEATURES, map(float, m.u.detach().numpy()[n]))) for n, o in enumerate(OPTIONS)} if opts.get("adjust") else {},
    }


# ---- evaluation ------------------------------------------------------------
def rank_eval(rows, sc, label):
    """Within-row ranking: where your Good and Bad land in the model's order."""
    by_len = defaultdict(lambda: np.zeros((3, 5)))
    quota = np.zeros((3, 3))
    hits = Counter()
    per_type = defaultdict(Counter)
    misses = []
    pairs = Counter()
    by_quality = Counter()
    per_row = []  # (block, top_not_bad, bottom_bad, top_good, pairs right share)
    for key, members in rows.items():
        vals = np.array([sc[s["k"]] for s in members])
        if np.isnan(vals).any() or len(members) < 2:
            continue
        order = np.argsort(-vals + rng.random(len(vals)) * 1e-9)  # best first
        n = len(members)
        ranked = [members[j] for j in order]
        for pos, s in enumerate(ranked):
            by_len[n][LEVEL[s["rating"]], pos] += 1
        n_good = sum(s["rating"] == "good" for s in members)
        n_bad = sum(s["rating"] == "bad" for s in members)
        # The model labels the row on the same quota as yours.
        for pos, s in enumerate(ranked):
            pred = 2 if pos < n_good else (0 if pos >= n - n_bad else 1)
            quota[LEVEL[s["rating"]], pred] += 1
        top, bottom = ranked[0], ranked[-1]
        t = members[0]["type"]
        c = Counter(
            rows=1, top_good=top["rating"] == "good", top_not_bad=top["rating"] != "bad", bottom_bad=bottom["rating"] == "bad",
            bottom_not_good=bottom["rating"] != "good",
            chance_top_good=n_good / n, chance_top_not_bad=1 - n_bad / n, chance_bottom_bad=n_bad / n, chance_bottom_not_good=1 - n_good / n,
        )
        hits.update(c)
        per_type[t].update(c)
        for g in [s for s in members if s["rating"] == "good"]:
            for b in [s for s in members if s["rating"] == "bad"]:
                pairs["n"] += 1
                pairs["right"] += sc[g["k"]] > sc[b["k"]]
                per_type[t]["pairs"] += 1
                per_type[t]["pairs_right"] += sc[g["k"]] > sc[b["k"]]
                # By the two sounds' Quality: is a harsh-on-purpose Good still found?
                qk = f'{g["cats"]["quality"]}>{b["cats"]["quality"]}'
                by_quality[qk] += 1
                by_quality[qk + ":right"] += sc[g["k"]] > sc[b["k"]]
        block = f'{members[0]["pass"]}:{t}'
        gs = [s for s in members if s["rating"] == "good"]
        bs = [s for s in members if s["rating"] == "bad"]
        pr = np.mean([sc[g["k"]] > sc[b["k"]] for g in gs for b in bs]) if gs and bs else np.nan
        per_row.append((block, top["rating"] != "bad", bottom["rating"] == "bad", top["rating"] == "good", pr))
        best = next((s for s in members if s["rating"] == "good"), None)
        worst = next((s for s in members if s["rating"] == "bad"), None)
        if top["rating"] == "bad" and best:
            misses.append(("best was your Bad", top, best, block))
        if bottom["rating"] == "good" and worst:
            misses.append(("worst was your Good", bottom, worst, block))
    rows_n = hits["rows"]
    summary = {k: hits[k] / rows_n for k in ["top_good", "top_not_bad", "bottom_bad", "bottom_not_good",
                                             "chance_top_good", "chance_top_not_bad", "chance_bottom_bad", "chance_bottom_not_good"]}
    summary["pairs_right"] = pairs["right"] / max(pairs["n"], 1)
    summary["rows"] = rows_n
    # 90% intervals: resample whole blocks (a pass of a Type), as they aren't independent.
    by_block = defaultdict(list)
    for r in per_row:
        by_block[r[0]].append(r[1:])
    keys = list(by_block)
    boot = defaultdict(list)
    brng = np.random.default_rng(11)
    for _ in range(1000):
        pick = [by_block[keys[j]] for j in brng.integers(0, len(keys), len(keys))]
        flat = np.array([r for b in pick for r in b], float)
        for n, name_ in enumerate(["top_not_bad", "bottom_bad", "top_good", "pairs_right"]):
            boot[name_].append(np.nanmean(flat[:, n]))
    summary["ci"] = {k: [float(np.quantile(v, 0.05)), float(np.quantile(v, 0.95))] for k, v in boot.items()}
    # What the misses look like: the wrongly placed sound minus the one that
    # should have been there, per measure (Type SDs).
    kinds = {}
    for kind in ["best was your Bad", "worst was your Good"]:
        ms = [m for m in misses if m[0] == kind]
        if not ms:
            continue
        diffs = np.array([[m[1]["z"][f] - m[2]["z"][f] for f in FEATURES] for m in ms])
        mean = diffs.mean(0)
        top_f = np.argsort(-np.abs(mean))[:5]
        kinds[kind] = {
            "n": len(ms),
            "one_column_share": sum(m[3] in one_column for m in ms) / len(ms),
            "by_group": dict(Counter(GROUP[m[1]["type"]] for m in ms)),
            "by_type": dict(Counter(m[1]["type"] for m in ms).most_common()),
            "by_quality": dict(Counter(m[1]["cats"]["quality"] for m in ms).most_common()),
            "by_character": dict(Counter(m[1]["cats"]["character"] for m in ms).most_common(5)),
            "differences": [(FEATURES[j], float(mean[j])) for j in top_f],
            "tags": dict(Counter(t for m in ms for t in m[1]["tags"] + [f"(truth) {x}" for x in m[2]["tags"]]).most_common(8)),
            "examples": [{"picked": m[1]["id"], "should": m[2]["id"], "comments": m[1]["comments"] + m[2]["comments"]} for m in ms[:12]],
        }
    pt = {t: {"rows": c["rows"], "top_not_bad": c["top_not_bad"] / c["rows"], "bottom_bad": c["bottom_bad"] / c["rows"],
              "top_good": c["top_good"] / c["rows"], "pairs_right": c["pairs_right"] / max(c["pairs"], 1),
              "chance_top_not_bad": c["chance_top_not_bad"] / c["rows"], "chance_bottom_bad": c["chance_bottom_bad"] / c["rows"]}
          for t, c in per_type.items()}
    summary["by_quality"] = {k: {"pairs": by_quality[k], "right": by_quality[k + ":right"] / by_quality[k]} for k in by_quality if not k.endswith(":right")}
    return {"summary": summary, "positions": {str(n): m.tolist() for n, m in by_len.items()}, "quota": quota.tolist(), "per_type": pt, "misses": kinds}


def auc_within_type(group, sc, positive):
    """AUC of telling positive from the rest, comparing only sounds of one Type."""
    right = total = 0.0
    by_t = defaultdict(list)
    for s in group:
        if not np.isnan(sc[s["k"]]):
            by_t[s["type"]].append(s)
    for members in by_t.values():
        pos = [sc[s["k"]] for s in members if positive(s)]
        neg = [sc[s["k"]] for s in members if not positive(s)]
        for p in pos:
            for q in neg:
                total += 1
                right += 1.0 if p > q else (0.5 if p == q else 0.0)
    return right / total if total else None


def level_eval(group, name):
    """Round 1, rated outright: AUCs, and a confusion matrix where the model has cutoffs."""
    sc = scores[name]
    out = {
        "auc_passable": auc_within_type(group, sc, lambda s: s["rating"] != "bad"),
        "auc_good": auc_within_type(group, sc, lambda s: s["rating"] == "good"),
    }
    # Round 1 is 80% Good, so cutoffs alone call almost everything passable.
    # Instead flag the lowest-scoring sounds of each Type, as many as round 1
    # had Bad overall (5%), and compare with your Bad / OK / Good.
    share = sum(s["rating"] == "bad" for s in group) / len(group)
    flagged = np.zeros((3, 2))
    by_t = defaultdict(list)
    for s in group:
        if not np.isnan(sc[s["k"]]):
            by_t[s["type"]].append(s)
    for members in by_t.values():
        members = sorted(members, key=lambda s: sc[s["k"]])
        n_flag = max(1, round(share * len(members)))
        for j, s in enumerate(members):
            flagged[LEVEL[s["rating"]], int(j >= n_flag)] += 1
    out["flagged"] = flagged.tolist()
    out["flag_share"] = share
    if name in level_probs and not np.isnan(level_probs[name][group[0]["k"]]).any():
        m = np.zeros((3, 3))
        for s in group:
            m[LEVEL[s["rating"]], int(np.argmax(level_probs[name][s["k"]]))] += 1
        out["confusion"] = m.tolist()
        # Passable if the chance of Bad is under a half.
        b = np.zeros((2, 2))
        for s in group:
            b[int(s["rating"] != "bad"), int(level_probs[name][s["k"]][0] < 0.5)] += 1
        out["passable_confusion"] = b.tolist()
    if name == "old judge":
        b = np.zeros((2, 2))
        for s in group:
            if not np.isnan(sc[s["k"]]):
                b[int(s["rating"] == "good"), int(-sc[s["k"]] < 0.5)] += 1
        out["good_confusion"] = b.tolist()
    return out


names = ["chance", "old judge"] + list(MODELS)
results = {"features": FEATURES, "models": {}, "final": final, "counts": {"round1": len(r1), "round2": len(r2)},
           "round1_ratings": dict(Counter(s["rating"] for s in r1)), "one_column": sorted(one_column)}
for name in names:
    results["models"][name] = {
        "round2": rank_eval(rows2, scores[name], name),
        "round1_rows": rank_eval(rows1, scores[name], name)["summary"],
        "round1": level_eval(r1, name),
        "round2_auc": {"passable": auc_within_type(r2, scores[name], lambda s: s["rating"] != "bad")},
    }
    s2 = results["models"][name]["round2"]["summary"]
    print(f"{name:16s} r2 top≠Bad {s2['top_not_bad']:.2f} (chance {s2['chance_top_not_bad']:.2f}) top=Good {s2['top_good']:.2f} "
          f"bottom=Bad {s2['bottom_bad']:.2f} pairs {s2['pairs_right']:.2f} | r1 AUC passable {results['models'][name]['round1']['auc_passable']}")

results["feature_set"] = "all" if FEATURES is FEATURES_ALL else "core"
out_name = "models-all.json" if FEATURES is FEATURES_ALL else "models.json"
with open(os.path.join(ROOT, "round2", out_name), "w") as f:
    json.dump(results, f, indent=1, default=lambda x: None if x != x else x)
print("wrote round2/" + out_name)
