"""The check-up analysis. Writes out.json (everything the results page shows)
and prints a readable summary."""
import gzip, json, os, re, warnings
import numpy as np
import pandas as pd
from collections import Counter, defaultdict
from scipy import stats
from data import load_export, load_renders, GROUP, PITCHED, DRUMS, FX, ORIGINAL
from comments import SOUND, GENERAL, THEMES

warnings.filterwarnings("ignore")
rng = np.random.default_rng(7)
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = {}

rated, general_comments = load_export()
audio, spectra, envs, ablate = load_renders()
df = rated.merge(audio.drop(columns=["pass", "type", "option", "seed", "group"]), on="id", how="left")
print("rated", len(rated), "rendered", len(audio), "joined with audio", df["a_loudness"].notna().sum())

# --------------------------------------------------------------- features
AUDIO = {
    "a_loudness": "Loudness (LUFS)", "a_peakDb": "Peak level (dB)", "a_crestDb": "Peak-to-average (dB)", "a_centroid": "Brightness (centroid Hz)",
    "a_rolloff": "85% rolloff (Hz)", "a_hfShare": "Energy above 4 kHz", "a_peakiness": "Narrow peaks 2-12 kHz",
    "a_b20_120": "Energy < 120 Hz", "a_b120_250": "Energy 120-250 Hz", "a_b250_500": "Energy 250-500 Hz",
    "a_b500_1000": "Energy 0.5-1 kHz", "a_b1000_2000": "Energy 1-2 kHz", "a_b2000_4000": "Energy 2-4 kHz",
    "a_b4000_8000": "Energy 4-8 kHz", "a_b8000_12000": "Energy 8-12 kHz", "a_b12000_22050": "Energy > 12 kHz",
    "a_flatness": "Noisiness (flatness)", "a_hfFlatness": "Noisiness above 4 kHz", "a_tailShare": "Energy after release",
    "a_tailFlatness": "Noisiness of tail", "a_lateShare": "Energy after the hit (>120 ms)", "a_lateFlatness": "Noisiness after the hit",
    "a_lateHfShare": "High end after the hit", "a_earlyFlatness": "Noisiness of the hit", "a_heldDbStd": "Level movement (held)",
    "a_heldCentStd": "Brightness movement (held)", "a_flux": "Spectral change (held)", "a_attack": "Attack time",
    "a_ringOut": "Ring-out after release (s)", "a_clicks": "Clicks found", "a_clickMax": "Strongest click", "a_width": "Stereo width",
    "a_wetLoudGain": "Loudness added by FX (dB)", "a_wetTailGain": "Ring-out added by FX (s)",
}
SETTINGS = {
    "n_osc": "Oscillators", "unison_voices": "Unison voices", "max_unison_spread": "Unison spread", "detune_abs": "Detune",
    "osc_octave_w": "Oscillator octave (avg)", "osc_octave_max": "Highest oscillator octave", "any_sync": "Sync on", "any_fm": "FM on",
    "fm_index_max": "FM index", "sync_ratio_max": "Sync ratio", "share_sine": "Sine share", "share_triangle": "Triangle share",
    "share_saw": "Saw share", "share_square": "Square share", "share_draw": "Drawn-wave share", "share_table": "Wavetable share",
    "attack": "Env attack", "decay": "Env decay", "sustain": "Env sustain", "release": "Env release", "filter_on": "Filter on",
    "cutoff_oct": "Filter cutoff (oct)", "resonance": "Filter resonance", "keytrack": "Keytrack", "filter_drive": "Filter drive",
    "filter2_on": "Filter 2 on", "noise_level": "Noise level", "noise_color_oct": "Noise color (oct)", "noise_res": "Noise resonance",
    "noise_decay": "Noise decay", "object_level": "Object level", "n_lfo": "LFOs", "n_routes": "Routes", "route_pitch": "Pitch mod amount",
    "route_filter": "Filter mod (oct)", "route_filter_hz": "Filter env (Hz, log)", "route_amp": "Amp mod amount", "lfo_rate_max": "LFO rate",
    "n_via": "Vias", "drive": "Drive", "tone_oct": "Tone cutoff (oct)", "tone_res": "Tone resonance", "crush": "Bitcrush",
    "ring": "Ring mod", "chorus": "Chorus mix", "delay": "Delay mix", "delay_fb": "Delay feedback", "reverb": "Reverb mix",
    "reverb_decay": "Reverb decay", "ott": "OTT depth", "spread": "Octave spread", "wide_pan": "Wide pan",
}
LABEL = {**AUDIO, **SETTINGS}
for col in ["a_centroid", "a_rolloff"]:
    df[col + "_oct"] = np.log2(df[col].clip(lower=20))
