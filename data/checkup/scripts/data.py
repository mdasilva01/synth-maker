"""Loads the check-up export and the render measurements into tables."""
import gzip, json, math, os
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
EXPORT = os.path.join(ROOT, "ratings.json.gz")
ORIGINAL = os.path.join(ROOT, "renders", "original.jsonl.gz")

PITCHED = ["lead", "pad", "bass", "pluck"]
DRUMS = ["kick", "snare", "clap", "hat", "cymbal", "tom", "rim", "perc"]
FX = ["riser", "downlifter", "impact", "zap", "drone"]
GROUP = {**{t: "pitched" for t in PITCHED}, **{t: "drums" for t in DRUMS}, **{t: "fx" for t in FX}}
SCORE = {"good": 2, "ok": 1, "bad": 0}


def lg(x):
    return math.log2(max(float(x), 1.0))


def settings_features(p, picks):
    oscs = [o for o in p["oscillators"] if o.get("enabled")]
    gains = sum(o["gain"] for o in oscs) or 1
    f = {
        "n_osc": len(oscs),
        "unison_voices": sum(o["unison"] for o in oscs),
        "max_unison_spread": max([o["unisonSpread"] if o["unison"] > 1 else 0 for o in oscs], default=0),
        "detune_abs": np.mean([abs(o["detune"]) for o in oscs]) if oscs else 0,
        "osc_octave_w": sum(o["octave"] * o["gain"] for o in oscs) / gains,
        "osc_octave_max": max([o["octave"] for o in oscs], default=0),
        "any_sync": int(any(o["mod"] == "sync" for o in oscs)),
        "any_fm": int(any(o["mod"] == "fm" for o in oscs)),
        "fm_index_max": max([o["fmIndex"] for o in oscs if o["mod"] == "fm"], default=0),
        "sync_ratio_max": max([o["syncRatio"] for o in oscs if o["mod"] == "sync"], default=0),
    }
    for w in ["sine", "triangle", "saw", "square", "draw", "table"]:
        f[f"share_{w}"] = sum(o["gain"] for o in oscs if o["type"] == w) / gains
    e = p["envelope"]
    f.update({"attack": e["attack"], "decay": e["decay"], "sustain": e["sustain"], "release": e["release"]})
    f["voice_mode"] = p["voice"]["mode"]
    f["note_length"] = p["voice"]["length"]
    fl = p["filter"]
    f.update({
        "filter_on": int(fl["enabled"]), "filter_type": fl["type"] if fl["enabled"] else "off",
        "cutoff_oct": lg(fl["cutoff"]) if fl["enabled"] else lg(20000), "resonance": fl["resonance"] if fl["enabled"] else 0,
        "keytrack": fl["keytrack"], "filter_drive": fl["drive"],
        "filter2_on": int(fl["filter2"]["enabled"]),
    })
    n = p["noise"]
    f.update({"noise_level": n["level"] if n["enabled"] else 0, "noise_color_oct": lg(n["color"]) if n["enabled"] else 0,
              "noise_res": n["resonance"] if n["enabled"] else 0, "noise_decay": n["decay"] if n["enabled"] else 0,
              "noise_type": n["filterType"] if n["enabled"] else "off"})
    ob = p["object"]
    f.update({"object_level": ob["level"] if ob["enabled"] else 0, "object_material": ob["material"] if ob["enabled"] else "off"})
    m = p["modulation"]
    routes = [r for r in m["routes"] if r.get("enabled", True)]
    lfos = [x for x in m["modulators"] if x["kind"] == "lfo" and x.get("enabled", True)]
    f.update({
        "n_lfo": len(lfos), "n_routes": len(routes),
        "route_pitch": sum(abs(r["amount"]) for r in routes if "pitch" in r["target"] or r["target"].endswith(".semi")),
        "route_filter": sum(abs(r["amount"]) for r in routes if r["target"] in ("filter", "filter2")),
        "route_filter_hz": math.log2(1 + sum(abs(r["amount"]) for r in routes if r["target"] == "filterHz")),
        "route_amp": sum(abs(r["amount"]) for r in routes if r["target"] == "amp" and r["source"] != "velocity"),
        "lfo_rate_max": max([x.get("rate", 0) or 0 for x in lfos], default=0),
        "n_via": sum(1 for r in routes if r.get("via")),
    })
    fx = p["effects"]
    f.update({
        "drive": fx["drive"]["amount"] if fx["drive"]["enabled"] else 0, "distortion": fx["drive"]["type"] if fx["drive"]["enabled"] else "off",
        "tone_oct": lg(fx["tone"]["cutoff"]), "tone_res": fx["tone"]["resonance"],
        "crush": fx["bitcrush"]["amount"] if fx["bitcrush"]["enabled"] else 0, "crush_bits": fx["bitcrush"]["bits"] if fx["bitcrush"]["enabled"] else 16,
        "ring": fx["ringMod"]["mix"] if fx["ringMod"]["enabled"] else 0,
        "chorus": fx["chorus"]["mix"] if fx["chorus"]["enabled"] else 0,
        "delay": fx["delay"]["mix"] if fx["delay"]["enabled"] else 0, "delay_fb": fx["delay"]["feedback"] if fx["delay"]["enabled"] else 0,
        "reverb": fx["reverb"]["mix"] if fx["reverb"]["enabled"] else 0, "reverb_decay": fx["reverb"]["decay"] if fx["reverb"]["enabled"] else 0,
        "ott": fx["ott"]["depth"] if fx["ott"]["enabled"] else 0,
    })
    f.update({"density": picks.get("density"), "spread": int(bool(picks.get("spread"))), "wide_pan": int(bool(picks.get("widePan"))), "variant": picks.get("variant")})
    return f


