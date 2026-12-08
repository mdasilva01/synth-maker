"""Nudge drift: how far each landmark of nudging has carried a sound.

Usage (from the repo root, free_coding env):
    python data/nudge/analyze.py <run>

Reads data/nudge/<run>/snapshots.json (from roll.mjs), the renders in
data/checkup/renders/nudge-<run>.jsonl (if any) and data/nudge/<run>/judge.json
(from judge.mjs, if any). Prints the tables and writes data/nudge/<run>/summary.json.

Every distance is from a sound's starting point (before any nudge) to the
same sound after n nudges, in one chain. Settings distances are in "slider
travel": each setting placed 0 to 1 along its range (log scale for settings
Nudge moves in octaves), so 0.1 is a tenth of the way across. Audio distances
are per measure, plus one combined distance in units of how much that measure
varies across round 3's 480 Randomize sounds (a z-score), root-mean-squared.

Yardsticks: the same distances from each sound to a sibling roll (Randomize:
same Type and categories, and same Type with new categories; Chaos: another
Chaos roll).
"""
import gzip
import json
import os
import sys

import numpy as np
import pandas as pd

run = sys.argv[1] if len(sys.argv) > 1 else "small"
HERE = os.path.dirname(os.path.abspath(__file__))
RUN = os.path.join(HERE, run)
RENDERS = os.path.join(HERE, "..", "checkup", "renders")

data = json.load(open(os.path.join(RUN, "snapshots.json")))
landmarks = data["landmarks"]
snaps = {s["id"]: s for s in data["snapshots"]}
starts = {s["sound"]: s for s in data["snapshots"] if s["id"].endswith(".start")}
nudged = [s for s in data["snapshots"] if s["amount"] is not None]
refs = [s for s in data["snapshots"] if s.get("ref")]
q = lambda x, p: float(np.nanpercentile(x, p)) if len(x) else float("nan")


# --- Settings ---------------------------------------------------------------

# Settings Nudge moves in octaves: one at 0 can never move again (a trap).
OCTAVE = {"attack", "decay", "release", "glideTime", "filterCutoff", "filter2Cutoff", "noiseLevel", "noiseColor", "noiseDecay",
          "toneCutoff", "reverbDecay", "osc.gain", "osc.fmIndex", "object.decay", "object.level", "lfo.rate", "route.depth"}


def movable(entry):
    """Whether Nudge can move this setting at all from where it is."""
    _, value, _, group = entry
    if group in OCTAVE or group == "osc.pan":
        return value != 0
    return True


def settings_distance(a, b):
    """Per-setting |change| in slider travel, over the settings both have
    that Nudge could move from the start (a pan of 0, or an octave setting
    at 0, never moves)."""
    keys = [k for k in a["settings"] if k in b["settings"] and movable(a["settings"][k])]
    rows = []
    for k in keys:
        pa, va, ha, group = a["settings"][k]
        pb, vb, hb, _ = b["settings"][k]
        rows.append(dict(key=k, group=group, d=abs(pb - pa), signed=pb - pa, heard=bool(ha and hb),
                         zeroed=(group in OCTAVE and va != 0 and vb == 0), edged=(pb in (0, 1) or pb <= 1e-9 or pb >= 1 - 1e-9) and not (pa <= 1e-9 or pa >= 1 - 1e-9)))
    return rows


def structure_changes(a, b):
    sa, sb = a["structure"], b["structure"]
    return sorted(k for k in set(sa) | set(sb) if sa.get(k) != sb.get(k))


per_setting = []
per_snap = []
for s in nudged:
    start = starts[s["sound"]]
    rows = settings_distance(start, s)
    for r in rows:
        per_setting.append(dict(sound=s["sound"], kind=s["kind"], type=s["type"], amount=s["amount"], chain=s["chain"], step=s["step"], **r))
    d = np.array([r["d"] for r in rows])
    dh = np.array([r["d"] for r in rows if r["heard"]])
    changed = structure_changes(start, s)
    per_snap.append(dict(id=s["id"], sound=s["sound"], kind=s["kind"], type=s["type"], amount=s["amount"], chain=s["chain"], step=s["step"],
                         mean_all=d.mean(), mean_heard=dh.mean() if len(dh) else np.nan, rms_heard=np.sqrt((dh ** 2).mean()) if len(dh) else np.nan,
                         share_over_10=(d > 0.10).mean(), share_over_25=(d > 0.25).mean(),
                         zeroed=sum(r["zeroed"] for r in rows), n_settings=len(rows), structure_changes=len(changed), structure_list=",".join(changed)))
ps = pd.DataFrame(per_setting)
sn = pd.DataFrame(per_snap)