LABEL["a_centroid_oct"] = "Brightness (octaves)"
LABEL["a_rolloff_oct"] = "85% rolloff (octaves)"
AUDIO_COLS = [c for c in AUDIO if c not in ("a_centroid", "a_rolloff", "a_peakDb")] + ["a_centroid_oct", "a_rolloff_oct"]
SET_COLS = list(SETTINGS)


def within_type_z(frame, cols):
    out = frame.copy()
    for c in cols:
        g = out.groupby("type")[c]
        sd = g.transform("std").replace(0, np.nan)
        out[c] = ((out[c] - g.transform("mean")) / sd).fillna(0)
    return out


# --------------------------------------------------------------- overview
OUT["overview"] = {
    "rated": int(len(rated)), "total": 1490,
    "ratings": rated["rating"].value_counts().to_dict(),
    "byType": {t: g["rating"].value_counts().reindex(["good", "ok", "bad"]).fillna(0).astype(int).to_dict() for t, g in rated.groupby("type")},
    "byPass": {p: g["rating"].value_counts().reindex(["good", "ok", "bad"]).fillna(0).astype(int).to_dict() for p, g in rated.groupby("pass")},
    "tags": Counter(t for ts in rated["tags"] for t in ts),
    "commentKinds": Counter(v[0] for v in SOUND.values()),
    "generalComments": len(general_comments),
}

# --------------------------------------------------------------- flags per theme
def flagged(theme):
    tag_map = {"high": ["harsh"], "thin": ["thin"], "muddy": ["muddy"], "clicks": ["clicks"]}
    ids = set(df[df["tags"].apply(lambda ts: any(t in ts for t in tag_map.get(theme, [])))]["id"])
    ids |= {i for i, (kind, themes, _) in SOUND.items() if theme in themes}
    return ids


SPECIAL = {"quiet": {"tags": ["quiet"]}, "loud": {"tags": ["loud"]}}


def strat_test(frame, flag, col, n_perm=2000):
    """Within-Type comparison of `col` between flagged and unflagged sounds.
    Effect: pooled within-Type AUC (chance a flagged sound scores higher than
    an unflagged one of the same Type). p from a within-Type permutation."""
    sub = frame[[col, "type"]].assign(flag=flag).dropna()
    types = [t for t, g in sub.groupby("type") if g["flag"].any() and (~g["flag"]).any()]
    sub = sub[sub["type"].isin(types)]
    if sub["flag"].sum() < 3:
        return None
    vals = [(g[col].to_numpy(float), g["flag"].to_numpy(bool)) for _, g in sub.groupby("type")]
    ranks = [stats.rankdata(v) for v, _ in vals]

    def auc(flags):
        wins = pairs = 0.0
        for r, f in zip(ranks, flags):
            na = f.sum(); nb = len(f) - na
            if na == 0 or nb == 0:
                continue
            wins += r[f].sum() - na * (na + 1) / 2
            pairs += na * nb
        return wins / pairs if pairs else 0.5

    obs = auc([f for _, f in vals])
    null = np.array([auc([rng.permutation(f) for _, f in vals]) for _ in range(n_perm)])
    p = (np.sum(np.abs(null - 0.5) >= abs(obs - 0.5)) + 1) / (n_perm + 1)
    # How many unflagged sounds sit at or beyond the flagged median (same Type).
    beyond = 0; unflagged = 0
    for v, f in vals:
        a = v[f]; b = v[~f]
        med = np.median(a)
        beyond += int((b >= med).sum() if obs >= 0.5 else (b <= med).sum()); unflagged += len(b)
    return {"auc": round(obs, 3), "p": p, "n_flag": int(sub["flag"].sum()), "n_other": int((~sub["flag"]).sum()),
            "types": types, "beyond": beyond, "unflagged": unflagged}


def bh(ps):
    ps = np.asarray(ps, float); n = len(ps); order = np.argsort(ps)
    q = np.empty(n); prev = 1.0
    for rank, idx in reversed(list(enumerate(order, 1))):
        prev = min(prev, ps[idx] * n / rank); q[idx] = prev
    return q


