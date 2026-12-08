# Builds docs/checkup/models.html from ../round2/models.json (six core
# measures) and models-all.json (all 18), both written by models.py.

import html, json, os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
CORE = json.load(open(os.path.join(ROOT, "round2", "models.json")))
ALL = json.load(open(os.path.join(ROOT, "round2", "models-all.json")))
OUT = os.path.join(ROOT, "..", "..", "docs", "checkup", "models.html")

NAMES = ["chance", "old judge", "round 1 only", "round 2 only", "both", "both + variant", "round 1 only + categories", "both, centred on categories", "both, categories adjust weights", "both + categories"]
ABOUT = {
    "chance": "random scores",
    "old judge": "the app's taste judge, unchanged (never saw round 2; trained on all of round 1; can't score tom or rim, so those rows are left out for it)",
    "round 1 only": "new score, cutoffs learned from round 1's outright ratings",
    "round 2 only": "new score, learned from the order within round 2's rows",
    "both": "new score from both rounds",
    "both + variant": "both, plus the randomizer's variant as an input",
    "round 1 only + categories": "round 1 only, judged against its categories and with weights adjusted per option",
    "both, centred on categories": "both, each sound judged against what its Character, Motion and Quality usually sound like (the round 3 judge)",
    "both, categories adjust weights": "both, with each option allowed to change what's rewarded (Industrial minding roughness less)",
    "both + categories": "both, centred and adjusted",
}
WORDS = {
    "roughness": "rougher", "crestDb": "spikier (higher crest)", "centroid": "brighter", "b2000_4000": "more 2–4 kHz",
    "b1000_2000": "more 1–2 kHz", "b120_250": "more body (120–250 Hz)", "b20_120": "more sub", "flux": "more spectral change",
    "heldCentStd": "more brightness movement", "tailShare": "more tail", "ringOut": "longer ring-out", "hfShare": "more above 4 kHz",
    "flatness": "noisier", "lateHfShare": "more late high end", "loudness": "louder", "width": "wider", "clicks": "more clicks", "attack": "slower attack",
}
LABELS = ["Bad", "OK", "Good"]


def pct(x):
    return "–" if x is None else f"{100 * x:.0f}%"


def ci(s, k):
    lo, hi = s["ci"][k]
    return f'<span class="mute small"> {100 * lo:.0f}–{100 * hi:.0f}</span>'


def heat_table(matrix, row_labels, col_labels, corner=""):
    # Colour by share of the row: where your Bad / OK / Good sounds landed.
    body = []
    for label, row in zip(row_labels, matrix):
        total = sum(row) or 1
        cells = "".join(
            f'<td style="background:rgba(110,164,212,{0.08 + 0.8 * v / total:.2f})"><b>{v:.0f}</b><span>{100 * v / total:.0f}%</span></td>' for v in row
        )
        body.append(f"<tr><th>{label}</th>{cells}</tr>")
    head = "".join(f"<th>{c}</th>" for c in col_labels)
    return f'<table class="cm"><thead><tr><th class="corner">{corner}</th>{head}</tr></thead><tbody>{"".join(body)}</tbody></table>'


def scoreboard(R, note):
    rows = []
    for n in NAMES:
        m = R["models"][n]
        s = m["round2"]["summary"]
        f = m["round1"]["flagged"]
        caught = f"{f[0][0]:.0f} of {sum(f[0]):.0f}"
        rows.append(
            f'<tr><th>{n}<div class="mute small">{ABOUT[n]}</div></th>'
            f'<td class="num">{pct(s["top_not_bad"])}{ci(s, "top_not_bad")}</td><td class="num">{pct(s["top_good"])}{ci(s, "top_good")}</td>'
            f'<td class="num">{pct(s["bottom_bad"])}{ci(s, "bottom_bad")}</td><td class="num">{pct(s["pairs_right"])}{ci(s, "pairs_right")}</td>'
            f'<td class="num">{m["round1"]["auc_passable"]:.2f}</td><td class="num">{caught}</td></tr>'
        )
    ch = R["models"]["chance"]["round2"]["summary"]
    return f"""
<p class="small mute">{note}</p>
<div class="scroll"><table class="find board"><thead><tr><th>Model</th>
<th>Its best isn't your Bad<div class="mute small">chance {pct(ch['chance_top_not_bad'])}</div></th>
<th>Its best is your Good<div class="mute small">chance {pct(ch['chance_top_good'])}</div></th>
<th>Its worst is your Bad<div class="mute small">chance {pct(ch['chance_bottom_bad'])}</div></th>
<th>Your Good above your Bad<div class="mute small">chance 50%</div></th>
<th>Round 1 AUC, passable vs Bad<div class="mute small">chance 0.50</div></th>
<th>Round 1 Bads caught, flagging the lowest 5%<div class="mute small">chance ≈ 3</div></th>
</tr></thead><tbody>{''.join(rows)}</tbody></table></div>"""