ref_rows = []
for r in refs:
    start = starts[r["sound"]]
    rows = settings_distance(start, r)
    dh = np.array([x["d"] for x in rows if x["heard"]])
    ref_rows.append(dict(id=r["id"], sound=r["sound"], kind=r["kind"], ref=r["ref"], mean_heard=dh.mean() if len(dh) else np.nan,
                         shared=len(rows), own=len(start["settings"]), structure_changes=len(structure_changes(start, r))))
rf = pd.DataFrame(ref_rows)


def band(df, col, by=("kind", "amount", "step")):
    g = df.groupby(list(by))[col]
    return pd.DataFrame(dict(median=g.median(), p25=g.quantile(0.25), p75=g.quantile(0.75), n=g.size()))


pd.set_option("display.width", 200, "display.max_rows", 400, "display.max_columns", 30)
print(f"\n=== {run}: {len(starts)} sounds, {sn.chain.nunique()} chains, amounts {data['amounts']} ===")
print("\nSETTINGS: mean change of the heard settings, in slider travel (median [p25–p75] over sound x chain)")
t = band(sn, "mean_heard")
print(t.round(3).to_string())

print("\nYardstick (settings): mean change of heard settings, start -> sibling roll (over the settings both have)")
print(rf.groupby(["kind", "ref"]).agg(median=("mean_heard", "median"), p25=("mean_heard", lambda x: x.quantile(.25)), p75=("mean_heard", lambda x: x.quantile(.75)),
                                      shared_settings=("shared", "median"), own_settings=("own", "median"), structure_changes=("structure_changes", "median")).round(3).to_string())

print("\nShare of settings moved more than a tenth / a quarter of their travel (median)")
print(sn.groupby(["kind", "amount", "step"])[["share_over_10", "share_over_25"]].median().unstack("step").round(2).to_string())

print("\nStructure (choices, switches) changed from the start: mean count, and share of snapshots with any")
st = sn.groupby(["amount", "step"]).agg(mean=("structure_changes", "mean"), any=("structure_changes", lambda x: (x > 0).mean()))
print(st.round(2).unstack("step").to_string())
which = sn[sn.structure_changes > 0].structure_list.str.split(",").explode().value_counts()
print("what changed (count over all snapshots):", which.to_dict())

print("\nTrapped at 0 (an octave-moved setting that started non-zero and is now exactly 0, so can never move again): mean count per snapshot")
print(sn.groupby(["amount", "step"]).zeroed.mean().unstack("step").round(2).to_string())
z = ps[ps.zeroed]
if len(z):
    print("which (at the last landmark):", z[z.step == landmarks[-1]].groupby(["amount", "group"]).size().to_dict())

print("\nBy setting group: median |change| at each landmark (all snapshots, heard or not)")
g = ps.groupby(["amount", "group", "step"]).d.median().unstack("step")
print(g.round(2).to_string())

print("\nDrift direction at the last landmark: mean signed change (positive = up the range) and share pinned at an edge")
last = ps[ps.step == landmarks[-1]]
print(last.groupby(["amount", "group"]).agg(signed=("signed", "mean"), at_edge=("edged", "mean"), n=("d", "size")).round(2).unstack("amount").to_string())

print("\nGrowth check: median heard change vs sqrt(n) (a random walk grows as sqrt(n) until the range edges stop it)")
med = sn.groupby(["kind", "amount", "step"]).mean_heard.median()
for (kind, amount), s in med.groupby(level=[0, 1]):
    s = s.droplevel([0, 1])
    per_root = (s / np.sqrt(s.index)).round(3)
    print(f"  {kind} {amount}: change/sqrt(n) =", per_root.to_dict())

summary = dict(run=run, landmarks=landmarks, amounts=data["amounts"],
               settings=t.reset_index().to_dict("records"), settings_refs=rf.to_dict("records"),
               structure=st.reset_index().to_dict("records"))

# --- Audio ------------------------------------------------------------------

# The collector writes nudge-<run>.jsonl; the committed copy is gzipped.
render_path = os.path.join(RENDERS, f"nudge-{run}.jsonl")
if not os.path.exists(render_path) and os.path.exists(render_path + ".gz"):
    render_path += ".gz"