def verdict(auc, q, n):
    strength = abs(auc - 0.5)
    if q < 0.05 and strength >= 0.15:
        return "holds"
    if q < 0.2 or (strength >= 0.15 and n >= 3):
        return "leans"
    return "noise"


theme_cols = {
    "high": ["a_hfShare", "a_b4000_8000", "a_b8000_12000", "a_b12000_22050", "a_b2000_4000", "a_centroid_oct", "a_rolloff_oct", "a_peakiness",
             "a_hfFlatness", "tone_oct", "cutoff_oct", "resonance", "osc_octave_w", "osc_octave_max", "any_sync", "sync_ratio_max", "any_fm",
             "ring", "crush", "drive", "ott", "keytrack", "share_saw", "share_square"],
    "thin": ["a_b20_120", "a_b120_250", "a_b250_500", "a_centroid_oct", "a_hfShare", "a_attack", "a_loudness", "osc_octave_w", "cutoff_oct",
             "unison_voices", "n_osc", "filter_on", "share_sine", "attack", "decay", "sustain"],
    "muddy": ["a_b20_120", "a_b120_250", "a_b250_500", "a_b500_1000", "a_centroid_oct", "a_flatness", "drive", "cutoff_oct", "reverb", "osc_octave_w"],
    "clicks": ["a_clicks", "a_clickMax", "a_attack", "attack", "release", "n_lfo", "lfo_rate_max", "route_amp", "route_pitch"],
    "noise": ["a_flatness", "a_lateFlatness", "a_lateShare", "a_tailShare", "a_hfFlatness", "noise_level", "noise_decay", "reverb", "chorus"],
    "ugly": ["a_peakiness", "a_hfShare", "a_centroid_oct", "a_flatness", "a_heldCentStd", "a_flux", "detune_abs", "max_unison_spread",
             "any_sync", "any_fm", "ring", "osc_octave_max", "resonance", "share_draw"],
    "reverb": ["a_wetLoudGain", "a_wetTailGain", "a_ringOut", "reverb", "reverb_decay", "delay"],
    "quiet": ["a_loudness", "a_peakDb" if "a_peakDb" in df else "a_crestDb", "a_crestDb", "a_b20_120", "a_hfShare"],
    "loud": ["a_loudness", "a_crestDb", "a_hfShare", "drive", "ott"],
}

theme_results = {}
for theme, cols in theme_cols.items():
    if theme in SPECIAL:
        flag_ids = set(df[df["tags"].apply(lambda ts: any(t in ts for t in SPECIAL[theme]["tags"]))]["id"])
    else:
        flag_ids = flagged(theme)
    flag = df["id"].isin(flag_ids).to_numpy()
    rows = []
    for c in cols:
        if c not in df:
            continue
        r = strat_test(df, flag, c)
        if r:
            rows.append({"feature": c, "label": LABEL.get(c, c), **r})
    if not rows:
        continue
    q = bh([r["p"] for r in rows])
    for r, qq in zip(rows, q):
        r["q"] = float(qq); r["verdict"] = verdict(r["auc"], qq, r["n_flag"])
    rows.sort(key=lambda r: (r["q"], -abs(r["auc"] - 0.5)))
    # Do these sounds also rate lower? (flagged vs others, same Type)
    rating = strat_test(df, flag, "score")
    theme_results[theme] = {"n": int(flag.sum()), "byType": Counter(df.loc[flag, "type"]), "tests": rows, "ratingAuc": rating,
                            "ids": sorted(flag_ids)}
OUT["themes"] = theme_results

# Does the strongest audio marker of a theme predict lower ratings among
# sounds nobody flagged? (Is the trait a problem wherever it shows up?)
spill = {}
for theme in ["high", "thin", "muddy", "noise", "clicks", "ugly"]:
    tr = theme_results.get(theme)
    if not tr:
        continue
    best = next((t for t in tr["tests"] if t["feature"].startswith("a_")), None)
    if not best:
        continue
    others = df[~df["id"].isin(tr["ids"])].copy()
    others = within_type_z(others, [best["feature"]])
    sign = 1 if best["auc"] >= 0.5 else -1
    x = sign * others[best["feature"]]
    rho, p = stats.spearmanr(x, others["score"], nan_policy="omit")
    hi = others[x > 1]; lo = others[x <= 1]
    spill[theme] = {"feature": best["feature"], "label": LABEL.get(best["feature"]), "rho": round(float(rho), 3), "p": float(p),
                    "goodHigh": round(float((hi["rating"] == "good").mean()), 3) if len(hi) else None, "nHigh": int(len(hi)),
                    "goodLow": round(float((lo["rating"] == "good").mean()), 3), "nLow": int(len(lo))}
