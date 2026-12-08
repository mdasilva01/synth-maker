# Builds the round 2 findings page, docs/checkup/round2.html, from
# ../round2/analysis.json (round2.py). Usage: python round2_page.py

import html, json, os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
R = json.load(open(os.path.join(ROOT, "round2", "analysis.json")))
OUT = os.path.join(ROOT, "..", "..", "docs", "checkup", "round2.html")

type_order = ["lead", "pad", "bass", "pluck", "kick", "snare", "clap", "hat", "cymbal", "tom", "rim", "perc", "riser", "downlifter", "impact", "zap", "drone"]
# Impact was cut from round 2 (3 rows rated before), so it's left off.
types = [t for t in type_order if t != "impact" and R["types"].get(t, {}).get("audio")]
group_types = {"Pitched": ["lead", "pad", "bass", "pluck"], "Drums": ["kick", "snare", "clap", "hat", "cymbal", "tom", "rim", "perc"], "FX": ["riser", "downlifter", "impact", "zap", "drone"]}

audio_words = {
    "loudness": "loudness", "peakDb": "peak level", "crestDb": "punch (crest)", "width": "stereo width",
    "centroid": "brightness", "rolloff": "top end (rolloff)", "flatness": "noisiness", "hfFlatness": "hiss above 4 kHz",
    "hfShare": "energy above 4 kHz", "peakiness": "narrow peaks", "roughness": "roughness",
    "b20_120": "sub 20–120 Hz", "b120_250": "low 120–250", "b250_500": "low-mid 250–500", "b500_1000": "mid 500–1k",
    "b1000_2000": "1–2 kHz", "b2000_4000": "2–4 kHz", "b4000_8000": "4–8 kHz", "b8000_12000": "8–12 kHz", "b12000_22050": "12–22 kHz",
    "tailShare": "tail energy", "tailFlatness": "tail noisiness", "lateShare": "late ring energy", "lateFlatness": "late noisiness",
    "lateHfShare": "late high end", "earlyFlatness": "early noisiness", "heldDbStd": "level movement", "heldCentStd": "brightness movement",
    "flux": "spectral change", "attack": "attack time", "ringOut": "ring-out", "clicks": "clicks", "clickMax": "worst click",
}


def word(name, kind):
    if kind == "audio":
        return audio_words.get(name, name)
    return name.replace("_", " ").replace("=", " = ")


def strongest(res, n, alpha=0.05):
    items = [(k, v) for k, v in res.items() if v["p"] < alpha]
    items.sort(key=lambda kv: (kv[1]["q"], kv[1]["p"], -abs(kv[1]["effect"])))
    return items[:n]


def bar(v):
    # One finding as a diverging bar: green when better sounds have more of it.
    e = max(-2.0, min(2.0, v["effect"]))
    w = abs(e) / 2 * 50
    left = 50 if e >= 0 else 50 - w
    cls = "more" if e >= 0 else "less"
    strength = "strong" if v["q"] < 0.1 else ""
    return f'<span class="bar"><i class="{cls} {strength}" style="left:{left:.1f}%;width:{w:.1f}%"></i></span>'


def finding_rows(res, kind, n=6):
    rows = []
    for name, v in strongest(res, n):
        direction = "more" if v["mean"] > 0 else "less"
        rows.append(
            f'<tr><td>{html.escape(word(name, kind))}</td><td class="dir {direction}">{direction} in the better</td>'
            f'<td>{bar(v)}</td><td class="num">{v["effect"]:+.2f}</td><td class="num">{v["p"]:.3f}</td><td class="num">{v["q"]:.2f}</td><td class="num">{v["rows"]}</td></tr>'
        )
    if not rows:
        return '<p class="mute small">Nothing reaches p &lt; 0.05.</p>'
    return (
        '<table class="find"><thead><tr><th>Measure</th><th>Direction</th><th>Effect</th><th></th><th>p</th><th>q</th><th>Rows</th></tr></thead><tbody>'
        + "".join(rows)
        + "</tbody></table>"
    )


