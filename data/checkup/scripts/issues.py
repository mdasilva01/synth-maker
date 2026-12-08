# What causes the recurring complaints: for each tag (Thin, Muddy, Quiet,
# Clicks, Harsh, Short), the settings and measures that set tagged sounds
# apart from untagged sounds of the same round and Type, across all three
# rounds. Rounds 2 and 3 came after the randomizer fixes (commit e3b9260), so
# they're the current state; round 1 is shown apart.
#
# For each feature: tagged sounds' mean, in SDs of their round and Type, and
# a permutation p (shuffling tags within each round and Type).
#
# Usage: python issues.py [tag ...]   (writes ../round3/issues.json)

import gzip, json, math, os, sys
from collections import Counter, defaultdict

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
sys.path.insert(0, HERE)
from data import settings_features  # noqa: E402

rng = np.random.default_rng(5)
SCALARS = ["loudness", "peakDb", "crestDb", "width", "centroid", "rolloff", "flatness", "hfFlatness", "hfShare", "peakiness", "roughness",
           "b20_120", "b120_250", "b250_500", "b500_1000", "b1000_2000", "b2000_4000", "b4000_8000", "b8000_12000", "b12000_22050",
           "tailShare", "tailFlatness", "lateShare", "lateFlatness", "lateHfShare", "earlyFlatness", "heldDbStd", "heldCentStd",
           "flux", "attack", "ringOut", "clicks", "clickMax"]


def measures_of(path):
    out = {}
    with gzip.open(path, "rt") as f:
        for line in f:
            r = json.loads(line)
            out[r["id"]] = r["renders"]["full"] if "renders" in r else r["measures"]
    return out


def load():
    sounds = []
    m1 = measures_of(os.path.join(ROOT, "renders", "original.jsonl.gz"))
    for s in json.load(gzip.open(os.path.join(ROOT, "ratings.json.gz")))["sounds"]:
        if s.get("rating"):
            sounds.append(dict(round=1, id=s["id"], type=s["type"], rating=s["rating"], tags=s["tags"], comments=[c["text"] for c in s["comments"]],
                               cats=s.get("categories") or s["patch"]["randomizer"], patch=s["patch"], picks=s["picks"] or {}, m=m1.get(s["id"])))
    m2 = measures_of(os.path.join(ROOT, "renders", "round2.jsonl.gz"))
    for s in json.load(gzip.open(os.path.join(ROOT, "round2", "ratings.json.gz")))["sounds"]:
        if s.get("rating"):
            sounds.append(dict(round=2, id=s["id"], type=s["type"], rating=s["rating"], tags=s["tags"], comments=[c["text"] for c in s["comments"]],
                               cats=s["categories"], patch=s["patch"], picks=s["picks"] or {}, m=m2.get(s["id"])))
    m3 = measures_of(os.path.join(ROOT, "renders", "round3.jsonl.gz"))
    rolls = {r["id"]: r for r in json.load(open(os.path.join(ROOT, "round3", "rolls.json")))}
    for s in json.load(gzip.open(os.path.join(ROOT, "round3", "ratings.json.gz")))["sounds"]:
        r = rolls[s["id"]]
        sounds.append(dict(round=3, id=s["id"], type=s["type"], rating=s["rating"], tags=s["tags"], comments=[s["comment"]] if s.get("comment") else [],
                           cats=s["categories"], patch=r["patch"], picks=r["picks"] or {}, m=m3.get(s["id"])))
    return [s for s in sounds if s["m"]]


sounds = load()

# Features: settings (numbers, and one-hot for choices) and measures.
for s in sounds:
    f = {}
    for k, v in settings_features(s["patch"], s["picks"]).items():
        if isinstance(v, str) or v is None:
            f[f"set:{k}={v}"] = 1.0
        else:
            f[f"set:{k}"] = float(v)
    for k in SCALARS:
        v = s["m"].get(k)
        if v is None:
            continue
        if k in ("centroid", "rolloff"):
            v = math.log2(max(v, 20))
        if k == "clicks":
            v = math.log1p(v)
        f[f"audio:{k}"] = float(v)
    for ax in ("character", "motion", "quality"):
        f[f"cat:{ax}={s['cats'].get(ax)}"] = 1.0
    s["f"] = f