OUT["spill"] = spill

# --------------------------------------------------------------- industrial
ind = {}
q = audio[audio["pass"] == "quality"]
for t, g in q.groupby("type"):
    row = {}
    for opt, h in g.groupby("option"):
        row[opt] = {c: round(float(h[c].mean()), 4) for c in ["a_hfShare", "a_b2000_4000", "a_b4000_8000", "a_b8000_12000", "a_peakiness", "a_b120_250", "a_b250_500", "a_flatness", "a_loudness", "a_crestDb"]}
    ind[t] = row
OUT["industrial"] = ind
qr = rated[rated["pass"] == "quality"]
OUT["industrialSettings"] = {opt: {c: round(float(h[c].mean()), 3) for c in ["drive", "crush", "ring", "ott", "tone_oct", "cutoff_oct"]} for opt, h in qr.groupby("option")}
OUT["industrialDistortion"] = {opt: Counter(h["distortion"]) for opt, h in qr.groupby("option")}

# --------------------------------------------------------------- row vs column distances
VEC = ["a_loudness", "a_crestDb", "a_centroid_oct", "a_hfShare", "a_flatness", "a_lateShare", "a_tailShare", "a_heldDbStd", "a_heldCentStd",
       "a_flux", "a_ringOut", "a_b20_120", "a_b120_250", "a_b250_500", "a_b500_1000", "a_b1000_2000", "a_b2000_4000", "a_b4000_8000",
       "a_b8000_12000", "a_width"]
for col in ["a_centroid", "a_rolloff"]:
    audio[col + "_oct"] = np.log2(audio[col].clip(lower=20))
spec_mat = None


def sound_vectors(frame):
    """Standardized audio description of each sound: the scalars above plus
    its long-term spectrum (dB, level removed), scaled over all sounds."""
    X = frame[VEC].fillna(0).to_numpy(float)
    S = np.array([spectra[i] for i in frame["id"]])
    S = np.nan_to_num(S - np.nanmax(S, axis=1, keepdims=True), nan=-80).clip(-80, 0)
    Z = np.hstack([X, S / 4])
    return Z


Zall = sound_vectors(audio)
mu, sd = Zall.mean(0), Zall.std(0) + 1e-9
vec = {i: (z - mu) / sd for i, z in zip(audio["id"], Zall)}

rows_cols = []
for (pid, t), g in audio.groupby(["pass", "type"]):
    opts = sorted(g["option"].unique()); seeds = sorted(g["seed"].unique())
    def d(a, b):
        return float(np.linalg.norm(vec[a] - vec[b]) / np.sqrt(len(vec[a])))
    ids = {(r.option, r.seed): r.id for r in g.itertuples()}
    row_d = [d(ids[(o1, s)], ids[(o2, s)]) for s in seeds for i, o1 in enumerate(opts) for o2 in opts[i + 1:] if (o1, s) in ids and (o2, s) in ids]
    col_d = [d(ids[(o, s1)], ids[(o, s2)]) for o in opts for i, s1 in enumerate(seeds) for s2 in seeds[i + 1:] if (o, s1) in ids and (o, s2) in ids]
    # Each option against the pass's plain option (neutral / still / balanced), same seed.
    base = {"character": "neutral", "motion": "still", "quality": "balanced"}[pid]
    per_opt = {o: round(float(np.mean([d(ids[(o, s)], ids[(base, s)]) for s in seeds if (o, s) in ids and (base, s) in ids])), 3) for o in opts}
    # Pairwise option distance matrix (mean over seeds).
    mat = [[round(float(np.mean([d(ids[(a, s)], ids[(b, s)]) for s in seeds if (a, s) in ids and (b, s) in ids])), 3) for b in opts] for a in opts]
    rows_cols.append({"pass": pid, "type": t, "group": GROUP[t], "rowDist": round(float(np.mean(row_d)), 3), "colDist": round(float(np.mean(col_d)), 3),
                      "ratio": round(float(np.mean(row_d) / np.mean(col_d)), 3), "perOption": per_opt, "options": opts, "matrix": mat})
OUT["rowsCols"] = rows_cols

