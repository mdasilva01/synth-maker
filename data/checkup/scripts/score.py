"""Scores rendered sound sets with a model trained on the check-up ratings.
Features: within-Type z-scores of the audio measures, using the ORIGINAL
rated set's per-Type mean and SD (so a darker 'after' sound reads as darker
than what was rated, not as average)."""
import gzip, json, sys, os, numpy as np, pandas as pd, warnings
warnings.filterwarnings("ignore")
HERE = os.path.dirname(os.path.abspath(__file__))
RENDERS = os.path.join(HERE, "..", "renders")
import data as D
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.metrics import roc_auc_score

AUD = [c for c in D.SCALARS if c not in ("centroid", "rolloff", "peakDb")] + ["centroid_oct", "rolloff_oct"]
FIVE = ["centroid_oct", "hfShare", "flatness", "lateHfShare", "ringOut"]

def load(path):
    rows = []
    for line in gzip.open(path, "rt"):
        rec = json.loads(line); full = rec["renders"]["full"]
        pid, typ, opt, seed = rec["id"].split(":")
        r = {"id": rec["id"], "pass": pid, "type": typ, "option": opt, "seed": int(seed), "variant": rec.get("variant")}
        r.update({k: full[k] for k in D.SCALARS})
        rows.append(r)
    df = pd.DataFrame(rows).drop_duplicates("id", keep="last")
    for c in ["centroid", "rolloff"]:
        df[c + "_oct"] = np.log2(df[c].astype(float).clip(lower=20))
    return df

orig = load(D.ORIGINAL)
ex, _ = D.load_export()
orig = orig.merge(ex[["id", "rating"]], on="id")
stats = {t: (g[AUD].astype(float).mean(), g[AUD].astype(float).std().replace(0, np.nan)) for t, g in orig.groupby("type")}
types = sorted(orig["type"].unique())

def X_of(df, cols):
    z = df[cols].astype(float).copy()
    for t in types:
        m = df["type"] == t
        mu, sd = stats[t]
        z.loc[m] = ((z.loc[m] - mu[cols]) / sd[cols]).values
    z = z.fillna(0).clip(-6, 6)
    dummies = pd.DataFrame({f"t_{t}": (df["type"] == t).astype(float) for t in types}, index=df.index)
    return pd.concat([dummies, z], axis=1).to_numpy(float)

y = (orig["rating"] != "good").astype(int).to_numpy()
make = lambda: make_pipeline(StandardScaler(), LogisticRegression(C=0.1, class_weight="balanced", max_iter=5000))
models = {}
for name, cols in {"audio": AUD, "five": FIVE}.items():
    X = X_of(orig, cols)
    cv = np.zeros(len(y))
    for s in orig["seed"].unique():
        tr, te = orig["seed"].to_numpy() != s, orig["seed"].to_numpy() == s
        m = make().fit(X[tr], y[tr]); cv[te] = m.predict_proba(X[te])[:, 1]
    orig[f"p_{name}"] = cv
    models[name] = (cols, make().fit(X, y))
    print(f"{name}: seed-grouped CV AUC {roc_auc_score(y, cv):.3f}")

def score(df):
    df = df[df["type"].isin(types)].copy()
    for name, (cols, m) in models.items():
        df[f"p_{name}"] = m.predict_proba(X_of(df, cols))[:, 1]
    return df

if __name__ == "__main__":
    sets = {"original (rated)": orig}
    for name in sys.argv[1:]:
        path = os.path.join(RENDERS, name + ".jsonl.gz")
        if os.path.exists(path):
            sets[name] = score(load(path))
    for name, df in sets.items():
        print(f"\n{name}: n={len(df)}  mean P(not good) audio={df.p_audio.mean():.3f} five={df.p_five.mean():.3f}  "
              f"share>0.5={np.mean(df.p_audio > 0.5):.2f}  hfShare={df.hfShare.mean():.3f} centroid_oct={df.centroid_oct.mean():.2f} "
              f"clicks={df.clicks.mean():.2f} flat={df.flatness.mean():.3f}")
    if len(sets) > 1:
        keys = list(sets)
        tab = pd.DataFrame({k: v.groupby("type")["p_audio"].mean() for k, v in sets.items()}).round(3)
        print("\nmean P(not good) by Type (audio model)\n", tab.to_string())
        tab = pd.DataFrame({k: v.groupby("pass")["p_audio"].mean() for k, v in sets.items()}).round(3)
        print("\nby pass\n", tab.to_string())
        tab = pd.DataFrame({k: v[v["pass"] != "motion"].groupby("option")["p_audio"].mean() for k, v in sets.items()}).round(3)
        print("\nby option (character+quality passes)\n", tab.to_string())
        pd.concat([v.assign(set=k) for k, v in sets.items()]).to_pickle(os.path.join(HERE, "scored.pkl"))
