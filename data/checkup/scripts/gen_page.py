import json, os
H = os.path.dirname(os.path.abspath(__file__))
o = json.load(open(os.path.join(H, "out.json")))
w = json.load(open(os.path.join(H, "within.json")))
data = {
    "field": o["field"],
    "themes": {k: {"tests": v["tests"]} for k, v in o["themes"].items()},
    "specBands": o["specBands"], "spectraHigh": o["spectraHigh"], "spectraIndustrial": o["spectraIndustrial"],
    "rowsCols": o["rowsCols"], "complainedRows": o["complainedRows"], "hiss": o["hiss"], "seedEffects": o["seedEffects"],
    "vocab": [{k: v[k] for k in ("word", "n", "bright", "noisy")} for v in o["vocab"]],
    "names": [n["text"] for n in o["names"]],
    "pred": [{"features": name, **w["within"][f"{name}|logistic"]} for name in ["Settings", "Audio", "Settings + audio", "5 audio measures"]],
}
for t in data["themes"].values():
    for x in t["tests"]:
        x.pop("types", None)
html = open(os.path.join(H, "page_head.html")).read() + open(os.path.join(H, "body.html")).read()
blob = json.dumps(data, separators=(",", ":")).replace("</", "<\\/")
html += f'<script type="application/json" id="data">{blob}</script>\n<script>\n{open(os.path.join(H, "page.js")).read()}\n</script>\n</body>\n</html>\n'
docs = os.path.join(H, "..", "..", "..", "docs", "checkup")
os.makedirs(docs, exist_ok=True)
out = os.path.join(docs, "findings.html")
open(out, "w").write(html)
print(out, len(html))
