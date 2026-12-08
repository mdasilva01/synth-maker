# Round 2 of the sound check-up: what separates Good from Bad, and
# passable (Good or OK) from Bad, within each Type.
#
# Every row was rated on a quota (1 Good, 3 OK, 1 Bad of 5; 1-1-1 of 3), so
# a rating only says where a sound stands in its row. Everything here is
# compared within a row: each measure is standardised within the Type, then
# for each row
#   good_vs_bad  = Good's value - Bad's value
#   pass_vs_bad  = the passable sounds' (weighted) mean - Bad's value
# and a Type's effect is the weighted mean over its rows, tested by flipping
# each row's sign at random (a paired permutation test), with
# Benjamini-Hochberg across the measures of one Type.
#
# Near-duplicates: when a row's choice barely changes a column, the same
# sound turns up in several rows and the quota forces it apart. Sounds of
# one column that measure almost alike are grouped; a sound in a group of k
# counts 1/k, so a group weighs as one sound.
#
# Usage: python round2.py [--perms N]   (writes ../round2/analysis.json)

import gzip, json, math, os, sys
from collections import Counter, defaultdict

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from data import settings_features  # noqa: E402

ROOT = os.path.join(HERE, "..")
PERMS = int(sys.argv[sys.argv.index("--perms") + 1]) if "--perms" in sys.argv else 20000
rng = np.random.default_rng(7)

score_of = {"bad": 0, "ok": 1, "good": 2}
groups = {
    "Pitched": ["lead", "pad", "bass", "pluck"],
    "Drums": ["kick", "snare", "clap", "hat", "cymbal", "tom", "rim", "perc"],
    "FX": ["riser", "downlifter", "impact", "zap", "drone"],
}
group_of = {t: g for g, ts in groups.items() for t in ts}

# ---- load ----------------------------------------------------------------
export = json.load(gzip.open(os.path.join(ROOT, "round2", "ratings.json.gz")))
sounds = {s["id"]: s for s in export["sounds"] if s["rating"]}
renders = {}
with gzip.open(os.path.join(ROOT, "renders", "round2.jsonl.gz"), "rt") as f:
    for line in f:
        r = json.loads(line)
        renders[r["id"]] = r
missing = [i for i in sounds if i not in renders]
if missing:
    print(f"! {len(missing)} rated sounds have no render; left out")
ids = [i for i in sounds if i in renders]


def lg2(x):
    return math.log2(max(x, 20)) if x is not None else None


def audio_features(m):
    f = {k: v for k, v in m.items() if not isinstance(v, (list, dict))}
    f["centroid"] = lg2(f.get("centroid"))
    f["rolloff"] = lg2(f.get("rolloff"))
    if f.get("clicks") is not None:
        f["clicks"] = math.log1p(f["clicks"])
    return f


def setting_features(s):
    raw = settings_features(s["patch"], s["picks"] or {})
    out = {}
    for k, v in raw.items():
        if isinstance(v, str) or v is None:
            out[f"{k}={v}"] = 1.0  # one-hot; absent keys read as 0 below
        else:
            out[k] = float(v)
    return out


audio = {i: audio_features(renders[i]["measures"]) for i in ids}
setting = {i: setting_features(sounds[i]) for i in ids}
audio_names = sorted({k for f in audio.values() for k in f})
setting_names = sorted({k for f in setting.values() for k in f})


def matrix(feats, names, members):
    X = np.array([[feats[i].get(n, 0.0 if "=" in n else np.nan) for n in names] for i in members], float)
    return X


def standardise(X):
    mu = np.nanmean(X, 0)
    sd = np.nanstd(X, 0)
    sd[~(sd > 1e-12)] = np.nan
    return (X - mu) / sd


by_type = defaultdict(list)
for i in ids:
    by_type[sounds[i]["type"]].append(i)

Z_audio, Z_setting = {}, {}
for t, members in by_type.items():
    za = standardise(matrix(audio, audio_names, members))
    zs = standardise(matrix(setting, setting_names, members))
    for k, i in enumerate(members):
        Z_audio[i] = za[k]
        Z_setting[i] = zs[k]

# ---- near-duplicates -------------------------------------------------------
# Distance: RMS over audio measures of the Type-standardised difference.
dup_names = [n for n in audio_names if n not in ("clickMax",)]
dup_idx = [audio_names.index(n) for n in dup_names]


def dist(a, b):
    d = (Z_audio[a][dup_idx] - Z_audio[b][dup_idx])
    d = d[~np.isnan(d)]
    return float(np.sqrt(np.mean(d * d))) if len(d) else np.inf


columns = defaultdict(list)
for i in ids:
    s = sounds[i]
    columns[(s["pass"], s["type"], s["column"])].append(i)

