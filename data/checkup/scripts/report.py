import json, sys
o = json.load(open(__file__.replace("report.py", "out.json")))
sec = sys.argv[1] if len(sys.argv) > 1 else "all"

if sec in ("all", "themes"):
    for th, r in o["themes"].items():
        ra = r["ratingAuc"]
        print(f"\n== {th}  n={r['n']}  types={r['byType']}  ratingAUC={ra and ra['auc']} p={ra and round(ra['p'],4)}")
        for t in r["tests"][:9]:
            print(f"   {t['verdict']:6} auc={t['auc']:.2f} q={t['q']:.3f} p={t['p']:.4f} {t['label']:32} beyond {t['beyond']}/{t['unflagged']}")
    print("\nSPILL", json.dumps(o["spill"], indent=0))
if sec in ("all", "rows"):
    print("\nROWS vs COLS")
    for r in sorted(o["rowsCols"], key=lambda r: (r["pass"], r["ratio"])):
        print(f"  {r['pass']:9} {r['type']:10} row={r['rowDist']:.2f} col={r['colDist']:.2f} ratio={r['ratio']:.2f}  {r['perOption']}")
if sec in ("all", "changes"):
    for k, v in o["optionChanges"].items():
        print("\n", k)
        for opt, ch in v.items():
            print("   ", opt, ", ".join(f"{c['label']} {c['z']:+.2f}" for c in ch))
if sec in ("all", "hiss"):
    print("\nHISS"); [print(" ", t, v) for t, v in o["hiss"].items()]
    print("\nNOISE BY TYPE"); [print(" ", t, v) for t, v in o["noiseByType"].items()]
if sec in ("all", "industrial"):
    print("\nINDUSTRIAL")
    for t, v in o["industrial"].items():
        print(" ", t); [print("    ", k, x) for k, x in v.items()]
    print(o["industrialSettings"]); print(o["industrialDistortion"])
if sec in ("all", "seed"):
    print("\nSEED")
    for s in o["seedEffects"]:
        print(" ", s["type"], "seed", s["seedShare"], s.get("pSeed"), "option", s["optionShare"], s.get("pOption"))
    print(json.dumps(o["columnProfiles"], indent=0))
if sec in ("all", "predict"):
    print("\nPREDICT")
    for p in o["prediction"]:
        print(f"  {p['target']:8} {p['features']:18} {p['model']:8} auc={p['auc']} ci={p['ci']} bal={p['balancedAcc']} base={p['base']}")
    print(o["predictionByGroup"])
    for d in o["importanceDirections"]:
        print("  ", d)
    print(o["tree"])
if sec in ("all", "vocab"):
    print("\nVOCAB")
    for v in o["vocab"]:
        print(f"  {v['word']:14} n={v['n']} bright={v['bright']} noisy={v['noisy']} low={v['low']} moving={v['moving']} punch={v['punch']} tonalHigh={v['tonalHigh']} {v['types']}")
    print("\nGREAT")
    for g in o["great"]:
        if "auc" in g: print(f"   auc={g['auc']:.2f} p={g['p']:.4f} {g['label']}")