def misses_block(R, n):
    out = []
    for kind, label in [("best was your Bad", "Its best was your Bad"), ("worst was your Good", "Its worst was your Good")]:
        k = R["models"][n]["round2"]["misses"].get(kind)
        if not k:
            continue
        sign = "than your Good" if kind == "best was your Bad" else "than your Bad"
        diffs = "; ".join(
            f'{WORDS.get(f, f) if d > 0 else "less " + WORDS.get(f, f).replace("more ", "").replace("rougher", "rough").replace("brighter", "bright").replace("louder", "loud").replace("wider", "wide").replace("noisier", "noisy").replace("spikier (higher crest)", "spiky").replace("longer ring-out", "ring-out").replace("slower attack", "attack time")} ({d:+.2f})'
            for f, d in k["differences"][:4] if abs(d) >= 0.1
        )
        groups = ", ".join(f"{g} {c}" for g, c in sorted(k["by_group"].items(), key=lambda kv: -kv[1]))
        types = ", ".join(f"{t} {c}" for t, c in list(k["by_type"].items())[:6])
        tags = ", ".join(f"{t} {c}" for t, c in k["tags"].items()) or "none"
        out.append(
            f'<div class="miss"><h4>{label} <span class="mute">· {k["n"]} rows</span></h4>'
            f'<p>The sound it put there was {diffs or "much like the right one"} {sign} (Type SDs).</p>'
            f'<p class="small"><span class="mute">By group:</span> {groups} · <span class="mute">most:</span> {types}</p>'
            f'<p class="small"><span class="mute">From passes where one column decides:</span> {pct(k["one_column_share"])} · <span class="mute">tags:</span> {html.escape(tags)}</p></div>'
        )
    return "".join(out)


def per_type_table(R):
    types = sorted({t for n in NAMES for t in R["models"][n]["round2"]["per_type"]}, key=lambda t: ["lead", "pad", "bass", "pluck", "kick", "snare", "clap", "hat", "cymbal", "tom", "rim", "perc", "riser", "downlifter", "impact", "zap", "drone"].index(t))
    types = [t for t in types if t != "impact"]
    head = "".join(f"<th>{n}</th>" for n in NAMES[1:])
    body = []
    for t in types:
        chance = R["models"]["chance"]["round2"]["per_type"][t]
        cells = []
        for n in NAMES[1:]:
            p = R["models"][n]["round2"]["per_type"].get(t)
            if not p:
                cells.append('<td class="num mute">not rated</td>')
                continue
            good = p["pairs_right"]
            colour = f"rgba(143,220,138,{max(0, good - 0.5) * 1.6:.2f})" if good >= 0.5 else f"rgba(226,104,58,{(0.5 - good) * 1.6:.2f})"
            cells.append(f'<td class="num" style="background:{colour}">{pct(good)}<span class="mute small"> · {pct(p["top_not_bad"])}</span></td>')
        body.append(f'<tr><th>{t} <span class="mute small">{chance["rows"]} rows</span></th>{"".join(cells)}</tr>')
    return f'<div class="scroll"><table class="find"><thead><tr><th>Type</th>{head}</tr></thead><tbody>{"".join(body)}</tbody></table></div>'


def weights_table(R, n):
    w = R["final"][n]
    feats = R["features"]
    head = "<th>All</th>" + "".join(f"<th>{g}</th>" for g in w["groups"])
    body = []
    for f in sorted(feats, key=lambda f: -abs(w["shared"][f])):
        cells = [w["shared"][f]] + [w["groups"][g][f] for g in w["groups"]]
        body.append(f'<tr><th>{html.escape(WORDS.get(f, f))}</th>' + "".join(
            f'<td class="num" style="color:{"var(--good)" if v > 0 else "var(--bad)"}">{v:+.2f}</td>' for v in cells) + "</tr>")
    return f'<table class="find"><thead><tr><th>Measure (positive: better)</th>{head}</tr></thead><tbody>{"".join(body)}</tbody></table>'


