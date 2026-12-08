# Scores round 3, the blind by-ear test: your outright ratings of the sounds
# each judge picked (round3_pick.py), against the random control. Builds
# docs/checkup/round3.html. Usage: python round3_score.py

import gzip, html, json, os, random
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
R = json.load(gzip.open(os.path.join(ROOT, "round3", "ratings.json.gz")))
P = {p["id"]: p for p in json.load(open(os.path.join(ROOT, "round3", "picks.json")))}
S = R["sounds"]
for s in S:
    s.update(P[s["id"]])
TYPES = sorted({s["type"] for s in S})
ROLES = [("old top", "Old judge's top 3"), ("new top", "New judge's top 3"), ("random", "Random (control)"), ("bottom", "Bottom 3, by both")]


def rates(sel):
    c = Counter(s["rating"] for s in sel)
    n = len(sel) or 1
    return {"n": len(sel), "good": c["good"] / n, "passable": (c["good"] + c["ok"]) / n, "bad": c["bad"] / n}


def role_share(types, role, rating):
    sel = [s for s in S if s["type"] in types and role in s["roles"]]
    return sum(s["rating"] == rating for s in sel) / max(len(sel), 1)


def boot(f):
    # 90% interval, resampling whole Types.
    rng = random.Random(1)
    vals = sorted(f([rng.choice(TYPES) for _ in TYPES]) for _ in range(2000))
    return f(TYPES), vals[100], vals[1900]


def auc(key, positive):
    right = total = 0.0
    for t in TYPES:
        g = [s for s in S if s["type"] == t and s[key] is not None]
        pos = [s[key] for s in g if positive(s)]
        neg = [s[key] for s in g if not positive(s)]
        for x in pos:
            for y in neg:
                total += 1
                right += 1.0 if x > y else 0.5 if x == y else 0.0
    return right / total


def pct(x):
    return f"{100 * x:.0f}%"


diffs = {
    "old": boot(lambda ts: role_share(ts, "old top", "good") - role_share(ts, "random", "good")),
    "new": boot(lambda ts: role_share(ts, "new top", "good") - role_share(ts, "random", "good")),
    "bottom": boot(lambda ts: role_share(ts, "bottom", "bad") - role_share(ts, "random", "bad")),
}
fav = R["favourites"]
fav_in = {role: [t for t, i in fav.items() if role in P[i]["roles"]] for role, _ in ROLES}
bads = [s for s in S if s["rating"] == "bad"]
thin = sum("thin" in s["tags"] for s in bads)
low_third = {k: sum((s[k] or 0) >= 21 for s in bads if s[k]) for k in ("old_rank", "new_rank")}
low_n = {k: sum(1 for s in bads if s[k]) for k in ("old_rank", "new_rank")}
overall = rates(S)
rand = rates([s for s in S if "random" in s["roles"]])
bottom = rates([s for s in S if "bottom" in s["roles"]])
out = {"diffs": diffs, "favourites_in": fav_in, "auc": {k: {"passable": auc(k, lambda s: s["rating"] != "bad"), "good": auc(k, lambda s: s["rating"] == "good")} for k in ("old_score", "new_score")}}
json.dump(out, open(os.path.join(ROOT, "round3", "score.json"), "w"), indent=1)

role_rows = "".join(
    f'<tr><th>{label}</th><td class="num">{r["n"]}</td><td class="num">{pct(r["good"])}</td><td class="num">{pct(r["passable"])}</td><td class="num">{pct(r["bad"])}</td><td class="num">{len(fav_in[role])} <span class="mute small">({", ".join(fav_in[role]) or "none"})</span></td></tr>'
    for role, label in ROLES
    for r in [rates([s for s in S if role in s["roles"]])]
)
qual_rows = "".join(
    f'<tr><th>{q.capitalize()}</th>' + "".join(
        f'<td class="num">{pct(r["good"])} <span class="mute small">of {r["n"]}</span></td>' if r["n"] else '<td class="num mute">–</td>'
        for r in [rates([s for s in S if s["categories"]["quality"] == q]), rates([s for s in S if s["categories"]["quality"] == q and "old top" in s["roles"]]), rates([s for s in S if s["categories"]["quality"] == q and "new top" in s["roles"]])]
    ) + "</tr>"
    for q in ("clean", "balanced", "industrial")
)
bad_rows = "".join(
    f'<tr><td>{s["type"]}</td><td>{s["categories"]["character"]} · {s["categories"]["motion"]} · {s["categories"]["quality"]}</td><td class="num">{s["old_rank"] or "–"}</td><td class="num">{s["new_rank"]}</td><td>{", ".join(s["roles"])}</td><td>{html.escape(", ".join(s["tags"]) or "")}{(" · " + html.escape(s["comment"])) if s.get("comment") else ""}</td></tr>'
    for s in sorted(bads, key=lambda s: s["new_rank"])
)
comments = "".join(f'<li><b>{s["type"]}</b> <span class="mute">({s["rating"]})</span>: {html.escape(s["comment"])}</li>' for s in S if s.get("comment"))

page = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Foliage check-up · round 3, by ear</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fredericka+the+Great&family=Inter:wght@400;500;650&display=swap">
<style>
:root{{color-scheme:dark;--bg:#06140d;--bg2:#0b1e14;--line:rgba(226,236,214,.14);--ink:#eef3e6;--mute:rgba(226,236,214,.66);--good:#8fdc8a;--ok:#d5a369;--bad:#e2683a}}
*{{box-sizing:border-box}}html,body{{margin:0;background:var(--bg);color:var(--ink)}}body{{font:15px/1.55 Inter,ui-sans-serif,system-ui,sans-serif}}
h1,h2{{font-family:"Fredericka the Great",Inter,serif;font-weight:400;line-height:1.1;margin:0 0 .4em}}h1{{font-size:clamp(28px,4.2vw,46px)}}h2{{font-size:clamp(23px,3vw,32px)}}
p{{margin:0 0 .8em;max-width:78ch}}li{{margin-bottom:.4em;max-width:85ch}}
.band{{padding:clamp(26px,4vw,54px) max(5vw,16px)}}.band+.band{{border-top:1px solid var(--line)}}.alt{{background:var(--bg2)}}.wrap{{max-width:1100px;margin:0 auto}}
.mute{{color:var(--mute)}}.small{{font-size:13px}}
.figs{{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin:20px 0 4px}}.figs div{{border-top:2px solid var(--line);padding-top:8px}}
.figs b{{display:block;font-size:clamp(24px,2.8vw,32px);font-weight:650}}.figs span{{font-size:13px;color:var(--mute)}}
.scroll{{overflow-x:auto}}table{{border-collapse:collapse;font-size:13px;width:100%}}th,td{{padding:5px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}}thead th{{color:var(--mute);font-weight:500}}
.num{{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}}
@media (max-width:760px){{.figs{{grid-template-columns:repeat(2,minmax(0,1fr))}}}}
</style></head><body>
<section class="band"><div class="wrap">
<p class="mute small">Foliage · sound check-up · round 3, the blind by-ear test · December 2026</p>
<h1>Do the judges pick better sounds than a random roll?</h1>
<p>30 fresh rolls per Type, scored by the old judge and the new one (which judges a sound against its categories). You rated 182 of them blind, outright: each judge's top 3, the bottom 3 by both, and 3 at random as a control.</p>
<div class="figs">
<div><b>{pct(rand['good'])}</b><span>of random rolls were Good; {pct(rand['bad'])} Bad</span></div>
<div><b>+{100 * diffs['new'][0]:.0f} pts</b><span>more Good in the new judge's top 3 than random (old: +{100 * diffs['old'][0]:.0f}); within noise</span></div>
<div><b>{pct(bottom['bad'])}</b><span>of the bottom 3 were Bad, against {pct(rand['bad'])} at random</span></div>
<div><b>0 of 16</b><span>favourites came from the bottom 3</span></div>
</div></div></section>

<section class="band alt"><div class="wrap"><h2>In short</h2><ol>
<li><b>Randomize is already good.</b> A random roll was Good {pct(rand['good'])} of the time and Bad {pct(rand['bad'])}. There's little room at the top for a judge to add.</li>
<li><b>Neither judge picks better than random.</b> Their top 3 were Good {pct(rates([s for s in S if 'old top' in s['roles']])['good'])} (old) and {pct(rates([s for s in S if 'new top' in s['roles']])['good'])} (new); the gain over random is +{100 * diffs['old'][0]:.0f} and +{100 * diffs['new'][0]:.0f} points, with intervals from {100 * diffs['old'][1]:.0f} to {100 * diffs['old'][2]:.0f} and {100 * diffs['new'][1]:.0f} to {100 * diffs['new'][2]:.0f}. And your favourite came from a judge's top 3 in {len(set(fav_in['old top']) | set(fav_in['new top']))} of 16 Types, the random control in {len(fav_in['random'])}.</li>
<li><b>Both find the bad ones.</b> The bottom 3 were Bad {pct(bottom['bad'])} of the time (random {pct(rand['bad'])}; +{100 * diffs['bottom'][0]:.0f} points, interval {100 * diffs['bottom'][1]:.0f} to {100 * diffs['bottom'][2]:.0f}), and Good only {pct(bottom['good'])}. Of your {len(bads)} Bads, {low_third['new_rank']} of {low_n['new_rank']} sat in the new judge's bottom third of 30 rolls, {low_third['old_rank']} of {low_n['old_rank']} in the old judge's. No favourite came from the bottom.</li>
<li><b>The two judges are level.</b> Within each Type, telling passable from Bad: old {out['auc']['old_score']['passable']:.2f}, new {out['auc']['new_score']['passable']:.2f} (AUC); Good from the rest: {out['auc']['old_score']['good']:.2f} and {out['auc']['new_score']['good']:.2f}. The new judge can score tom and rim, which the old can't.</li>
<li><b>Bad means thin.</b> {thin} of your {len(bads)} Bads were tagged Thin. Both judges missed the same two: an Industrial hat and an Industrial cymbal ranked near the top.</li>
<li><b>Industrial is the hardest Quality.</b> Rated outright, Industrial rolls were Good {pct(rates([s for s in S if s['categories']['quality'] == 'industrial'])['good'])} of the time against Clean's {pct(rates([s for s in S if s['categories']['quality'] == 'clean'])['good'])}. The new judge picked three times as many Industrial sounds as the old, and they did better ({pct(rates([s for s in S if s['categories']['quality'] == 'industrial' and 'new top' in s['roles']])['good'])} Good against {pct(rates([s for s in S if s['categories']['quality'] == 'industrial' and 'old top' in s['roles']])['good'])}), but on few sounds.</li>
<li><b>So: a filter, not a picker.</b> The judges earn their place by keeping the worst rolls away (a reroll when a roll scores low for its Type), not by choosing a favourite.</li>
</ol></div></section>

<section class="band"><div class="wrap"><h2>By pick</h2>
<div class="scroll"><table><thead><tr><th>Picked as</th><th>Sounds</th><th>Good</th><th>Passable</th><th>Bad</th><th>Your favourite of the Type</th></tr></thead><tbody>{role_rows}</tbody></table></div>
<p class="small mute">A sound in both judges' top 3 counts in both rows (10 sounds). Tom and rim had no old-judge picks; their old slots went to the control.</p>
</div></section>

<section class="band alt"><div class="wrap"><h2>By Quality</h2>
<div class="scroll"><table><thead><tr><th>Quality</th><th>All rated: Good</th><th>Old judge's top: Good</th><th>New judge's top: Good</th></tr></thead><tbody>{qual_rows}</tbody></table></div>
</div></section>

<section class="band"><div class="wrap"><h2>Your Bads, and where each judge ranked them</h2><p class="small mute">Rank among the Type's 30 rolls (1 = the judge's best).</p>
<div class="scroll"><table><thead><tr><th>Type</th><th>Categories</th><th>Old rank</th><th>New rank</th><th>Picked as</th><th>Tags · comment</th></tr></thead><tbody>{bad_rows}</tbody></table></div>
</div></section>

<section class="band alt"><div class="wrap"><h2>Comments</h2><ul class="small">{comments}</ul>
<p class="small mute">Made by data/checkup/scripts/round3_score.py. Intervals are 90%, resampling whole Types.</p></div></section>
</body></html>"""
with open(os.path.join(ROOT, "..", "..", "docs", "checkup", "round3.html"), "w") as f:
    f.write(page)
print("wrote docs/checkup/round3.html")
