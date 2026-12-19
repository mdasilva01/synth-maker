"""The listening page's sentence box: any sentence as a weighted mix of the
flow's anchor words (every word the run was trained on for Character, Motion,
Quality and Density). MiniLM (all-MiniLM-L6-v2, from the Hugging Face cache)
embeds the sentence and each anchor word; the mix is a weight on every anchor
word, the softmax of their cosine similarities at temperature 0.05 (data/words'
"sharpened" weights), summing to 1.
Part of speech is kept out of it (data/words/pos.py measured this): each anchor
is the mean of all its forms (anchor_forms.json: wobble, wobbly, wobbling, ...),
and the 10 directions that carry part of speech, learned from word families
unrelated to sound (happy, happiness, happily, ...), are projected out of
every embedding. Forms of one idea then get weights 45% closer to each other.
It also names a Type (anchor_forms.json's _types: bass, pad, ...) when the
sentence clearly says one: similarity at least .45 and .10 ahead of the next;
otherwise the page keeps the Type it has. Types can't be blended, so it's one.
  USE_TF=0 python data/flow/words_server.py [run]     (listens on 127.0.0.1:8788)
  POST {"text": "a warm pad"} -> {"mix": [{"axis", "word", "weight", "similarity"}], "type": {"word", "similarity", "margin", "sure"}}
"""
import json, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import numpy as np, torch
from transformers import AutoModel, AutoTokenizer

RUN = sys.argv[1] if len(sys.argv) > 1 else "flat-audible"
options = json.load(open(f"data/flow/out/runs/{RUN}/weights.json"))["options"]
ANCHORS = [(a, w) for a in ["character", "motion", "quality", "density"] for w in options[a]]
name = "sentence-transformers/all-MiniLM-L6-v2"
tok, model = AutoTokenizer.from_pretrained(name, local_files_only=True), AutoModel.from_pretrained(name, local_files_only=True).eval()


def embed(texts):
    batch = tok(texts, return_tensors="pt", padding=True)
    with torch.no_grad(): h = model(**batch).last_hidden_state
    m = batch["attention_mask"][..., None].float()
    v = ((h * m).sum(1) / m.sum(1)).numpy()
    return v / np.linalg.norm(v, axis=1, keepdims=True)


# The part-of-speech directions: each form's offset from its family's mean, top 10 principal components.
FIT = """happy/happiness/happily anger/angry/angrily beauty/beautiful/beautifully danger/dangerous/dangerously
care/careful/carefully/caring joy/joyful/joyfully/joy soft/softly/softness/soften loud/loudly/loudness slow/slowly/slowness/slowing
smooth/smoothly/smoothness/smoothing sharp/sharply/sharpness/sharpen heavy/heavily/heaviness light/lightly/lighten/lightness
wide/widely/width/widen deep/deeply/depth/deepen rough/roughly/roughness sweet/sweetly/sweetness/sweeten cold/coldly/coldness
fear/fearful/fearfully/fearing hope/hopeful/hopefully/hoping play/playful/playing/playfully move/moving/movement/moved
shine/shiny/shining/shone noise/noisy/noisily color/colorful/colorfully/coloring power/powerful/powerfully/empower
peace/peaceful/peacefully calm/calmly/calmness/calming strong/strength/strongly/strengthen quick/quickly/quickness/quicken
sleep/sleepy/sleeping/sleepily rain/rainy/raining/rained sing/singing/sang/singer dance/dancing/danced/dancer
grow/growing/growth/grown rest/restful/resting/restless wonder/wonderful/wondering/wonderfully bold/boldly/boldness
gentle/gently/gentleness fresh/freshly/freshness/freshen sad/sadly/sadness/sadden free/freely/freedom/freeing""".split()
offsets = np.concatenate([v - v.mean(0) for v in (embed(f.split("/")) for f in FIT)])
POS = np.linalg.svd(offsets, full_matrices=False)[2][:10]


def meaning(V):
    V = V - (V @ POS.T) @ POS
    return V / np.linalg.norm(V, axis=-1, keepdims=True)


FORMS = json.load(open("data/flow/anchor_forms.json"))
E = meaning(np.stack([embed(FORMS[w]).mean(0) for _, w in ANCHORS]))
TYPES = list(FORMS["_types"])
TE = meaning(np.stack([embed(FORMS["_types"][t]).mean(0) for t in TYPES]))


def kind(text):
    s = TE @ meaning(embed([text]))[0]; o = np.argsort(-s)
    return {"word": TYPES[o[0]], "similarity": round(float(s[o[0]]), 3), "margin": round(float(s[o[0]] - s[o[1]]), 3), "sure": bool(s[o[0]] >= 0.45 and s[o[0]] - s[o[1]] >= 0.1)}


def mix(text, temperature=0.05):
    sim = E @ meaning(embed([text]))[0]
    w = np.exp((sim - sim.max()) / temperature); w /= w.sum()
    return [{"axis": ANCHORS[i][0], "word": ANCHORS[i][1], "weight": round(float(w[i]), 4), "similarity": round(float(sim[i]), 3)} for i in np.argsort(-w)]


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, body=b""):
        self.send_response(code)
        self.send_header("Access-Control-Allow-Origin", "*"); self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(body)

    def do_OPTIONS(self): self._send(204)
    def do_GET(self): self._send(200, b'{"ok": true}')  # the page checks the helper is up

    def do_POST(self):
        text = json.loads(self.rfile.read(int(self.headers["Content-Length"])))["text"].strip()
        self._send(200, json.dumps({"text": text, "mix": mix(text) if text else [], "type": kind(text) if text else None}).encode())

    def log_message(self, *args): pass


if __name__ == "__main__":
    print("anchor words:", len(ANCHORS), "· listening on http://127.0.0.1:8788", flush=True)
    ThreadingHTTPServer(("127.0.0.1", 8788), Handler).serve_forever()