same_col, cross_col = [], []
for (p, t, c), members in columns.items():
    for a in range(len(members)):
        for b in range(a + 1, len(members)):
            same_col.append(dist(members[a], members[b]))
# Baseline: the same row's sounds in other columns (different seeds).
rows = defaultdict(list)
for i in ids:
    s = sounds[i]
    rows[(s["pass"], s["type"], s["option"])].append(i)
for members in rows.values():
    for a in range(len(members)):
        for b in range(a + 1, len(members)):
            cross_col.append(dist(members[a], members[b]))
cross_col = np.array(cross_col)
same_col = np.array(same_col)
# A pair is a duplicate if it's closer than 0.15. Distances have no clear
# gap; the Motion cymbals heard as identical across rows sit at 0.03-0.15,
# and hardly any pairs from different columns (different sounds) come that
# close. (1% of those are under about 0.45, which groups over half the set:
# sounds of one column share a seed, so they're alike without being one.)
threshold = 0.15
results_cross_share = float(np.mean(cross_col < threshold))

parent = {i: i for i in ids}


def find(x):
    while parent[x] != x:
        parent[x] = parent[parent[x]]
        x = parent[x]
    return x


for members in columns.values():
    for a in range(len(members)):
        for b in range(a + 1, len(members)):
            if dist(members[a], members[b]) < threshold:
                parent[find(members[a])] = find(members[b])
clusters = defaultdict(list)
for i in ids:
    clusters[find(i)].append(i)
weight = {i: 1.0 / len(clusters[find(i)]) for i in ids}
dup_clusters = [c for c in clusters.values() if len(c) > 1]

# ---- within-row contrasts -------------------------------------------------


def row_contrasts(Z, members):
    """Per row: (good_vs_bad, w_gb, pass_vs_bad, w_pb) as arrays over features."""
    good = [i for i in members if sounds[i]["rating"] == "good"]
    bad = [i for i in members if sounds[i]["rating"] == "bad"]
    passable = [i for i in members if sounds[i]["rating"] != "bad"]
    if not bad or not good:
        return None
    zb = np.mean([Z[i] for i in bad], 0)
    wb = np.mean([weight[i] for i in bad])
    wg_each = np.array([weight[i] for i in good])
    zg = np.average([Z[i] for i in good], 0, weights=wg_each)
    wp_each = np.array([weight[i] for i in passable])
    zp = np.average([Z[i] for i in passable], 0, weights=wp_each)
    # A Good and Bad that are one sound say nothing: their weights shrink.
    w_gb = min(wb, wg_each.mean())
    w_pb = wb
    if any(find(g) == find(b) for g in good for b in bad):
        w_gb = 0.0
    return zg - zb, w_gb, zp - zb, w_pb


def signflip(D, W, blocks=None):
    """Weighted mean over rows per feature, its effect size and a two-sided
    sign-flip p-value. D: rows x features (nan = missing), W: row weights."""
    n_rows, n_feat = D.shape
    out = []
    # Rows of one block (a pass and Type) flip together when blocks are given:
    # their columns are the same sounds' seeds, so they aren't independent.
    if blocks is None:
        flips = rng.choice([-1.0, 1.0], size=(PERMS, n_rows))
    else:
        keys = sorted(set(blocks))
        index = np.array([keys.index(b) for b in blocks])
        flips = rng.choice([-1.0, 1.0], size=(PERMS, len(keys)))[:, index]
    for j in range(n_feat):
        d = D[:, j]
        ok = ~np.isnan(d) & (W > 0)
        if ok.sum() < 4:
            out.append((np.nan, np.nan, np.nan, int(ok.sum())))
            continue
        dj, wj = d[ok], W[ok]
        mean = np.sum(dj * wj) / wj.sum()
        sd = math.sqrt(np.sum(wj * (dj - mean) ** 2) / wj.sum()) or np.nan
        null = (flips[:, ok] * dj) @ wj / wj.sum()
        p = (np.sum(np.abs(null) >= abs(mean) - 1e-12) + 1) / (PERMS + 1)
        # The spread has a floor (0.1 SD), or a setting that's almost the
        # same in every row gives an effect in the millions.
        out.append((float(mean), float(mean / max(sd, 0.1)) if sd == sd else np.nan, float(p), int(ok.sum())))
    return out


def bh(ps):
    ps = np.array([p if p == p else 1.0 for p in ps])
    order = np.argsort(ps)
    q = np.empty_like(ps)
    prev = 1.0
    for rank in range(len(ps) - 1, -1, -1):
        k = order[rank]
        prev = min(prev, ps[k] * len(ps) / (rank + 1))
        q[k] = prev
    return q


