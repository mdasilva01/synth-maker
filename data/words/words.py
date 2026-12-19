"""Which of Foliage's words is a prompt word closest to?

Each prompt is scored against Foliage's own words (Types, Characters, Motions,
Qualities, Densities, FX variants, distortion types, waves) two ways:
  sharpened: softmax of cosine similarity at temperature 0.05;
  blend:     the non-negative mix of Foliage word vectors that best rebuilds it.

  python words.py fasttext <zip> bee "angry bee" ...
  python words.py minilm bee "angry bee" ...

fasttext: wiki-news-300d-1M.vec.zip from
  https://dl.fbaipublicfiles.com/fasttext/vectors-english/ (682 MB, no subwords).
  The shared direction of common words is removed (mean and top 3 principal
  components of the 50k most common), which stops two-word names becoming hubs.
minilm: sentence-transformers/all-MiniLM-L6-v2 from the Hugging Face cache,
  mean-pooled. Set USE_TF=0 if TensorFlow is installed.
Phrases are averaged word by word for fastText and embedded whole for MiniLM.
"""
import subprocess
import sys

import numpy as np
from scipy.optimize import nnls

VOCAB = ["lead", "pad", "bass", "pluck", "riser", "downlifter", "drone",
         "neutral", "metallic", "dreamy", "dark", "bright", "gritty", "hollow", "buzzy", "thick", "warm", "glassy",
         "still", "subtle", "pulse", "wobble", "vibrato", "chaotic", "clean", "balanced", "industrial",
         "lean", "focused", "layered", "unison", "stacked", "swarm",
         "noise wash", "saw fall", "sine sweep", "supersaw", "glass", "sub drop", "tape stop", "saw bed", "wind",
         "shimmer", "dark rumble", "soft clip", "hard clip", "foldback", "fuzz",
         "sine", "saw", "square", "triangle", "piercing"]


def fasttext(path, queries):
    need = {w for p in VOCAB + queries for w in p.split()}
    common, found = [], {}
    proc = subprocess.Popen(["unzip", "-p", path], stdout=subprocess.PIPE, text=True)
    next(proc.stdout)
    for i, line in enumerate(proc.stdout):
        word, rest = line.split(" ", 1)
        if i < 50000 or word in need:
            v = np.array(rest.split(), dtype=np.float32)
            if i < 50000: common.append(v)
            found.setdefault(word, v)
    proc.wait()
    common = np.stack(common)
    mean = common.mean(0)
    top = np.linalg.svd(common - mean, full_matrices=False)[2][:3]

    def clean(v):
        v = v - mean
        v = v - top.T @ (top @ v)
        return v / np.linalg.norm(v)

    def embed(phrase):
        parts = [clean(found[w]) for w in phrase.split() if w in found]
        return None if not parts else np.mean(parts, 0) / np.linalg.norm(np.mean(parts, 0))

    return embed


def minilm():
    import torch
    from transformers import AutoModel, AutoTokenizer
    name = "sentence-transformers/all-MiniLM-L6-v2"
    tok = AutoTokenizer.from_pretrained(name, local_files_only=True)
    model = AutoModel.from_pretrained(name, local_files_only=True)

    def embed(phrase):
        batch = tok([phrase], return_tensors="pt")
        with torch.no_grad():
            out = model(**batch).last_hidden_state[0].mean(0).numpy()
        return out / np.linalg.norm(out)

    return embed


def main():
    kind, args = sys.argv[1], sys.argv[2:]
    embed = fasttext(args[0], args[1:]) if kind == "fasttext" else minilm()
    queries = args[1:] if kind == "fasttext" else args
    vocab = [w for w in VOCAB if embed(w) is not None]
    print("not in the vectors:", ", ".join(w for w in VOCAB if w not in vocab) or "none")
    V = np.stack([embed(w) for w in vocab])
    for q in queries:
        x = embed(q)
        if x is None:
            print(f"{q:12s} not in the vectors")
            continue
        w = np.exp(V @ x / 0.05)
        w /= w.sum()
        c = nnls(V.T, x)[0]
        sharp = ", ".join(f"{vocab[i]} {w[i]:.2f}" for i in np.argsort(-w)[:5] if w[i] >= .01)
        blend = ", ".join(f"{vocab[i]} {c[i] / c.sum():.2f}" for i in np.argsort(-c)[:6] if c[i] > 1e-3)
        print(f"{q:12s} sharpened: {sharp}\n{'':12s} blend:     {blend}")


main()
