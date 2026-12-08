# Before and after the issue fixes (docs/checkup/issues.html): the round 3
# seeds rolled with the fixed code (round3/roll.mjs fix, rendered to
# renders/round3fix.jsonl) against the same seeds as you rated them.
#
# For each Type: how the measures behind each tag moved (in SDs of the
# rated rolls of that Type), how often the risky settings come up, and the
# new judge's score (models.py's "both, centred on categories"), with the
# measures standardised on the rated rolls so both sides are on one scale.
# Writes round3/fix.json.
#
# Usage: python round3_fix.py

import contextlib, gzip, io, json, math, os
from collections import defaultdict

import numpy as np
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
with contextlib.redirect_stdout(io.StringIO()):
    import models as M


def measures(path):
    out = {}
    opener = gzip.open if path.endswith(".gz") else open
    with opener(path, "rt") as f:
        for line in f:
            r = json.loads(line)
            out[r["id"]] = r["measures"]
    return out


before_m = measures(os.path.join(ROOT, "renders", "round3.jsonl.gz"))
after_path = os.path.join(ROOT, "renders", "round3fix.jsonl")
after_m = measures(after_path if os.path.exists(after_path) else after_path + ".gz")
before = {r["seed"]: r for r in json.load(open(os.path.join(ROOT, "round3", "rolls.json")))}
after = {r["seed"]: r for r in json.load(open(os.path.join(ROOT, "round3", "rolls-fix.json")))}
seeds = sorted(s for s in before if before[s]["id"] in before_m and s in after and after[s]["id"] in after_m)
print(f"{len(seeds)} seeds rendered both ways")

LOG = {"centroid"}
KEYS = ["loudness", "crestDb", "b120_250", "b250_500", "b2000_4000", "hfShare", "centroid", "clicks", "clickMax", "attack", "ringOut", "roughness"]


def val(m, k):
    v = m.get(k)
    if v is None:
        return np.nan
    if k in LOG:
        return math.log2(max(v, 20))
    if k == "clicks":
        return math.log1p(v)
    if k == "clickMax":
        return math.log10(max(v, 1))
    return v


def risky(patch, type_):
    """The settings the issues page traced the tags to."""
    f = patch["filter"]
    fx = patch["effects"]
    osc = [o for o in patch["oscillators"] if o["enabled"]]
    mods = {m["id"]: m for m in patch["modulation"]["modulators"]}
    lfo_deep = any(r["target"] == "filterHz" and mods.get(r["source"], {}).get("kind") == "lfo" and abs(r["amount"]) > f["cutoff"]
                   for r in patch["modulation"]["routes"] if r.get("enabled", True))
    q = 0.5 * 40 ** (f["resonance"] / 100) if f["type"] == "bandpass" else None
    return {
        "narrow bandpass (Q > 3)": bool(f["enabled"] and q and q > 3),
        "bandpass at all": bool(f["enabled"] and f["type"] == "bandpass"),
        "bass at octave -2": type_ == "bass" and bool(osc) and osc[0]["octave"] <= -2,
        "filter LFO deeper than the cutoff": lfo_deep,
        "OTT with drive + crush + ring over 0.8": bool(fx["ott"]["enabled"]) and ((fx["drive"]["amount"] if fx["drive"]["enabled"] else 0)
                                                   + (fx["bitcrush"].get("amount", 0) if fx["bitcrush"]["enabled"] else 0)
                                                   + (0.3 if fx["ringMod"]["enabled"] else 0)) > 0.8,
        "no oscillator": not osc,
    }


by_type = defaultdict(list)
for s in seeds:
    by_type[before[s]["type"]].append(s)

# The new judge, scoring both sides on the rated rolls' scale.
model = M.fit({s["uid"] for s in M.sounds}, use_r1=True, use_r2=True, variant=False, centre=True)


def judge(rows, cats, type_, mu, sd):
    X = torch.tensor(np.clip((rows - mu) / sd, -4, 4), dtype=torch.float32)
    X = torch.nan_to_num(X)
    C = torch.zeros(len(cats), len(M.OPTIONS))
    for n, c in enumerate(cats):
        for ax in ("character", "motion", "quality"):
            C[n, M.OPTIONS.index(f"{ax}:{c[ax]}")] = 1.0
    g = M.GROUPS.index(M.GROUP[type_])
    with torch.no_grad():
        return ((X - C @ M.OFFSETS) * (model.w + model.wg[g])).sum(1).numpy()