def heatmap(contrast, kind, top=14):
    # Measures that matter anywhere, against every Type: colour is the effect
    # (green: better sounds have more), a dot marks q < 0.1.
    score = {}
    for t in types:
        res = R["types"][t][kind][contrast]
        for k, v in res.items():
            if v["p"] < 0.05:
                score[k] = score.get(k, 0) + abs(v["effect"])
    names = sorted(score, key=lambda k: -score[k])[:top]
    head = "".join(f"<th><span>{t}</span></th>" for t in types)
    body = []
    for k in names:
        cells = []
        for t in types:
            v = R["types"][t][kind][contrast].get(k)
            if not v:
                cells.append('<td class="na"></td>')
                continue
            e = max(-1.5, min(1.5, v["effect"])) / 1.5
            colour = f"rgba(143,220,138,{abs(e):.2f})" if e > 0 else f"rgba(226,104,58,{abs(e):.2f})"
            mark = "●" if v["q"] < 0.1 else ("·" if v["p"] < 0.05 else "")
            cells.append(f'<td style="background:{colour}" title="{t} · {html.escape(word(k, kind))}: effect {v["effect"]:+.2f}, p {v["p"]:.3f}, q {v["q"]:.2f}">{mark}</td>')
        body.append(f'<tr><th>{html.escape(word(k, kind))}</th>{"".join(cells)}</tr>')
    return f'<div class="scroll"><table class="heat"><thead><tr><th></th>{head}</tr></thead><tbody>{"".join(body)}</tbody></table></div>'


def section_for(title, res_pair, kind):
    return (
        f"<h3>{title}</h3>"
        f'<div class="two"><div><p class="small mute">Good vs Bad</p>{finding_rows(res_pair["good_vs_bad"], kind)}</div>'
        f'<div><p class="small mute">Passable (Good or OK) vs Bad</p>{finding_rows(res_pair["pass_vs_bad"], kind)}</div></div>'
    )


dup = R["duplicates"]
n_dup_sounds = sum(len(c["ids"]) for c in dup["clusters"])
counts = R["counts"]

parts = []
parts.append(f"""
<section class="band"><div class="wrap">
<p class="mute small">Foliage · sound check-up · round 2 · December 2026</p>
<h1>What separates Good from Bad, Type by Type</h1>
<p>Every row was rated on a quota (1 Good, 3 OK, 1 Bad of 5; 1-1-1 of 3), so a rating only says where a sound stands in its row. Everything here compares sounds <b>within their row</b>: what the row's Good has more or less of than its Bad, and what its passable sounds (Good or OK) have that its Bad doesn't. Green means the better sounds have more of it; ember means less.</p>
<div class="figs">
<div><b>{counts['sounds']:,}</b><span>rated sounds, rendered and measured</span></div>
<div><b>{counts['rows']}</b><span>rows compared</span></div>
<div><b>{len(dup['clusters'])}</b><span>near-duplicate groups ({n_dup_sounds} sounds), counted as one each</span></div>
<div><b>{len(types)}</b><span>Types</span></div>
</div>
<nav class="nav"><a href="#short">In short</a><a href="#all">All Types</a><a href="#map">Map by Type</a><a href="#types">Each Type</a><a href="#settings">Settings</a><a href="#tags">Tags and comments</a><a href="#columns">Columns</a><a href="#dups">Duplicates</a><a href="#method">Method</a></nav>
</div></section>
""")

parts.append('''
<section class="band alt" id="short"><div class="wrap"><h2>In short</h2>
<ol>
<li><b>Across Types, the better sound in a row is smoother, steadier, darker and fuller.</b> Within a row the passable sounds have less roughness, a lower crest (fewer spikes above their level), less brightness and less 2–8 kHz, more body at 120–250 Hz, and less spectral change than the Bad. These hold when each pass of a Type is counted as one unit (see Method).</li>
<li><b>Pitched:</b> less 2–4 kHz and less roughness are the clearest; Bass also wants a shorter tail and ring-out, and sits louder.</li>
<li><b>FX:</b> the strongest group. Better risers, downlifters and zaps are darker and smoother (zaps also less noisy); one column also won most rows here, so read them with the column table; risers are wider and better with more stacked saws; downlifters want sub (20–120 Hz) and lose with the noise wash.</li>
<li><b>Drums have no shared rule.</b> In most drum Types one column won (or lost) nearly every row: the Character, Motion or Quality choice barely changed your ranking, so you were ranking 3 sounds, mostly by their variant (rim: the woodblock was always Good; cymbal: splash and china Good, ride Bad, crash mostly OK). Snare's one variant split purely by column. Their large effects describe those few sounds, not a general rule.</li>
<li><b>No single setting survives</b> once passes are counted as units; settings matter Type by Type (see Settings).</li>
<li><b>Tags agree with the measures:</b> sounds tagged Clicks sit 1.6 SD above their Type on clicks, Thin 1.4 SD below on body, Quiet 1 SD below on loudness, Harsh 0.9 SD above on high end. Muddy is the odd one: those sounds have <i>less</i> 120–250 Hz than usual, so muddy here isn't too much low-mid.</li>
<li><b>For a model:</b> a handful of measures (roughness, crest, brightness, body, spectral change) carry the general signal; drums need their variant as an input, and their ratings come from few distinct sounds.</li>
</ol>
</div></section>
''')
parts.append('<section class="band" id="all"><div class="wrap"><h2>All Types together</h2><p>Each measure is standardised within its Type first, so this asks what tends to separate better from worse whatever the Type. Here and for the groups, rows of one pass and Type are tested as one unit.</p>')
parts.append(section_for("Sound", R["all"]["audio"], "audio"))
for g in group_types:
    if R["groups"].get(g, {}).get("audio"):
        parts.append(section_for(f"{g}", R["groups"][g]["audio"], "audio"))
