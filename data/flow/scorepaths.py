"""Adds the judge's score to every point of a run's paths.json, row by row
(one Chaos roll each): P(word), or for a combo ("dark + wobble"),
P(character) x P(motion). listen.mjs carries them to the page.
  python data/flow/scorepaths.py <run> [<run> ...]
"""
import json, sys, numpy as np, torch
from model import Judge
OUT = "data/flow/out/"
meta = json.load(open(OUT + "meta.json")); D, AXES = meta["dims"], meta["labelAxes"]
options = {a: sorted({l[i] for l in meta["labels"]}) for i, a in enumerate(AXES)}
judge = Judge(D, [len(options[a]) for a in AXES]); judge.load_state_dict(torch.load(OUT + "judge.pt", map_location="cpu")); judge.eval()
for run in sys.argv[1:]:
    f = f"{OUT}runs/{run}/paths.json"; data = json.load(open(f))
    for p in data["paths"]:
        stops = list(p["points"]); x = torch.tensor(np.clip(np.array([p["points"][t] for t in stops], dtype=np.float32), -1, 1))
        with torch.no_grad(): o = [torch.softmax(h, 1).numpy() for h in judge(x)]
        words = [("character", w) if w in options["character"] else ("motion", w) for w in p["word"].split(" + ")] if " + " in p["word"] else [(p["axis"], p["word"])]
        s = np.prod([o[AXES.index(a)][:, options[a].index(w)] for a, w in words], axis=0)
        p["scores"] = {t: round(float(v), 3) for t, v in zip(stops, s)}
    json.dump(data, open(f, "w")); print(run, "scored", len(data["paths"]))
