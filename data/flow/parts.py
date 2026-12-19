"""Patches as parts (layout.json, from layout.mjs): which positions are which
token, and matching parts within a pair.

Matching: reorder the Chaos roll's oscillator, LFO and envelope slots so each
lines up with its nearest slot in the target (Hungarian method, per pair),
rewrite every route source, target and via that names a moved slot, then
match the routes the same way. Reordering slots doesn't change the sound, so
the start is still the same Chaos roll.
"""
import json, re
import numpy as np
from scipy.optimize import linear_sum_assignment

SLOTTED = ["osc", "lfo", "env"]  # kinds that routes can name


class Parts:
    def __init__(s, path):
        layout = json.load(open(path))
        s.names = layout["names"]
        s.kinds = {kind: np.array(slots) for kind, slots in layout["kinds"].items()}  # kind -> (slots, width)
        s.choices = {int(k): v for k, v in layout["choices"].items()}
        route = s.kinds["route"]
        field = lambda f: route[:, [s.names[k].split(".", 1)[1] for k in route[0]].index(f)]
        # Route columns that name slots, and how each of their options maps a slot.
        s.refs = []
        for f in ["source", "target", "via"]:
            cols = field(f)
            options = s.choices[int(cols[0])]
            kind, slot, aspect = [], [], []
            for o in options:
                m = re.match(r"^(osc|lfo|env)(\d+)(?:\.(\w+))?$", o)
                kind.append(SLOTTED.index(m[1]) if m else -1)
                slot.append(int(m[2]) - 1 if m else 0)
                aspect.append(m[3] or "" if m else "")
            kind, slot = np.array(kind), np.array(slot)
            # lookup[kind][slot][aspect] -> option index
            aspects = sorted(set(aspect)); aid = np.array([aspects.index(a) for a in aspect])
            lookup = np.full((3, 16, len(aspects)), -1)
            for i in range(len(options)):
                if kind[i] >= 0: lookup[kind[i], slot[i], aid[i]] = i
            s.refs.append({"field": f, "cols": cols, "K": len(options), "kind": kind, "slot": slot, "aid": aid, "lookup": lookup})
        # Each option's kind and slot, for the token model's route links.
        s.link = [(r["kind"], r["slot"], r["K"]) for r in s.refs]

    def _remap(s, x0, inv):
        """Rewrite x0's route references through inv[kind] (B, S): old slot -> new slot."""
        B = len(x0)
        table = np.zeros((B, 3, 16), dtype=int)  # (pair, kind, old slot) -> new slot
        for k, kind in enumerate(SLOTTED): table[:, k, :inv[kind].shape[1]] = inv[kind]
        for r in s.refs:
            K, cols = r["K"], r["cols"]
            old = np.clip(np.floor(x0[:, cols] * K).astype(int), 0, K - 1)  # (B, routes)
            kind = r["kind"][old]
            moved = table[np.arange(B)[:, None], np.maximum(kind, 0), r["slot"][old]]
            new = np.where(kind >= 0, r["lookup"][np.maximum(kind, 0), moved, r["aid"][old]], old)
            x0[:, cols] = (new + 0.5) / K

    def match(s, x0, x1):
        """x0 reordered part by part to line up with x1 (both (B, D), numpy). Returns a new x0."""
        x0 = x0.copy(); B = len(x0)
        inv = {}
        for kind in SLOTTED + ["route"]:
            if kind == "route": s._remap(x0, inv)
            idx = s.kinds[kind]
            a, b = x0[:, idx], x1[:, idx]  # (B, S, w)
            cost = ((a[:, :, None, :] - b[:, None, :, :]) ** 2).sum(-1)  # (B, S old, S new)
            perm = np.empty((B, len(idx)), dtype=int)
            for i in range(B):
                r, c = linear_sum_assignment(cost[i]); perm[i, c] = r  # new slot c takes old slot r
            x0[:, idx] = a[np.arange(B)[:, None], perm]
            inv[kind] = np.argsort(perm, axis=1)
        return x0