def load_export():
    d = json.load(gzip.open(EXPORT, "rt"))
    rows = []
    for s in d["sounds"]:
        r = {k: s[k] for k in ["id", "pass", "type", "option", "seed", "rating"]}
        r["group"] = GROUP[s["type"]]
        r["score"] = SCORE[s["rating"]]
        r["tags"] = s["tags"]
        r["comment"] = " / ".join(c["text"] for c in s["comments"])
        r.update(settings_features(s["patch"], s["picks"]))
        rows.append(r)
    return pd.DataFrame(rows), d["comments"]


SCALARS = ["loudness", "peakDb", "crestDb", "width", "centroid", "rolloff", "flatness", "hfFlatness", "hfShare", "peakiness",
           "b20_120", "b120_250", "b250_500", "b500_1000", "b1000_2000", "b2000_4000", "b4000_8000", "b8000_12000", "b12000_22050",
           "tailShare", "tailFlatness", "lateShare", "lateFlatness", "lateHfShare", "earlyFlatness", "heldDbStd", "heldCentStd",
           "flux", "attack", "ringOut", "clicks", "clickMax"]


def load_renders():
    """One row per sound (all check-up sounds rendered), audio measures of the
    full render with an `a_` prefix, plus spectra/envelopes and ablations."""
    rows, spectra, envs, ablate = [], {}, {}, []
    with gzip.open(ORIGINAL, "rt") as f:
        for line in f:
            rec = json.loads(line)
            pid, typ, opt, seed = rec["id"].split(":")
            full = rec["renders"]["full"]
            r = {"id": rec["id"], "pass": pid, "type": typ, "option": opt, "seed": int(seed), "group": GROUP[typ]}
            r.update({f"a_{k}": full[k] for k in SCALARS})
            dry = rec["renders"].get("dry")
            r["a_wetLoudGain"] = (full["loudness"] - dry["loudness"]) if dry and full["loudness"] is not None and dry["loudness"] is not None else 0.0
            r["a_wetTailGain"] = (full["ringOut"] - dry["ringOut"]) if dry else 0.0
            rows.append(r)
            spec = np.array([v if v is not None and v > -150 else np.nan for v in full["spectrum"]], dtype=float)
            spectra[rec["id"]] = spec
            envs[rec["id"]] = full["env"]
            for name, m in rec["renders"].items():
                if name == "full":
                    continue
                a = {"id": rec["id"], "type": typ, "variant": name}
                a.update({k: m[k] for k in SCALARS})
                ablate.append(a)
    df = pd.DataFrame(rows).drop_duplicates("id", keep="last")
    return df, spectra, envs, pd.DataFrame(ablate)
