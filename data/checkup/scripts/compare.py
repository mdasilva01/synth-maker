import os, pandas as pd, numpy as np, warnings, sys
BEFORE = sys.argv[1] if len(sys.argv) > 1 else "before-fixes"
AFTER = sys.argv[2] if len(sys.argv) > 2 else "after-fixes"
from scipy.stats import wilcoxon
warnings.filterwarnings("ignore")
d = pd.read_pickle(os.path.join(os.path.dirname(os.path.abspath(__file__)), "scored.pkl"))
b = d[d.set == BEFORE].set_index("id"); a = d[d.set == AFTER].set_index("id")
ids = b.index.intersection(a.index)
b, a = b.loc[ids], a.loc[ids]
def paired(label, mask, col):
    x, y = b.loc[mask, col].astype(float), a.loc[mask, col].astype(float)
    ok = x.notna() & y.notna(); x, y = x[ok], y[ok]
    p = wilcoxon(x, y).pvalue if len(x) > 5 and (x != y).any() else float("nan")
    print(f"  {label:42} {col:13} n={len(x):4}  before {x.mean():8.3f}  after {y.mean():8.3f}  better/worse {int((y<x).sum())}/{int((y>x).sum())}  p={p:.2g}")
T = lambda *ts: b["type"].isin(ts)
P = lambda p: b["pass"] == p
O = lambda o: b["option"] == o
print("MODEL: P(not good)")
paired("all scored sounds", b.index == b.index, "p_audio")
paired("all scored sounds", b.index == b.index, "p_five")
for g, ts in {"pitched": ["lead","pad","bass","pluck"], "drums": ["kick","snare","clap","hat","cymbal","perc"], "fx": ["riser","downlifter","impact","zap","drone"]}.items():
    paired(g, T(*ts), "p_audio")
for t in sorted(b["type"].unique()):
    paired(t, T(t), "p_audio")
for o in ["industrial", "bright", "metallic", "gritty", "buzzy", "balanced", "neutral"]:
    paired(f"option {o} (char/quality passes)", O(o) & ~P("motion"), "p_audio")
print("\nHIGH END (lead, pluck, bass, pad)")
for t in ["lead", "pluck", "bass", "pad"]:
    paired(t, T(t), "hfShare"); paired(t, T(t), "centroid_oct")
paired("lead+pluck body 120-500 Hz", T("lead","pluck"), "b250_500")
print("\nINDUSTRIAL")
for t in ["lead","pluck","bass","pad","kick","hat","clap","impact"]:
    paired(f"industrial {t}", O("industrial") & T(t), "hfShare")
print("\nCLAP HISS")
paired("clap", T("clap"), "lateFlatness"); paired("clap", T("clap"), "tailShare"); paired("clap", T("clap"), "flatness")
print("\nCLICKS (motion pass)")
for o in ["pulse","wobble","chaotic","subtle","vibrato"]:
    paired(f"motion {o}", P("motion") & O(o), "clickMax")
paired("motion FX (riser,downlifter,drone)", P("motion") & T("riser","downlifter","drone"), "clickMax")
paired("motion pitched", P("motion") & T("lead","pad","bass","pluck"), "clickMax")
print("\nCLICKS, robust (median clickMax, share with 5+ clicks)")
for lab, msk in [("pulse", P("motion") & O("pulse")), ("wobble", P("motion") & O("wobble")), ("chaotic", P("motion") & O("chaotic")),
                 ("FX motion (riser,downlifter,drone)", P("motion") & T("riser","downlifter","drone") & ~O("still")), ("pitched motion", P("motion") & T("lead","pad","bass","pluck") & ~O("still"))]:
    print(f"  {lab:36} median {b.loc[msk,'clickMax'].median():7.1f} -> {a.loc[msk,'clickMax'].median():7.1f}   5+ clicks {np.mean(b.loc[msk,'clicks']>=5):.2f} -> {np.mean(a.loc[msk,'clicks']>=5):.2f}")
print("\nPERC (shaker -> bongo)")
print("  before variants", b.loc[T("perc"), "variant"].value_counts().to_dict()); print("  after variants", a.loc[T("perc"), "variant"].value_counts().to_dict())
paired("perc", T("perc"), "flatness"); paired("perc", T("perc"), "hfShare")
print("\nCRASH HIT"); ch = T("impact") & (b["variant"] == "crash hit")
paired("impact crash hit", ch, "hfShare"); paired("impact crash hit", ch, "p_audio")
print("\nDRONE MOTION: distance of each Motion row from Still (same seed)")
feats = ["heldDbStd", "heldCentStd", "flux", "centroid_oct", "hfShare"]
ref = b[(b["pass"] == "motion") & (b["type"] == "drone")][feats]
for name, df in [("before", b), ("after", a)]:
    m = df[(df["pass"] == "motion") & (df["type"] == "drone")].copy()
    z = (m[feats] - ref.mean()) / ref.std()
    m[feats] = z
    still = m[m.option == "still"].set_index("seed")[feats]
    out = {}
    for o, g in m[m.option != "still"].groupby("option"):
        g = g.set_index("seed")[feats]
        out[o] = round(float(np.sqrt(((g - still.loc[g.index]) ** 2).sum(1)).mean()), 2)
    print(" ", name, out)