parts = []
best = CORE["models"]["round 1 only"]["round2"]["summary"]
old = CORE["models"]["old judge"]["round2"]["summary"]
parts.append(f"""
<section class="band"><div class="wrap">
<p class="mute small">Foliage · sound check-up · rating models · December 2026</p>
<h1>How well do the models rate your sounds?</h1>
<p>Each model gives every sound a score. Round 2 asks whether, in each row, the model's order matches yours (you rated on a quota, so only the order counts). Round 1, rated outright, asks whether it can tell passable from Bad. Every number for a new model is on sounds it didn't train on.</p>
<div class="figs">
<div><b>{pct(old['top_not_bad'])}</b><span>of rows, the old judge's best pick isn't your Bad (chance {pct(old['chance_top_not_bad'])})</span></div>
<div><b>{pct(old['pairs_right'])}</b><span>the old judge puts your Good above your Bad</span></div>
<div><b>{pct(best['pairs_right'])}</b><span>the best new model (round 1 only) does</span></div>
<div><b>{CORE['counts']['round1'] + CORE['counts']['round2']:,}</b><span>rated sounds, both rounds</span></div>
</div>
<nav class="nav"><a href="#short">In short</a><a href="#board">Scoreboard</a><a href="#confusion">Confusion</a><a href="#misses">Misses</a><a href="#types">By Type</a><a href="#round1">Round 1</a><a href="#weights">Weights</a><a href="#method">Method</a></nav>
</div></section>

<section class="band alt" id="short"><div class="wrap"><h2>In short</h2><ol>
<li><b>The old judge holds up on round 2,</b> which it never saw: its best pick in a row is your Bad only {pct(1 - old['top_not_bad'])} of the time (chance {pct(1 - old['chance_top_not_bad'])}), and it puts your Good above your Bad {pct(old['pairs_right'])} of the time. So it's a fair filter: it rarely crowns the worst sound, but it often can't tell Good from OK.</li>
<li><b>The new models are about as good, not clearly better.</b> The best (round 1 only, six measures) reaches {pct(best['pairs_right'])} and avoids your Bad as its best pick {pct(best['top_not_bad'])} of the time, but its interval overlaps the old judge's. Training on round 2's order adds nothing yet: round 2 rows are few and, in many passes, one column wins every row.</li>
<li><b>All of them catch the worst better than they find the best.</b> "Its best isn't your Bad" is well above chance; "its best is your Good" barely is. A model can rule out bad sounds; it can't yet pick your favourite.</li>
<li><b>Misses are mostly drums.</b> When a model's best was your Bad, the sound was usually smoother, fuller and darker than your Good, which is what the models reward; those Bads lost on something else (their variant, a click, a level). Drums need their own reasons, and only a few distinct drum sounds were rated.</li>
<li><b>Round 1 can't set a passable line well.</b> With 80% Good and 59 Bad, flagging the lowest 5% catches at most 9 Bads; the cutoffs call almost every sound passable.</li>
<li><b>Next:</b> to do better than a filter, the model needs more varied ratings (fewer repeats of one column, more drums), or the by-ear test: rank fresh rolls and rate the top and bottom blind.</li>
</ol></div></section>
""")

parts.append('<section class="band" id="board"><div class="wrap"><h2>Scoreboard</h2>')
parts.append(scoreboard(CORE, "Six core measures (roughness, crest, brightness, 2–4 kHz, body, spectral change). Round 2 columns: share of rows, with a 90% interval from resampling whole passes of a Type. These measures were chosen from round 2's analysis, so round 2 flatters them a little; the clean comparison is below."))
parts.append("<h3>All 18 measures</h3>")
parts.append(scoreboard(ALL, "The same models on all 18 measures, chosen before looking (the old judge and chance are unchanged)."))
parts.append("</div></section>")