parts.append("</div></section>")

parts.append('<section class="band" id="map"><div class="wrap"><h2>Map by Type</h2><p>The measures that separate sounds in at least one Type. Cell colour is the effect (green: the better sounds have more); ● q &lt; 0.1 after correcting for the number of measures, · p &lt; 0.05 alone. Hover a cell for numbers.</p>')
parts.append("<h3>Passable vs Bad</h3>" + heatmap("pass_vs_bad", "audio"))
parts.append("<h3>Good vs Bad</h3>" + heatmap("good_vs_bad", "audio"))
parts.append("</div></section>")

parts.append('<section class="band alt" id="types"><div class="wrap"><h2>Each Type</h2><p class="mute small">Up to six measures with p &lt; 0.05, strongest first. Effect is the row difference in Type standard deviations over its spread across rows. A Type has 10–25 rows, so single findings are tentative; q is the false-discovery-corrected p.</p>')
cons = R["column_consistency"]


def column_flag(t):
    shares = [max(v["top_good_share"], v["top_bad_share"]) for k, v in cons.items() if k.split(":")[1] == t and v["rows"] > 3]
    if shares and max(shares) >= 0.8:
        return ' <span class="flag">one column decides</span>'
    return ""


for t in types:
    parts.append(section_for(f'{t.capitalize()} <span class="mute small">· {R["types"][t]["audio"]["rows"]} rows</span>{column_flag(t)}', R["types"][t]["audio"], "audio"))
parts.append("</div></section>")

parts.append('<section class="band" id="settings"><div class="wrap"><h2>Settings</h2><p>The same comparison on the patch settings behind each sound (oscillators, envelope, filter, effects, the randomizer\'s hidden picks), which points at what the randomizer could stop rolling.</p>')
parts.append(section_for("All Types", R["all"]["settings"], "settings"))
parts.append("<h3>Map by Type · Passable vs Bad</h3>" + heatmap("pass_vs_bad", "settings"))
for t in types:
    if R["types"][t].get("settings"):
        parts.append(section_for(t.capitalize(), R["types"][t]["settings"], "settings"))
parts.append("</div></section>")

tag_rows = "".join(
    f'<tr><td>{html.escape(tag)}</td><td class="num">{c.get("good", 0)}</td><td class="num">{c.get("ok", 0)}</td><td class="num">{c.get("bad", 0)}</td></tr>'
    for tag, c in sorted(R["tags"].items(), key=lambda kv: -sum(kv[1].values()))
)
check_rows = "".join(
    f'<tr><td>{html.escape(tag)}</td><td>{html.escape(word(v["measure"], "audio"))}</td><td class="num">{v["n"]}</td><td class="num">{v["mean_z"]:+.2f}</td></tr>'
    for tag, v in R["tag_check"].items()
)
comment_rows = "".join(
    f'<tr><td>{html.escape(c["type"])}</td><td class="r-{c["rating"]}">{c["rating"]}</td><td>{html.escape(c["text"])}</td></tr>'
    for c in sorted(R["comments"], key=lambda c: (type_order.index(c["type"]) if c["type"] in type_order else 99, c["rating"]))
)
general = "".join(f'<li><b>{html.escape(c["about"])}</b>: {html.escape(c["text"])}</li>' for c in R["general_comments"])
parts.append(f"""
<section class="band alt" id="tags"><div class="wrap"><h2>Tags and comments</h2>
<div class="two"><div><h3>Tags by rating</h3><table class="find"><thead><tr><th>Tag</th><th>Good</th><th>OK</th><th>Bad</th></tr></thead><tbody>{tag_rows}</tbody></table>
<h3 style="margin-top:1.2em">Do tags match the measures?</h3><p class="small mute">Tagged sounds' mean on the measure the tag names, in standard deviations from their Type's mean.</p>
<table class="find"><thead><tr><th>Tag</th><th>Measure</th><th>Sounds</th><th>Mean</th></tr></thead><tbody>{check_rows}</tbody></table></div>
<div><h3>General comments</h3><ul class="small">{general}</ul></div></div>
<h3 style="margin-top:1.2em">Comments on sounds</h3><div class="scroll"><table class="find comments"><thead><tr><th>Type</th><th>Rating</th><th>Comment</th></tr></thead><tbody>{comment_rows}</tbody></table></div>
</div></section>
""")

