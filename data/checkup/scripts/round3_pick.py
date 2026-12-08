# Round 3 (the by-ear test): picks the sounds to rate blind from the fresh
# rolls (round3/roll.mjs, rendered to renders/round3.jsonl.gz).
#
# Two judges score every roll of a Type: the old judge (the app's taste
# model) and the new one (models.py's "both, centred on categories", fitted
# on every rating of rounds 1 and 2: it judges a sound against what its
# Character, Motion and Quality ask for). Per Type it takes:
#   old top 3, new top 3, the bottom 3 by both judges' average rank,
#   and 3 at random from the rest (the control).
# A sound picked twice is rated once. Writes:
#   round3/picks.json  every picked sound with its roles, ranks and scores
#   round3/set.json    what the rating page gets: ids, Types, categories and
#                      patches only, shuffled, so nothing says who picked what.
#
# Usage: python round3_pick.py

import contextlib, gzip, io, json, math, os

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
with contextlib.redirect_stdout(io.StringIO()):
    import models as M

rng = np.random.default_rng(2026)
rolls = json.load(open(os.path.join(ROOT, "round3", "rolls.json")))
renders = {}
path = os.path.join(ROOT, "renders", "round3.jsonl.gz")
opener = (lambda: gzip.open(path, "rt")) if os.path.exists(path) else (lambda: open(os.path.join(ROOT, "renders", "round3.jsonl")))
with opener() as f:
    for line in f:
        r = json.loads(line)
        renders[r["id"]] = r["measures"]
rolls = [r for r in rolls if r["id"] in renders]
print(f"{len(rolls)} rendered rolls")

# The new judge's inputs, as models.py makes them: measures standardised
# within the Type (here, among its fresh rolls), then centred on what the
# sound's categories usually sound like.
by_type = {}
for r in rolls:
    by_type.setdefault(r["type"], []).append(r)
for group in by_type.values():
    feats = [M.transform(renders[r["id"]]) for r in group]
    for k in M.FEATURES:
        vals = np.array([f[k] for f in feats if f[k] is not None], float)
        mu, sd = vals.mean(), vals.std()
        for r, f in zip(group, feats):
            v = f[k]
            r.setdefault("z", {})[k] = 0.0 if v is None or not sd > 1e-9 else float(np.clip((v - mu) / sd, -4, 4))

X3 = torch.tensor([[r["z"][k] for k in M.FEATURES] for r in rolls], dtype=torch.float32)
C3 = torch.zeros(len(rolls), len(M.OPTIONS))
for n, r in enumerate(rolls):
    for ax in ("character", "motion", "quality"):
        C3[n, M.OPTIONS.index(f'{ax}:{r["categories"][ax]}')] = 1.0
G3 = torch.tensor([M.GROUPS.index(M.GROUP[r["type"]]) for r in rolls])

model = M.fit({s["uid"] for s in M.sounds}, use_r1=True, use_r2=True, variant=False, centre=True)
with torch.no_grad():
    new = ((X3 - C3 @ M.OFFSETS) * (model.w + model.wg[G3])).sum(1).numpy()
# The old judge can't score tom or rim (round 1 never rated them): NaN.
old = np.array([np.nan if (p := M.not_good_chance(r["type"], renders[r["id"]])) is None else -p for r in rolls])

picks, blind = [], []
for type_, group in by_type.items():
    idx = [rolls.index(r) for r in group]
    has_old = not np.isnan(old[idx]).any()
    old_rank = {rolls[i]["id"]: n for n, i in enumerate(sorted(idx, key=lambda i: -old[i]))} if has_old else None
    new_rank = {rolls[i]["id"]: n for n, i in enumerate(sorted(idx, key=lambda i: -new[i]))}
    roles = {}
    for r in group:
        if has_old and old_rank[r["id"]] < 3:
            roles.setdefault(r["id"], []).append("old top")
        if new_rank[r["id"]] < 3:
            roles.setdefault(r["id"], []).append("new top")
    average = sorted(group, key=lambda r: (old_rank[r["id"]] if has_old else new_rank[r["id"]]) + new_rank[r["id"]])
    for r in [r for r in reversed(average) if r["id"] not in roles][:3]:
        roles.setdefault(r["id"], []).append("bottom")
    rest = [r for r in group if r["id"] not in roles]
    # Where the old judge can't score, its 3 slots go to the control too.
    for j in rng.choice(len(rest), 3 if has_old else 6, replace=False):
        roles.setdefault(rest[j]["id"], []).append("random")
    chosen = [r for r in group if r["id"] in roles]
    for r in chosen:
        i = rolls.index(r)
        picks.append({"id": r["id"], "type": type_, "categories": r["categories"], "roles": roles[r["id"]],
                      "old_rank": old_rank[r["id"]] + 1 if has_old else None, "new_rank": new_rank[r["id"]] + 1, "of": len(group),
                      "old_score": None if np.isnan(old[i]) else float(old[i]), "new_score": float(new[i])})
    order = rng.permutation(len(chosen))
    blind.append({"type": type_, "sounds": [{"id": chosen[j]["id"], "categories": chosen[j]["categories"], "patch": chosen[j]["patch"]} for j in order]})

blind = [blind[j] for j in rng.permutation(len(blind))]
json.dump(picks, open(os.path.join(ROOT, "round3", "picks.json"), "w"), indent=1)
json.dump(blind, open(os.path.join(ROOT, "round3", "set.json"), "w"))
overlap = sum(len(p["roles"]) > 1 for p in picks)
print(f"{len(picks)} sounds to rate across {len(blind)} Types ({overlap} picked by both judges)")