# What each option changes in the settings, against the plain option, same seed.
changes = {}
for (pid, t), g in rated.groupby(["pass", "type"]):
    base = {"character": "neutral", "motion": "still", "quality": "balanced"}[pid]
    num = [c for c in SET_COLS if pd.api.types.is_numeric_dtype(rated[c])]
    std = rated.groupby("type")[num].std().loc[t].replace(0, np.nan)
    out = {}
    for opt, h in g.groupby("option"):
        if opt == base:
            continue
        diffs = []
        for s in h["seed"]:
            a = h[h["seed"] == s][num]; b = g[(g["option"] == base) & (g["seed"] == s)][num]
            if len(a) and len(b):
                diffs.append(((a.iloc[0] - b.iloc[0]) / std).fillna(0))
        if not diffs:
            continue
        m = pd.concat(diffs, axis=1).mean(axis=1)
        top = m.abs().sort_values(ascending=False).head(6)
        out[opt] = [{"label": LABEL.get(k, k), "key": k, "z": round(float(m[k]), 2)} for k in top.index if abs(m[k]) > 0.05]
    changes[f"{pid}:{t}"] = out
OUT["optionChanges"] = changes

# --------------------------------------------------------------- hiss: what causes it
def hiss_metrics(m):
    # Noise-like energy after the hit: share of energy after 120 ms, times
    # how noise-like that part is, and how much of it is high end.
    return {"late": m["lateShare"], "lateFlat": m["lateFlatness"], "lateHf": m["lateHfShare"], "tail": m["tailShare"],
            "hiss": (m["lateShare"] or 0) * (m["lateFlatness"] or 0) * 100, "loud": m["loudness"], "flat": m["flatness"]}


full_by_id = {}
with gzip.open(ORIGINAL, "rt") as f:
    for line in f:
        rec = json.loads(line); full_by_id[rec["id"]] = rec["renders"]
hiss = {}
for t in ["snare", "clap", "hat", "cymbal", "perc", "rim", "tom", "kick"]:
    ids = [i for i in full_by_id if i.split(":")[1] == t]
    agg = defaultdict(list)
    for i in ids:
        r = full_by_id[i]; base = hiss_metrics(r["full"])
        agg["full_hiss"].append(base["hiss"])
        agg["full_flat"].append(base["flat"])
        for name, m in r.items():
            if name in ("full", "dry", "noDrive"):
                continue
            hm = hiss_metrics(m)
            if base["hiss"] > 1e-6:
                agg[name].append(1 - hm["hiss"] / base["hiss"])
            if name == "noNoise" and base["loud"] is not None and hm["loud"] is not None:
                agg["noiseLoudShare"].append(base["loud"] - hm["loud"])
    hiss[t] = {k: {"mean": round(float(np.mean(v)), 3), "median": round(float(np.median(v)), 3), "n": len(v)} for k, v in agg.items()}
OUT["hiss"] = hiss

# Perc and rim: how noise-like each variant is.
variants = {}
for t in ["perc", "rim", "clap", "snare", "hat", "cymbal", "tom"]:
    ids = [i for i in full_by_id if i.split(":")[1] == t]
    variants[t] = ids
OUT["noiseByType"] = {t: {"flatness": round(float(np.median([full_by_id[i]["full"]["flatness"] for i in ids])), 4),
                          "lateFlatness": round(float(np.nanmedian([full_by_id[i]["full"]["lateFlatness"] or np.nan for i in ids])), 4),
                          "hiss": round(float(np.median([hiss_metrics(full_by_id[i]["full"])["hiss"] for i in ids])), 3)} for t, ids in variants.items()}

# --------------------------------------------------------------- seed columns
seedfx = []
import statsmodels.formula.api as smf
for t, g in rated[rated["pass"] == "character"].groupby("type"):
    if g["score"].nunique() < 2:
        seedfx.append({"type": t, "seedShare": None, "optionShare": None}); continue
    total = ((g["score"] - g["score"].mean()) ** 2).sum()
    ss_seed = (g.groupby("seed")["score"].transform("mean") - g["score"].mean()).pow(2).sum()
    ss_opt = (g.groupby("option")["score"].transform("mean") - g["score"].mean()).pow(2).sum()
    # Permutation p for the seed effect.
    obs = ss_seed; null = []
    for _ in range(2000):
        perm = g.assign(seed=rng.permutation(g["seed"].to_numpy()))
        null.append((perm.groupby("seed")["score"].transform("mean") - perm["score"].mean()).pow(2).sum())
    p_seed = (np.sum(np.array(null) >= obs) + 1) / 2001
    obs = ss_opt; null = []
    for _ in range(2000):
        perm = g.assign(option=rng.permutation(g["option"].to_numpy()))
        null.append((perm.groupby("option")["score"].transform("mean") - perm["score"].mean()).pow(2).sum())
    p_opt = (np.sum(np.array(null) >= obs) + 1) / 2001
    grid = g.pivot_table(index="option", columns="seed", values="score").round(2)
    seedfx.append({"type": t, "seedShare": round(float(ss_seed / total), 3), "optionShare": round(float(ss_opt / total), 3),
                   "pSeed": float(p_seed), "pOption": float(p_opt),
                   "grid": {"options": list(grid.index), "seeds": [int(s) for s in grid.columns], "values": grid.values.tolist()}})