if os.path.exists(render_path):
    measures = {}
    for line in (gzip.open(render_path, "rt") if render_path.endswith(".gz") else open(render_path)):
        rec = json.loads(line)
        measures[rec["id"]] = rec["measures"]
    print(f"\n\nAUDIO: {len(measures)} of {len(snaps)} rendered")

    # The scale for each measure: its spread across round 3's Randomize sounds.
    def lg(x):
        return np.log2(max(x, 1e-6)) if x is not None else np.nan
    core = {
        "loudness": lambda m: m["loudness"],
        "brightness_oct": lambda m: lg(m["centroid"]),
        "rolloff_oct": lambda m: lg(m["rolloff"]),
        "noisiness": lambda m: m["flatness"],
        "highs": lambda m: m["hfShare"],
        "width": lambda m: m["width"],
        "crest": lambda m: m["crestDb"],
        "attack_oct": lambda m: lg(m["attack"]) if m["attack"] is not None else np.nan,
        "ring_out": lambda m: m["ringOut"],
        "tail": lambda m: m["tailShare"],
        "held_level_wobble": lambda m: m["heldDbStd"],
        "held_pitch_wobble": lambda m: m["heldCentStd"],
        "flux": lambda m: m["flux"],
        "roughness": lambda m: m["roughness"],
    }
    def val(m, f):
        try:
            v = f(m)
            return np.nan if v is None else float(v)
        except Exception:
            return np.nan
    r3 = [json.loads(l)["measures"] for l in gzip.open(os.path.join(RENDERS, "round3.jsonl.gz"), "rt")]
    scale = {k: np.nanstd([val(m, f) for m in r3]) for k, f in core.items()}

    def spectrum_db(m):
        s = np.array(m["spectrum"], float)
        return np.maximum(s - s.max(), -60)  # shape only, 60 dB down

    def env_db(m):
        return np.maximum(np.array(m["env"], float), -60)

    def audio_distance(a, b):
        out = {k: val(b, f) - val(a, f) for k, f in core.items()}
        zs = [out[k] / scale[k] for k in core if np.isfinite(out[k]) and scale[k] > 0]
        out["combined_z"] = float(np.sqrt(np.mean(np.square(zs)))) if zs else np.nan
        sa, sb = spectrum_db(a), spectrum_db(b)
        live = (sa > -60) | (sb > -60)
        out["spectrum_db"] = float(np.abs(sa - sb)[live].mean()) if live.any() else 0.0
        ea, eb = env_db(a), env_db(b)
        n = min(len(ea), len(eb))
        out["envelope_db"] = float(np.abs(ea[:n] - eb[:n]).mean()) + 0.0
        out["length_s"] = (len(eb) - len(ea))  # envelope points differ when the tail does
        return out

    judge = {}
    jp = os.path.join(RUN, "judge.json")
    if os.path.exists(jp):
        judge = json.load(open(jp))

    arows = []
    for s in nudged:
        sid = f"{s['sound']}.start"
        if s["id"] in measures and sid in measures:
            d = audio_distance(measures[sid], measures[s["id"]])
            j0, j1 = judge.get(sid), judge.get(s["id"])
            d["judge_change"] = (j1 - j0) if (j0 is not None and j1 is not None) else np.nan
            d["judge"] = j1 if j1 is not None else np.nan
            arows.append(dict(id=s["id"], sound=s["sound"], kind=s["kind"], type=s["type"], amount=s["amount"], chain=s["chain"], step=s["step"], **d))
    ad = pd.DataFrame(arows)
    rrows = []
    for r in refs:
        sid = f"{r['sound']}.start"
        if r["id"] in measures and sid in measures:
            rrows.append(dict(id=r["id"], sound=r["sound"], kind=r["kind"], ref=r["ref"], **audio_distance(measures[sid], measures[r["id"]])))
    ar = pd.DataFrame(rrows)

    if len(ad):
        print("\nCombined audio distance (RMS z over 14 measures; 1 = one round-3 SD on average), median [p25–p75]")
        ta = band(ad, "combined_z")
        print(ta.round(2).to_string())
        if len(ar):
            print("\nYardstick (audio): start -> sibling roll")
            print(ar.groupby(["kind", "ref"])[["combined_z", "spectrum_db", "envelope_db", "loudness", "brightness_oct"]].median().round(2).to_string())
        print("\nSpectral shape change (mean |dB| per band, level-matched) and envelope change (mean |dB|), median")
        print(ad.groupby(["kind", "amount", "step"])[["spectrum_db", "envelope_db"]].median().unstack("step").round(1).to_string())
        print("\nPer measure: median |change| at each landmark (both kinds)")
        absd = ad.copy()
        for k in core:
            absd[k] = absd[k].abs()
        print(absd.groupby(["amount", "step"])[list(core)].median().T.round(3).to_string())
        print("\nTaste judge: median 'not Good' chance, and median change from the start")
        print(ad.groupby(["kind", "amount", "step"])[["judge", "judge_change"]].median().unstack("step").round(2).to_string())
        summary["audio"] = ta.reset_index().to_dict("records")
        summary["audio_refs"] = ar.to_dict("records")
        ad.to_csv(os.path.join(RUN, "audio_distances.csv"), index=False)

sn.to_csv(os.path.join(RUN, "settings_distances.csv"), index=False)
json.dump(summary, open(os.path.join(RUN, "summary.json"), "w"), default=float)