col_rows = "".join(
    f'<tr><td>{k.split(":")[0].capitalize()}</td><td>{k.split(":")[1]}</td><td class="num">{v["rows"]}</td><td class="num">{v["columns"]}</td>'
    f'<td class="num">#{v["top_good_column"]} · {v["top_good_share"]:.0%}</td><td class="num">#{v["top_bad_column"]} · {v["top_bad_share"]:.0%}</td></tr>'
    for k, v in sorted(cons.items(), key=lambda kv: -(kv[1]["top_good_share"] + kv[1]["top_bad_share"]))
    if not k.endswith(":impact")
)
parts.append(f'''
<section class="band alt" id="columns"><div class="wrap"><h2>Did the row's choice change your ranking?</h2>
<p>A column keeps its seed and other choices all the way down a pass. If the same column is Good (or Bad) in every row, the row's choice didn't move your ranking: the pass then rates 3–5 sounds, not 3–5 per row, and its rows aren't independent. Shown: the column most often Good and most often Bad, and in what share of rows.</p>
<div class="scroll"><table class="find"><thead><tr><th>Pass</th><th>Type</th><th>Rows</th><th>Columns</th><th>Most often Good</th><th>Most often Bad</th></tr></thead><tbody>{col_rows}</tbody></table></div>
</div></section>
''')

cluster_rows = "".join(
    f'<tr><td>{html.escape(" · ".join(c["ids"]))}</td><td>{" ".join(f"<span class=r-{r}>{r}</span>" for r in c["ratings"])}</td></tr>'
    for c in dup["clusters"][:40]
)
parts.append(f"""
<section class="band" id="dups"><div class="wrap"><h2>Near-duplicates</h2>
<p>Sounds of one column (same seed, same other choices) that measure almost alike are treated as one sound: each counts 1/k in a group of k, and a row whose Good and Bad are one such sound adds nothing to Good vs Bad. Distance is the RMS difference over every measure, in Type standard deviations: under {dup['threshold']:.2f} counts as one sound (the Motion cymbals you heard as identical sit at 0.03–0.15; {100*dup['cross_column_share_under']:.1f}% of pairs from different columns come that close); median within a column {dup['same_column_median']:.2f}, across columns {dup['cross_column_median']:.2f}.</p>
<div class="scroll"><table class="find"><thead><tr><th>Group</th><th>Ratings</th></tr></thead><tbody>{cluster_rows}</tbody></table></div>
<p class="small mute">{len(dup['clusters'])} groups; the 40 largest shown.</p>
</div></section>
""")

parts.append("""
<section class="band alt" id="method"><div class="wrap"><h2>Method</h2>
<ul>
<li>Each rated sound was rendered offline through the engine, playing its Type's phrase rooted on C3 as heard, and measured (data/checkup/README.md lists the measures).</li>
<li>Measures and settings are standardised within each Type. For each row: Good minus Bad, and the passable sounds' weighted mean minus Bad.</li>
<li>A Type's effect is the weighted mean of its rows' differences; the effect size divides by their spread. Significance: a two-sided sign-flip permutation test (20,000 flips), then Benjamini–Hochberg across the measures of one Type, group or the whole set. Within a Type, each row flips on its own; for groups and all Types, all rows of one pass and Type flip together, since a column is the same sound down a pass. The spread under an effect has a floor of 0.1 SD.</li>
<li>Rows are weighted by their Bad sound's duplicate weight (and for Good vs Bad, the smaller of Good's and Bad's).</li>
<li>Limits: 10–25 rows per Type, and where one column decides (flagged) the per-Type p-values overstate the evidence, since the rows repeat a ranking of 3–5 sounds; patterns that repeat across Types or show up in tags and comments are the ones to trust. Round 1's absolute ratings aren't used here.</li>
</ul>
<p class="small mute">Made by data/checkup/scripts/round2.py and round2_page.py.</p>
</div></section>
""")