parts.append('<section class="band alt" id="confusion"><div class="wrap"><h2>Confusion</h2><p>Left: where your Good, OK and Bad sounds land in the model\'s order (1 = its best). Right: the model labels each row on your own quota (its top as Good, its bottom as Bad) against your labels. Cells: count and share of your row label. A perfect model has the diagonal; chance spreads evenly.</p>')
for n in NAMES[1:]:
    R = CORE["models"][n]["round2"]
    pos5 = R["positions"].get("5")
    pos3 = R["positions"].get("3")
    open_attr = " open" if n in ("old judge", "round 1 only") else ""
    parts.append(f'<details{open_attr}><summary>{n} <span class="mute small">· {ABOUT[n]}</span></summary><div class="cms">')
    if pos5:
        parts.append('<div><p class="small mute">Rows of 5: model\'s position</p>' + heat_table([r[:5] for r in reversed(pos5)], ["Your Good", "Your OK", "Your Bad"], ["1", "2", "3", "4", "5"]) + "</div>")
    if pos3:
        parts.append('<div><p class="small mute">Rows of 3: model\'s position</p>' + heat_table([r[:3] for r in reversed(pos3)], ["Your Good", "Your OK", "Your Bad"], ["1", "2", "3"]) + "</div>")
    q = R["quota"]
    parts.append('<div><p class="small mute">On your quota: model\'s label</p>' + heat_table([q[2][::-1], q[1][::-1], q[0][::-1]], ["Your Good", "Your OK", "Your Bad"], ["Good", "OK", "Bad"]) + "</div>")
    parts.append("</div></details>")
parts.append("</div></section>")

parts.append('<section class="band" id="misses"><div class="wrap"><h2>What kinds of misses</h2><p>The two misses that matter most: the model\'s best pick was your Bad, or its worst was your Good. For each, how the sound it chose differs from the one that belonged there, on the model\'s measures, and where the misses come from.</p>')
for n in NAMES[1:]:
    open_attr = " open" if n in ("old judge", "round 1 only") else ""
    parts.append(f'<details{open_attr}><summary>{n}</summary><div class="two">{misses_block(CORE, n)}</div></details>')
parts.append("</div></section>")

parts.append('<section class="band alt" id="types"><div class="wrap"><h2>By Type</h2><p>Per Type on round 2: how often your Good is above your Bad (green above 50%, ember below), then how often the model\'s best isn\'t your Bad. Types with 3 columns have few distinct sounds; treat them as anecdotes.</p>')
parts.append(per_type_table(CORE))
parts.append("</div></section>")

r1rows = []
for n in NAMES:
    m = CORE["models"][n]["round1"]
    r1rows.append(f'<div><p class="small"><b>{n}</b> <span class="mute">· AUC passable {m["auc_passable"]:.2f}, Good {m["auc_good"]:.2f}</span></p>' + heat_table(m["flagged"][::-1], ["Your Good", "Your OK", "Your Bad"], ["Flagged", "Not flagged"]) + "</div>")
parts.append(f'<section class="band" id="round1"><div class="wrap"><h2>Round 1: passable vs Bad</h2><p>Round 1 was rated outright: {CORE["round1_ratings"].get("good", 0)} Good, {CORE["round1_ratings"].get("ok", 0)} OK, {CORE["round1_ratings"].get("bad", 0)} Bad. Each model flags the lowest-scoring 5% of every Type (round 1\'s share of Bad). The old judge was trained on these sounds, so its numbers here are flattering.</p><div class="cms wide">{"".join(r1rows)}</div></div></section>')

parts.append(f'<section class="band alt" id="weights"><div class="wrap"><h2>Weights</h2><p>What the new models reward, fitted on everything. Measures are in Type standard deviations; positive means more of it scores better.</p><div class="two"><div><h3>Round 1 only</h3>{weights_table(CORE, "round 1 only")}</div><div><h3>Both</h3>{weights_table(CORE, "both")}</div></div></div></section>')

