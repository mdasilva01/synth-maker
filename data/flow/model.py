"""The flow and judge networks (train.py trains them, inspect.py reads them)."""
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F


def tfeat(t):
    f = torch.arange(16, device=t.device, dtype=torch.float32)
    a = t[:, None] * (2 ** f[None]) * np.pi / 8
    return torch.cat([a.sin(), a.cos()], 1)


class Flow(nn.Module):
    """Velocity at (x, t) given the words; each word's last index means "left free"."""
    def __init__(s, D, K, h=512):
        super().__init__()
        s.emb = nn.ModuleList([nn.Embedding(k + 1, 64) for k in K])
        s.net = nn.Sequential(nn.Linear(D + 32 + 64 * len(K), h), nn.SiLU(), *[m for _ in range(3) for m in (nn.Linear(h, h), nn.SiLU())], nn.Linear(h, D))

    def forward(s, x, t, c):
        return s.net(torch.cat([x, tfeat(t)] + [e(c[:, i]) for i, e in enumerate(s.emb)], 1))


class Judge(nn.Module):
    """Each word's probabilities from positions alone."""
    def __init__(s, D, K, h=256):
        super().__init__()
        s.body = nn.Sequential(nn.Linear(D, h), nn.SiLU(), nn.Linear(h, h), nn.SiLU())
        s.heads = nn.ModuleList([nn.Linear(h, k) for k in K])

    def forward(s, x):
        z = s.body(x)
        return [hd(z) for hd in s.heads]


class TokenFlow(nn.Module):
    """The flow over parts: one token per part (global, oscillators, LFOs,
    envelopes, routes) plus one for time and the words. Each kind has one
    encoder and one decoder shared by its slots; attention lets parts see
    each other. A route's source, target and via are added to its token as
    the slot embedding of the part they name, so attention can find it."""

    def __init__(s, D, K, parts, h=128, layers=6, heads=4):
        super().__init__()
        s.D, s.order = D, ["global", "osc", "lfo", "env", "route"]
        for kind in s.order: s.register_buffer(f"idx_{kind}", torch.tensor(parts.kinds[kind]))
        width = {kind: parts.kinds[kind].shape[1] for kind in s.order}
        s.enc = nn.ModuleDict({k: nn.Linear(width[k], h) for k in s.order})
        s.dec = nn.ModuleDict({k: nn.Sequential(nn.Linear(h, h), nn.GELU(), nn.Linear(h, width[k])) for k in s.order})
        # Slot embeddings: one table for the parts routes can name (osc, lfo, env), one per other kind.
        s.slots = {k: parts.kinds[k].shape[0] for k in s.order}
        s.offset = {"osc": 0, "lfo": s.slots["osc"], "env": s.slots["osc"] + s.slots["lfo"]}
        s.named = nn.Embedding(s.offset["env"] + s.slots["env"], h)
        s.route_slot = nn.Embedding(s.slots["route"], h)
        s.glob = nn.Parameter(torch.zeros(1, 1, h))
        s.labels = nn.ModuleList([nn.Embedding(k + 1, h) for k in K])
        s.time = nn.Linear(32, h)
        # Route links: each option's own embedding plus the named slot's.
        s.links = nn.ModuleList()
        for i, (kind, slot, Kopt) in enumerate(parts.link):
            s.links.append(nn.Embedding(Kopt, h))
            named = np.where(kind >= 0, np.array([s.offset[["osc", "lfo", "env"][k]] if k >= 0 else 0 for k in kind]) + slot, -1)
            s.register_buffer(f"named_{i}", torch.tensor(named))
            s.register_buffer(f"cols_{i}", torch.tensor(parts.refs[i]["cols"]))
        layer = nn.TransformerEncoderLayer(h, heads, 4 * h, dropout=0.0, activation="gelu", batch_first=True, norm_first=True)
        s.tf = nn.TransformerEncoder(layer, layers)
        s.out_norm = nn.LayerNorm(h)


    def layers(s, z):
        """s.tf's layers, written out: same weights and result, but plain
        matmul attention runs about 20% faster on Apple's GPU than nn.TransformerEncoder."""
        B, T, H = z.shape
        for L in s.tf.layers:
            a = L.self_attn; nh = a.num_heads
            q, k, v = F.linear(L.norm1(z), a.in_proj_weight, a.in_proj_bias).view(B, T, 3, nh, H // nh).permute(2, 0, 3, 1, 4)
            z = z + a.out_proj((torch.softmax(q @ k.transpose(-1, -2) / (H // nh) ** 0.5, -1) @ v).transpose(1, 2).reshape(B, T, H))
            z = z + L.linear2(F.gelu(L.linear1(L.norm2(z))))
        return z

    def forward(s, x, t, c):
        B = len(x)
        te = s.time(tfeat(t))
        cond = te + sum(e(c[:, i]) for i, e in enumerate(s.labels))
        tokens = [cond[:, None]]
        for kind in s.order:
            idx = getattr(s, f"idx_{kind}")
            h = s.enc[kind](x[:, idx]) + te[:, None]
            if kind == "global": h = h + s.glob
            elif kind == "route":
                h = h + s.route_slot.weight[None]
                for i, emb in enumerate(s.links):
                    cols, named = getattr(s, f"cols_{i}"), getattr(s, f"named_{i}")
                    o = (x[:, cols] * emb.num_embeddings).floor().long().clamp(0, emb.num_embeddings - 1)
                    n = named[o]
                    h = h + emb(o) + torch.where((n >= 0)[..., None], s.named.weight[n.clamp(min=0)], torch.zeros((), device=x.device))
            else: h = h + s.named.weight[s.offset[kind]:s.offset[kind] + s.slots[kind]][None]
            tokens.append(h)
        z = s.out_norm(s.layers(torch.cat(tokens, 1)))
        out = torch.zeros(B, s.D, device=x.device)
        at = 1
        for kind in s.order:
            n = s.slots[kind]
            idx = getattr(s, f"idx_{kind}")
            out[:, idx.reshape(-1)] = s.dec[kind](z[:, at:at + n]).reshape(B, -1)
            at += n
        return out