style = """
:root{color-scheme:dark;--bg:#06140d;--bg2:#0b1e14;--line:rgba(226,236,214,.14);--ink:#eef3e6;--mute:rgba(226,236,214,.66);--good:#8fdc8a;--ok:#d5a369;--bad:#e2683a}
*{box-sizing:border-box;min-width:0}
html,body{margin:0;background:var(--bg);color:var(--ink)}
body{font:15px/1.55 Inter,ui-sans-serif,system-ui,sans-serif}
h1,h2{font-family:"Fredericka the Great",Inter,serif;font-weight:400;line-height:1.1;margin:0 0 .4em}
h1{font-size:clamp(28px,4.2vw,46px)}h2{font-size:clamp(23px,3vw,32px)}
h3{font-size:16px;margin:1.4em 0 .4em;font-weight:650}
p{margin:0 0 .8em;max-width:75ch}
.band{padding:clamp(26px,4vw,54px) max(5vw,16px)}.band+.band{border-top:1px solid var(--line)}.alt{background:var(--bg2)}
.wrap{max-width:1240px;margin:0 auto}.mute{color:var(--mute)}.small{font-size:13px}
.nav{display:flex;gap:6px 18px;flex-wrap:wrap;font-size:14px;margin-top:18px}.nav a{color:var(--mute);text-decoration:none;border-bottom:1px solid var(--line)}.nav a:hover{color:var(--ink)}
.figs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin:20px 0 4px}.figs div{border-top:2px solid var(--line);padding-top:8px}
.figs b{display:block;font-size:clamp(24px,2.8vw,32px);font-weight:650}.figs span{font-size:13px;color:var(--mute)}
.two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(16px,3vw,40px);align-items:start}
.scroll{overflow-x:auto}
table{border-collapse:collapse;font-size:13px}
.find{width:100%}.find th,.find td{padding:4px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}.find th{color:var(--mute);font-weight:500}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.dir.more{color:var(--good)}.dir.less{color:var(--bad)}
.bar{position:relative;display:block;width:110px;height:10px;margin-top:5px;background:linear-gradient(90deg,transparent calc(50% - .5px),var(--line) calc(50% - .5px),var(--line) calc(50% + .5px),transparent calc(50% + .5px))}
.bar i{position:absolute;top:0;bottom:0;opacity:.5}.bar i.strong{opacity:1}.bar i.more{background:var(--good)}.bar i.less{background:var(--bad)}
.heat th,.heat td{border:1px solid var(--bg);padding:0}.heat tbody th{text-align:right;padding:0 10px 0 0;font-weight:500;color:var(--mute);white-space:nowrap}
.heat td{width:34px;height:26px;text-align:center;font-size:12px}.heat td.na{background:rgba(255,255,255,.03)}
.heat thead th{height:70px;vertical-align:bottom;font-weight:500;color:var(--mute)}.heat thead th span{display:inline-block;writing-mode:vertical-rl;transform:rotate(180deg)}
.flag{font-size:12px;font-weight:500;color:var(--ok);border:1px solid var(--ok);border-radius:10px;padding:1px 7px;margin-left:6px}
.r-good{color:var(--good)}.r-ok{color:var(--ok)}.r-bad{color:var(--bad)}
.comments td:nth-child(3){min-width:320px}
@media (max-width:760px){.two{grid-template-columns:1fr}.figs{grid-template-columns:repeat(2,minmax(0,1fr))}}
"""

page = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Foliage check-up · round 2 findings</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fredericka+the+Great&family=Inter:wght@400;500;650&display=swap">
<style>{style}</style></head><body>
{''.join(parts)}
</body></html>"""
with open(OUT, "w") as f:
    f.write(page)
print("wrote", os.path.normpath(OUT))