def feats(m):
    t = M.transform(m)
    return [np.nan if t[k] is None else t[k] for k in M.FEATURES]


out = {"types": {}, "risky": {}}
risk_before, risk_after = defaultdict(int), defaultdict(int)
for type_, ss in by_type.items():
    B = np.array([[val(before_m[before[s]["id"]], k) for k in KEYS] for s in ss])
    A = np.array([[val(after_m[after[s]["id"]], k) for k in KEYS] for s in ss])
    mu, sd = np.nanmean(B, 0), np.nanstd(B, 0)
    sd[~(sd > 1e-9)] = 1
    shift = np.nanmean((A - B) / sd, 0)
    changed = int(sum(json.dumps(before[s]["patch"], sort_keys=True) != json.dumps(after[s]["patch"], sort_keys=True) for s in ss))
    FB = np.array([feats(before_m[before[s]["id"]]) for s in ss], float)
    FA = np.array([feats(after_m[after[s]["id"]]) for s in ss], float)
    fmu, fsd = np.nanmean(FB, 0), np.nanstd(FB, 0)
    fsd[~(fsd > 1e-9)] = 1
    cats = [before[s]["categories"] for s in ss]
    jb, ja = judge(FB, cats, type_, fmu, fsd), judge(FA, cats, type_, fmu, fsd)
    loud_sd = (float(np.nanstd(B[:, 0])), float(np.nanstd(A[:, 0])))
    out["types"][type_] = {"n": len(ss), "changed": changed, "shift": {k: float(v) for k, v in zip(KEYS, shift)},
                           "loudness_sd": loud_sd, "judge_before": float(jb.mean()), "judge_after": float(ja.mean()),
                           "judge_better": int((ja > jb + 0.05).sum()), "judge_worse": int((ja < jb - 0.05).sum())}
    for s in ss:
        for k, v in risky(before[s]["patch"], type_).items():
            risk_before[k] += v
        for k, v in risky(after[s]["patch"], type_).items():
            risk_after[k] += v
out["risky"] = {k: [risk_before[k], risk_after[k]] for k in risk_before}

# Your rated rolls: did the fixes reach the ones you tagged?
ratings = json.load(gzip.open(os.path.join(ROOT, "round3", "ratings.json.gz")))["sounds"]
tagged = []
for r in ratings:
    seed = int(r["id"].split(":")[-1])
    if seed not in after or after[seed]["id"] not in after_m or not (r["tags"] or r["rating"] == "bad"):
        continue
    b, a = before_m[r["id"]], after_m[after[seed]["id"]]
    tagged.append({"id": r["id"], "type": r["type"], "rating": r["rating"], "tags": r["tags"],
                   "changed": json.dumps(before[seed]["patch"], sort_keys=True) != json.dumps(after[seed]["patch"], sort_keys=True),
                   "d": {k: (val(a, k) - val(b, k)) for k in ("loudness", "b120_250", "hfShare", "clicks", "ringOut")}})
out["tagged"] = tagged
json.dump(out, open(os.path.join(ROOT, "round3", "fix.json"), "w"), indent=1)

print("\nRisky settings, before -> after (of", len(seeds), "rolls)")
for k, (b, a) in out["risky"].items():
    print(f"  {k:42s} {b:4d} -> {a:4d}")
print("\nPer Type: patches changed, measure shifts (SD of rated rolls), loudness spread, new judge")
print(f"{'type':11s} {'chg':>4s} " + " ".join(f"{k[:8]:>8s}" for k in KEYS) + "   loudSD     judge   +/-")
for t, r in out["types"].items():
    print(f"{t:11s} {r['changed']:4d} " + " ".join(f"{r['shift'][k]:+8.2f}" for k in KEYS)
          + f"   {r['loudness_sd'][0]:.1f}->{r['loudness_sd'][1]:.1f}  {r['judge_before']:+.2f}->{r['judge_after']:+.2f}  {r['judge_better']}/{r['judge_worse']}")