parts.append("""
<section class="band" id="method"><div class="wrap"><h2>Method</h2><ul>
<li><b>Measures</b> are standardised within each round and Type, so round 1 (played on C4) and round 2 (C3) and the randomizer changes between them don't shift the scale. Round 1's saved renders have no roughness; it reads as average there, so only round 2 sets roughness's weight.</li>
<li><b>New models</b>: score = weights · measures, with weights shared by all Types plus a smaller per-group adjustment (Pitched, Drums, FX), L2-penalised. Round 2: in each row, a softmax over the row's scores for which sound is your Bad (lowest) and which your Good (highest); a near-duplicate counts 1/k, and a row whose Good and Bad are one sound adds nothing to the Good term. Round 1: ordinal logistic with two cutoffs per Type.</li>
<li><b>Held-out testing</b>: 5 folds; round 2 holds out whole passes of a Type, round 1 one seed. Every new-model number is on held-out sounds. The six core measures and the penalty were picked by looking at these same folds and at round 2's analysis, so expect real performance slightly lower.</li>
<li><b>Old judge</b>: src/lib/tasteModel.json exactly as the app runs it (its chance of not Good, from five measures), applied to the new renders.</li>
<li><b>Intervals</b>: 90%, resampling whole passes of a Type 1,000 times.</li>
</ul><p class="small mute">Made by data/checkup/scripts/models.py and models_page.py.</p></div></section>
""")

style = """
:root{color-scheme:dark;--bg:#06140d;--bg2:#0b1e14;--line:rgba(226,236,214,.14);--ink:#eef3e6;--mute:rgba(226,236,214,.66);--good:#8fdc8a;--ok:#d5a369;--bad:#e2683a}
*{box-sizing:border-box;min-width:0}html,body{margin:0;background:var(--bg);color:var(--ink)}
body{font:15px/1.55 Inter,ui-sans-serif,system-ui,sans-serif}
h1,h2{font-family:"Fredericka the Great",Inter,serif;font-weight:400;line-height:1.1;margin:0 0 .4em}
h1{font-size:clamp(28px,4.2vw,46px)}h2{font-size:clamp(23px,3vw,32px)}h3{font-size:16px;margin:1.4em 0 .4em;font-weight:650}h4{margin:0 0 .3em;font-size:15px}
p{margin:0 0 .8em;max-width:78ch}li{margin-bottom:.4em;max-width:85ch}
.band{padding:clamp(26px,4vw,54px) max(5vw,16px)}.band+.band{border-top:1px solid var(--line)}.alt{background:var(--bg2)}
.wrap{max-width:1240px;margin:0 auto}.mute{color:var(--mute)}.small{font-size:13px}
.nav{display:flex;gap:6px 18px;flex-wrap:wrap;font-size:14px;margin-top:18px}.nav a{color:var(--mute);text-decoration:none;border-bottom:1px solid var(--line)}.nav a:hover{color:var(--ink)}
.figs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin:20px 0 4px}.figs div{border-top:2px solid var(--line);padding-top:8px}
.figs b{display:block;font-size:clamp(24px,2.8vw,32px);font-weight:650}.figs span{font-size:13px;color:var(--mute)}
.two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(16px,3vw,40px);align-items:start}
.scroll{overflow-x:auto}table{border-collapse:collapse;font-size:13px}
.find{width:100%}.find th,.find td{padding:5px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}.find thead th{color:var(--mute);font-weight:500}
.board tbody th{font-weight:600;min-width:220px}.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.cms{display:flex;flex-wrap:wrap;gap:22px;margin:10px 0 18px}.cms.wide>div{min-width:220px}
.cm th,.cm td{border:2px solid var(--bg);padding:4px 8px;text-align:center}.cm tbody th{text-align:right;font-weight:500;color:var(--mute)}.cm thead th{color:var(--mute);font-weight:500}
.cm td{min-width:56px}.cm td b{display:block;font-size:14px}.cm td span{font-size:11px;color:var(--mute)}
details{border-top:1px solid var(--line);padding:8px 0}summary{cursor:pointer;font-weight:600}
.miss{border-left:2px solid var(--line);padding-left:12px;margin:10px 0}
@media (max-width:760px){.two{grid-template-columns:1fr}.figs{grid-template-columns:repeat(2,minmax(0,1fr))}}
"""
page = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Foliage check-up · rating models</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fredericka+the+Great&family=Inter:wght@400;500;650&display=swap">
<style>{style}</style></head><body>{''.join(parts)}</body></html>"""
with open(OUT, "w") as f:
    f.write(page)
print("wrote", os.path.normpath(OUT))