def analyse(members_rows, Z, names, by_block=False):
    gb, wgb, pb, wpb, blocks = [], [], [], [], []
    for members in members_rows:
        r = row_contrasts(Z, members)
        if r is None:
            continue
        gb.append(r[0]); wgb.append(r[1]); pb.append(r[2]); wpb.append(r[3])
        s0 = sounds[members[0]]
        blocks.append(f"{s0['pass']}:{s0['type']}")
    if not gb:
        return None
    res = {}
    for label, D, W in (("good_vs_bad", gb, wgb), ("pass_vs_bad", pb, wpb)):
        stats = signflip(np.array(D), np.array(W), blocks if by_block else None)
        q = bh([s[2] for s in stats])
        res[label] = {
            n: {"mean": s[0], "effect": s[1], "p": s[2], "q": float(q[k]), "rows": s[3]}
            for k, (n, s) in enumerate(zip(names, stats))
            if s[0] == s[0]
        }
    res["rows"] = len(gb)
    res["row_weight"] = float(np.sum(wpb))
    return res


rows_by_type = defaultdict(list)
for key, members in rows.items():
    rows_by_type[key[1]].append(members)

results = {"threshold": threshold, "types": {}, "groups": {}, "all": {}}
for kind, Z, names in (("audio", Z_audio, audio_names), ("settings", Z_setting, setting_names)):
    for t, rs in rows_by_type.items():
        results["types"].setdefault(t, {})[kind] = analyse(rs, Z, names)
    for g, ts in groups.items():
        rs = [r for t in ts for r in rows_by_type.get(t, [])]
        results["groups"].setdefault(g, {})[kind] = analyse(rs, Z, names, by_block=True)
    results["all"][kind] = analyse([r for rs in rows_by_type.values() for r in rs], Z, names, by_block=True)

# ---- tags and comments -------------------------------------------------------
tags = defaultdict(Counter)
for i in ids:
    for tag in sounds[i]["tags"]:
        tags[tag][sounds[i]["rating"]] += 1
results["tags"] = {t: dict(c) for t, c in tags.items()}
results["comments"] = [
    {"id": i, "type": sounds[i]["type"], "rating": sounds[i]["rating"], "tags": sounds[i]["tags"], "text": c["text"]}
    for i in ids
    for c in sounds[i]["comments"]
]
results["general_comments"] = export["comments"]

# A tag against the measure it names, within Type: tagged sounds' mean z.
tag_measure = {"clicks": "clicks", "quiet": "loudness", "loud": "loudness", "harsh": "hfShare", "muddy": "b120_250", "thin": "b120_250", "short": "ringOut"}
results["tag_check"] = {}
for tag, m in tag_measure.items():
    j = audio_names.index(m)
    vals = [Z_audio[i][j] for i in ids if tag in sounds[i]["tags"]]
    if vals:
        results["tag_check"][tag] = {"measure": m, "n": len(vals), "mean_z": float(np.nanmean(vals))}

results["duplicates"] = {
    "threshold": threshold,
    "cross_column_share_under": results_cross_share,
    "same_column_median": float(np.median(same_col)),
    "cross_column_median": float(np.median(cross_col)),
    "clusters": [
        {"ids": c, "ratings": [sounds[i]["rating"] for i in c]} for c in sorted(dup_clusters, key=len, reverse=True)
    ],
}
# Does one column win every row? In a pass, a column keeps its seed and
# other choices down all rows, so if your Good is mostly the same column,
# the rows aren't independent: the real sample is closer to the columns.
consistency = {}
for (p_, t_), _ in Counter((sounds[i]["pass"], sounds[i]["type"]) for i in ids).items():
    rs = [m for k, m in rows.items() if k[0] == p_ and k[1] == t_]
    goods = [sounds[i]["column"] for m in rs for i in m if sounds[i]["rating"] == "good"]
    bads = [sounds[i]["column"] for m in rs for i in m if sounds[i]["rating"] == "bad"]
    if rs and goods and bads:
        consistency[f"{p_}:{t_}"] = {
            "rows": len(rs),
            "columns": len({sounds[i]["column"] for m in rs for i in m}),
            "top_good_column": Counter(goods).most_common(1)[0][0],
            "top_good_share": Counter(goods).most_common(1)[0][1] / len(rs),
            "top_bad_column": Counter(bads).most_common(1)[0][0],
            "top_bad_share": Counter(bads).most_common(1)[0][1] / len(rs),
        }
results["column_consistency"] = consistency
results["counts"] = {
    "sounds": len(ids),
    "rows": len(rows),
    "by_type": {t: len(m) for t, m in by_type.items()},
}

out = os.path.join(ROOT, "round2", "analysis.json")
with open(out, "w") as f:
    json.dump(results, f, indent=1, default=lambda x: None if x != x else x)
print("wrote", out)