OUT["seedEffects"] = seedfx

# What lead seed 2 and pluck seed 2 / bright share (settings that stay put across rows).
def column_profile(t, seed):
    g = rated[(rated["pass"] == "character") & (rated["type"] == t)]
    num = [c for c in SET_COLS if pd.api.types.is_numeric_dtype(g[c])]
    zz = within_type_z(rated[rated["type"] == t], num)
    zz = zz[(zz["pass"] == "character")]
    col = zz[zz["seed"] == seed][num].mean()
    top = col.abs().sort_values(ascending=False).head(8)
    return [{"label": LABEL.get(k, k), "key": k, "z": round(float(col[k]), 2)} for k in top.index]


OUT["columnProfiles"] = {f"{t}:{s}": column_profile(t, s) for t, s in [("lead", 2), ("pluck", 2), ("lead", 3)]}

# --------------------------------------------------------------- predictability
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier
from sklearn.tree import DecisionTreeClassifier, export_text
from sklearn.metrics import roc_auc_score, balanced_accuracy_score
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.inspection import permutation_importance

model_df = df.dropna(subset=["a_loudness"]).copy()
num_set = [c for c in SET_COLS if pd.api.types.is_numeric_dtype(model_df[c])]
model_z = within_type_z(model_df, AUDIO_COLS + num_set)
type_dummies = pd.get_dummies(model_df["type"], prefix="t").astype(float)
feature_sets = {
    "Type only": type_dummies,
    "Settings": pd.concat([type_dummies, model_z[num_set]], axis=1),
    "Audio": pd.concat([type_dummies, model_z[AUDIO_COLS].fillna(0)], axis=1),
    "Settings + audio": pd.concat([type_dummies, model_z[num_set], model_z[AUDIO_COLS].fillna(0)], axis=1),
}
groups = model_df["seed"].to_numpy()
targets = {"bad": (model_df["rating"] == "bad").astype(int).to_numpy(), "notGood": (model_df["rating"] != "good").astype(int).to_numpy()}


def cv_scores(X, y, make):
    pred = np.zeros(len(y))
    for s in np.unique(groups):
        tr, te = groups != s, groups == s
        m = make(); m.fit(X[tr], y[tr]); pred[te] = m.predict_proba(X[te])[:, 1]
    return pred


def boot_auc(y, p, n=1000):
    vals = []
    idx = np.arange(len(y))
    for _ in range(n):
        b = rng.choice(idx, len(idx))
        if y[b].min() == y[b].max():
            continue
        vals.append(roc_auc_score(y[b], p[b]))
    return [round(float(np.percentile(vals, 2.5)), 3), round(float(np.percentile(vals, 97.5)), 3)]


models = {
    "logistic": lambda: make_pipeline(StandardScaler(), LogisticRegression(C=0.1, class_weight="balanced", max_iter=3000)),
    "forest": lambda: RandomForestClassifier(n_estimators=400, min_samples_leaf=5, class_weight="balanced_subsample", random_state=0, n_jobs=-1),
}
pred_results = []
for tname, y in targets.items():
    for fname, X in feature_sets.items():
        for mname, make in models.items():
            p = cv_scores(X.to_numpy(float), y, make)
            auc = roc_auc_score(y, p)
            thr = np.quantile(p, 1 - y.mean())
            pred_results.append({"target": tname, "features": fname, "model": mname, "auc": round(float(auc), 3), "ci": boot_auc(y, p),
                                 "balancedAcc": round(float(balanced_accuracy_score(y, p >= thr)), 3), "base": round(float(y.mean()), 3)})
OUT["prediction"] = pred_results