NAMES = sorted({k for s in sounds for k in s["f"]})


def zscores(group):
    X = np.array([[s["f"].get(n, 0.0 if "=" in n else np.nan) for n in NAMES] for s in group], float)
    mu, sd = np.nanmean(X, 0), np.nanstd(X, 0)
    sd[~(sd > 1e-9)] = np.nan
    return (X - mu) / sd


strata = defaultdict(list)
for s in sounds:
    strata[(s["round"], s["type"])].append(s)
Z = {}
for group in strata.values():
    z = zscores(group)
    for s, row in zip(group, z):
        Z[id(s)] = row


def explain(tag, rounds, perms=4000, top=12):
    """Features that set sounds tagged `tag` apart within their round and Type."""
    groups = [g for (r, t), g in strata.items() if r in rounds and any(tag in s["tags"] for s in g)]
    if not groups:
        return None
    zs = [np.array([Z[id(s)] for s in g]) for g in groups]
    labels = [np.array([tag in s["tags"] for s in g]) for g in groups]
    n_tagged = int(sum(l.sum() for l in labels))

    def stat(ls):
        rows = np.concatenate([z[l] for z, l in zip(zs, ls)])
        return np.nanmean(rows, 0)

    observed = stat(labels)
    exceed = np.zeros(len(NAMES))
    for _ in range(perms):
        shuffled = [rng.permutation(l) for l in labels]
        exceed += np.abs(stat(shuffled)) >= np.abs(observed) - 1e-12
    p = (exceed + 1) / (perms + 1)
    order = [j for j in np.argsort(p + 1e-6 * -np.abs(np.nan_to_num(observed))) if not np.isnan(observed[j])]
    types = Counter(s["type"] for g in groups for s in g if tag in s["tags"])
    ratings = Counter(s["rating"] for g in groups for s in g if tag in s["tags"])
    quality = Counter(s["cats"].get("quality") for g in groups for s in g if tag in s["tags"])
    return {
        "tagged": n_tagged,
        "types": dict(types.most_common()),
        "ratings": dict(ratings),
        "quality": dict(quality),
        "features": [{"name": NAMES[j], "z": float(observed[j]), "p": float(p[j])} for j in order[:top]],
    }


TAGS = sys.argv[1:] or ["thin", "muddy", "quiet", "clicks", "harsh", "short", "loud"]
results = {"now": {}, "round1": {}}
for tag in TAGS:
    results["now"][tag] = explain(tag, {2, 3})
    results["round1"][tag] = explain(tag, {1})

# The sounds you commented on in round 3, with what stands out in each.
notes = []
for s in sounds:
    if s["round"] == 3 and s["comments"]:
        row = Z[id(s)]
        idx = [j for j in np.argsort(-np.abs(np.nan_to_num(row))) if NAMES[j].startswith("audio:")][:6]
        notes.append({"id": s["id"], "type": s["type"], "rating": s["rating"], "tags": s["tags"], "comment": s["comments"][0], "cats": s["cats"],
                      "stands_out": [(NAMES[j], float(row[j])) for j in idx]})
results["round3_comments"] = notes
json.dump(results, open(os.path.join(ROOT, "round3", "issues.json"), "w"), indent=1)

for when in ("now", "round1"):
    print(f"\n===== {when} =====")
    for tag, r in results[when].items():
        if not r:
            continue
        print(f"\n{tag}: {r['tagged']} sounds · {r['ratings']} · quality {r['quality']}\n  types {r['types']}")
        for f in r["features"]:
            print(f"   {f['name']:38s} {f['z']:+.2f}  p {f['p']:.3f}")
