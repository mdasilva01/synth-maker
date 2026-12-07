"""Writes src/lib/tasteModel.json: the rating model (score.py's five-measure
model) as numbers the app's taste judge (src/lib/judges.js) reads, plus a few
sounds with the model's own answer, which src/lib/judges.test.js checks."""
import json, os, numpy as np
import score as S

cols, model = S.models["five"]
scaler, logit = model.named_steps["standardscaler"], model.named_steps["logisticregression"]
out = {
    "about": "Chance a sound is not Good, from the sound check-up's 1,195 ratings (data/checkup). Five audio measures, each read against the rated sounds of its Type.",
    "measures": cols,
    "types": S.types,
    "typeStats": {t: {c: [round(float(S.stats[t][0][c]), 6), round(float(S.stats[t][1][c]), 6)] for c in cols} for t in S.types},
    "center": [round(float(v), 8) for v in scaler.mean_],
    "scale": [round(float(v), 8) for v in scaler.scale_],
    "weights": [round(float(v), 8) for v in logit.coef_[0]],
    "bias": round(float(logit.intercept_[0]), 8),
}
# Checks: a few rendered sounds and the model's answer for each.
after = S.score(S.load(os.path.join(S.RENDERS, "after-fixes.jsonl.gz")))
rows = after.groupby("type").head(1).head(8)
out["checks"] = [{"type": r.type, "measures": {c: (None if r[c] != r[c] else float(r[c])) for c in ["centroid", "hfShare", "flatness", "lateHfShare", "ringOut"]},
                  "notGood": round(float(r.p_five), 6)} for _, r in rows.iterrows()]
path = os.path.join(S.HERE, "..", "..", "..", "src", "lib", "tasteModel.json")
json.dump(out, open(path, "w"), indent=1)
print("wrote", os.path.normpath(path), len(json.dumps(out)), "bytes")