# Importance (forest on settings + audio, notGood) and a readable tree.
X = feature_sets["Settings + audio"]; y = targets["notGood"]
forest = models["forest"](); forest.fit(X.to_numpy(float), y)
imp = permutation_importance(forest, X.to_numpy(float), y, n_repeats=10, random_state=0, scoring="roc_auc")
order = np.argsort(-imp.importances_mean)[:15]
OUT["importance"] = [{"key": X.columns[i], "label": LABEL.get(X.columns[i], X.columns[i]), "imp": round(float(imp.importances_mean[i]), 4)} for i in order]
# Direction of each top feature: not-good rate in its top vs bottom third (within Type).
dirs = []
for item in OUT["importance"][:10]:
    k = item["key"]
    if k.startswith("t_"):
        continue
    v = X[k]; hi = v >= v.quantile(2 / 3); lo = v <= v.quantile(1 / 3)
    dirs.append({**item, "notGoodHigh": round(float(y[hi.to_numpy()].mean()), 3), "notGoodLow": round(float(y[lo.to_numpy()].mean()), 3)})
OUT["importanceDirections"] = dirs
tree = DecisionTreeClassifier(max_depth=3, min_samples_leaf=25, class_weight="balanced", random_state=0)
Xa = pd.concat([model_z[AUDIO_COLS].fillna(0), model_z[num_set]], axis=1)
tree.fit(Xa, y)
OUT["tree"] = export_text(tree, feature_names=[LABEL.get(c, c) for c in Xa.columns], decimals=2)

# Per-group predictability (pitched / drums / fx).
grp = []
for gname in ["pitched", "drums", "fx"]:
    mask = (model_df["group"] == gname).to_numpy()
    yy = y[mask]
    if yy.sum() < 8:
        grp.append({"group": gname, "auc": None, "nNotGood": int(yy.sum()), "n": int(mask.sum())}); continue
    Xg = X.to_numpy(float)[mask]; gg = groups[mask]
    p = np.zeros(mask.sum())
    for s in np.unique(gg):
        tr, te = gg != s, gg == s
        m = models["logistic"](); m.fit(Xg[tr], yy[tr]); p[te] = m.predict_proba(Xg[te])[:, 1]
    grp.append({"group": gname, "auc": round(float(roc_auc_score(yy, p)), 3), "ci": boot_auc(yy, p), "nNotGood": int(yy.sum()), "n": int(mask.sum())})
OUT["predictionByGroup"] = grp

# --------------------------------------------------------------- vocabulary
vocab = defaultdict(list)
for i, (kind, themes, words) in SOUND.items():
    for w in words:
        vocab[w].append(i)
zfull = within_type_z(df, ["a_centroid_oct", "a_hfShare", "a_flatness", "a_b20_120", "a_b120_250", "a_heldDbStd", "a_flux", "a_peakiness", "a_crestDb", "a_ringOut", "a_loudness"])
voc = []
for w, ids in vocab.items():
    g = zfull[zfull["id"].isin(ids)]
    voc.append({"word": w, "n": len(ids), "ids": ids,
                "bright": round(float(g["a_centroid_oct"].mean()), 2), "noisy": round(float(g["a_flatness"].mean()), 2),
                "low": round(float((g["a_b20_120"] + g["a_b120_250"]).mean() / 2), 2), "moving": round(float((g["a_heldDbStd"] + g["a_flux"]).mean() / 2), 2),
                "punch": round(float(g["a_crestDb"].mean()), 2), "tonalHigh": round(float(g["a_peakiness"].mean()), 2),
                "types": Counter(i.split(":")[1] for i in ids)})
OUT["vocab"] = sorted(voc, key=lambda v: -v["n"])
OUT["names"] = [{"id": i, "text": rated.set_index("id").loc[i, "comment"]} for i, (k, _, _) in SOUND.items() if k == "name"]
great = zfull[zfull["tags"].apply(lambda ts: "great" in ts)]
rest = zfull[zfull["tags"].apply(lambda ts: "great" not in ts)]
OUT["great"] = [{"feature": c, "label": LABEL.get(c, c), **(strat_test(df, df["tags"].apply(lambda ts: "great" in ts).to_numpy(), c) or {})}
                for c in ["a_centroid_oct", "a_hfShare", "a_flatness", "a_b20_120", "a_b120_250", "a_heldDbStd", "a_flux", "a_peakiness", "a_crestDb",
                          "a_ringOut", "a_loudness", "a_wetLoudGain", "decay", "release", "unison_voices", "drive", "reverb"]]

# --------------------------------------------------------------- envelopes and spectra for charts
def mean_spec(ids):
    S = np.array([spectra[i] for i in ids if i in spectra])
    if S.ndim != 2 or len(S) == 0:
        return []
    S = S - np.nanmax(S, axis=1, keepdims=True)
    return [None if np.isnan(v) else round(float(v), 2) for v in np.nanmean(S, axis=0)]


OUT["specBands"] = [round(30 * (18000 / 30) ** ((i + 0.5) / 40)) for i in range(40)]
OUT["spectraIndustrial"] = {t: {o: mean_spec(audio[(audio["pass"] == "quality") & (audio["type"] == t) & (audio["option"] == o)]["id"]) for o in ["clean", "balanced", "industrial"]}
                           for t in ["lead", "pad", "bass", "pluck", "impact", "drone"]}
hi_ids = theme_results.get("high", {}).get("ids", [])
OUT["spectraHigh"] = {t: {"flagged": mean_spec([i for i in hi_ids if i.split(":")[1] == t]),
                          "others": mean_spec(df[(df["type"] == t) & ~df["id"].isin(hi_ids)]["id"])} for t in ["lead", "bass", "pluck", "pad"]}
OUT["scatter"] = df[["id", "type", "group", "rating", "a_hfShare", "a_centroid_oct", "a_flatness", "a_loudness", "a_peakiness", "a_lateShare", "a_lateFlatness"]].dropna().round(4).to_dict("records")
for r in OUT["scatter"]:
    r["harsh"] = r["id"] in set(hi_ids)

json.dump(OUT, open(os.path.join(HERE, "out.json"), "w"), default=lambda o: o if not isinstance(o, (np.integer, np.floating)) else o.item())
print("wrote out.json")

# --------------------------------------------------------------- extras
tg = rated["tags"]
both = int(tg.apply(lambda t: "harsh" in t and "thin" in t).sum())
OUT["harshThin"] = {"harsh": int(tg.apply(lambda t: "harsh" in t).sum()), "thin": int(tg.apply(lambda t: "thin" in t).sum()), "both": both}
# Ratings by Quality option per Type (does Industrial rate worse?).
OUT["qualityRatings"] = {t: {o: round(float(h["score"].mean()), 2) for o, h in g.groupby("option")} for t, g in rated[rated["pass"] == "quality"].groupby("type")}
OUT["qualityRatingsAll"] = {o: {"good": int((h["rating"] == "good").sum()), "ok": int((h["rating"] == "ok").sum()), "bad": int((h["rating"] == "bad").sum())} for o, h in rated[rated["pass"] == "quality"].groupby("option")}
# Click detector check: does the audio click count find the tagged ones?
cl = df.dropna(subset=["a_clicks"])
flag = cl["id"].isin(theme_results.get("clicks", {}).get("ids", []))
OUT["clickCheck"] = {"tagged": int(flag.sum()), "taggedWithClicks": int((cl.loc[flag, "a_clicks"] > 0).sum()),
                     "untaggedWithClicks": int((cl.loc[~flag, "a_clicks"] > 0).sum()), "untagged": int((~flag).sum()),
                     "byTypeUntagged": cl.loc[~flag & (cl["a_clicks"] > 0), "type"].value_counts().to_dict(),
                     "lfoShareTagged": round(float((cl.loc[flag, "n_lfo"] > 0).mean()), 3),
                     "lfoShareUntagged": round(float((cl.loc[~flag, "n_lfo"] > 0).mean()), 3)}
ri = rated.set_index("id")
OUT["field"] = [{"id": i, "type": i.split(":")[1], "rating": ri.loc[i, "rating"] if i in ri.index else None,
                 "tags": list(ri.loc[i, "tags"]) if i in ri.index else [], "comment": ri.loc[i, "comment"] if i in ri.index else ""}
                for i in sorted(audio["id"], key=lambda x: (x.split(":")[1], ["character", "motion", "quality"].index(x.split(":")[0]), x))]
COMPLAINED = [("motion", "drone"), ("quality", "drone"), ("quality", "snare"), ("character", "riser"), ("motion", "cymbal"), ("motion", "perc"),
              ("character", "downlifter"), ("character", "impact"), ("quality", "impact"), ("motion", "downlifter")]
OUT["complainedRows"] = [f"{a}:{b}" for a, b in COMPLAINED]
json.dump(OUT, open(os.path.join(HERE, "out.json"), "w"), default=lambda o: o if not isinstance(o, (np.integer, np.floating)) else o.item())
print("extras done")
