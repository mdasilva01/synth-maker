"""Does part of speech sway the sentence box's weights (data/flow/words_server.py)?

Each anchor word is compared with sentences in MiniLM space. "wobbling" should
land where "wobble" and "wobbly" land: the same idea, another part of speech.
Three versions:
  plain:  each anchor is its word alone (as the helper started);
  forms:  each anchor is the mean of its word forms (adjective, noun, verb, ...);
  forms + k: and the k directions that carry part of speech are projected out
          of every embedding. They're learned from word families that have
          nothing to do with sound (happy, happiness, happily, ...): each form's
          offset from its family's mean, top principal components.
Scores, over families of query forms the projection never saw:
  spread: mean total-variation distance between the weights of two forms of
          the same family (0 = identical weights; lower is better);
  no-anchor: the spread over the sound families with no anchor of their own
          (growl, screech, ...), where an anchor's forms can't help directly;
  apart:  the same between forms of different families (should stay high);
  hit:    share of query forms whose top word is the family's own anchor.
  USE_TF=0 python data/words/pos.py
"""
import json
import numpy as np, torch
from transformers import AutoModel, AutoTokenizer

name = "sentence-transformers/all-MiniLM-L6-v2"
tok, model = AutoTokenizer.from_pretrained(name, local_files_only=True), AutoModel.from_pretrained(name, local_files_only=True).eval()


def embed(texts):
    batch = tok(texts, return_tensors="pt", padding=True)
    with torch.no_grad(): h = model(**batch).last_hidden_state
    m = batch["attention_mask"][..., None].float()
    v = ((h * m).sum(1) / m.sum(1)).numpy()
    return v / np.linalg.norm(v, axis=1, keepdims=True)


# Every form of each anchor word (data/flow/words_server.py keeps the same table).
FORMS = json.load(open("data/flow/anchor_forms.json"))
# Families of forms for learning the part-of-speech directions: none are anchor words.
FIT = [w.split("/") for w in """happy/happiness/happily anger/angry/angrily beauty/beautiful/beautifully danger/dangerous/dangerously
care/careful/carefully/caring joy/joyful/joyfully/joy soft/softly/softness/soften loud/loudly/loudness slow/slowly/slowness/slowing
smooth/smoothly/smoothness/smoothing sharp/sharply/sharpness/sharpen heavy/heavily/heaviness light/lightly/lighten/lightness
wide/widely/width/widen deep/deeply/depth/deepen rough/roughly/roughness sweet/sweetly/sweetness/sweeten cold/coldly/coldness
fear/fearful/fearfully/fearing hope/hopeful/hopefully/hoping play/playful/playing/playfully move/moving/movement/moved
shine/shiny/shining/shone noise/noisy/noisily color/colorful/colorfully/coloring power/powerful/powerfully/empower
peace/peaceful/peacefully calm/calmly/calmness/calming strong/strength/strongly/strengthen quick/quickly/quickness/quicken
sleep/sleepy/sleeping/sleepily rain/rainy/raining/rained sing/singing/sang/singer dance/dancing/danced/dancer
grow/growing/growth/grown rest/restful/resting/restless wonder/wonderful/wondering/wonderfully bold/boldly/boldness
gentle/gently/gentleness fresh/freshly/freshness/freshen sad/sadly/sadness/sadden free/freely/freedom/freeing""".split()]
# Query families: the anchors' own ideas, then sound ideas with no anchor (spread/apart only).
QUERY = [f.split("/") for f in """wobble/wobbly/wobbling/wobbles buzz/buzzy/buzzing/buzzes pulse/pulsing/pulsating/pulses
glass/glassy/glassiness metal/metallic/metallically dream/dreamy/dreaming/dreamily chaos/chaotic/chaotically
darkness/dark/darken/darkly warmth/warm/warming/warmly thickness/thick/thicken/thickly grit/gritty/grittiness
hollow/hollowness/hollowed swarm/swarming/swarms layer/layered/layering/layers focus/focused/focusing
clean/cleanly/cleanness vibrate/vibrating/vibration stillness/still/stilled subtlety/subtle/subtly bright/brightness/brighten/brightly
growl/growling/growly/growled screech/screeching/screechy whisper/whispering/whispery rumble/rumbling/rumbly
sparkle/sparkling/sparkly shake/shaking/shaky hum/humming/hummed crackle/crackling/crackly""".split()]
OWN = {"wobble": "wobble", "buzz": "buzzy", "pulse": "pulse", "glass": "glassy", "metal": "metallic", "dream": "dreamy", "chaos": "chaotic",
       "darkness": "dark", "warmth": "warm", "thickness": "thick", "grit": "gritty", "hollow": "hollow", "swarm": "swarm", "layer": "layered",
       "focus": "focused", "clean": "clean", "vibrate": "vibrato", "stillness": "still", "subtlety": "subtle", "bright": "bright"}

anchors = list(FORMS)
fit_vecs = [embed(f) for f in FIT]
offsets = np.concatenate([v - v.mean(0) for v in fit_vecs])
directions = np.linalg.svd(offsets, full_matrices=False)[2]


def project(V, k):
    if k: V = V - (V @ directions[:k].T) @ directions[:k]
    return V / np.linalg.norm(V, axis=-1, keepdims=True)


def weights(q, A, temperature=0.05):
    s = q @ A.T
    w = np.exp((s - s.max(-1, keepdims=True)) / temperature)
    return w / w.sum(-1, keepdims=True)


plain = embed(anchors)
forms = np.stack([embed(FORMS[a]).mean(0) for a in anchors])
queries = [embed(f) for f in QUERY]
print(f"{'version':12} {'spread':>7} {'no-anchor':>10} {'apart':>7} {'ratio':>6} {'hit':>5}   (spread lower = less part of speech; apart should stay high)")
for label, A, k in [("plain", plain, 0), ("forms", forms, 0), *[(f"forms + {k}", forms, k) for k in (3, 6, 10, 15, 25)]]:
    A = project(A, k)
    W = [weights(project(q, k), A) for q in queries]
    tv = lambda a, b: 0.5 * np.abs(a - b).sum()
    spread = np.mean([tv(w[i], w[j]) for w in W for i in range(len(w)) for j in range(i + 1, len(w))])
    spread_new = np.mean([tv(w[i], w[j]) for f, w in zip(QUERY, W) if f[0] not in OWN for i in range(len(w)) for j in range(i + 1, len(w))])
    apart = np.mean([tv(W[f][i], W[g][j]) for f in range(len(W)) for g in range(f + 1, len(W)) for i in range(len(W[f])) for j in range(len(W[g]))])
    hits = [anchors[int(np.argmax(w))] == OWN[f[0]] for f, ws in zip(QUERY, W) if f[0] in OWN for w in ws]
    print(f"{label:12} {spread:7.3f} {spread_new:10.3f} {apart:7.3f} {apart / spread:6.2f} {np.mean(hits):5.0%}")

print("\nsentences, top words (plain -> forms + 10):")
for text in ["an angry bee", "a warm dreamy pad that slowly wobbles", "it wobbles", "wobbling", "a buzzing swarm", "the sound of glass breaking", "thunder"]:
    out = []
    for A, k in [(plain, 0), (forms, 10)]:
        w = weights(project(embed([text]), k)[0], project(A, k))
        out.append(", ".join(f"{anchors[i]} {w[i]:.0%}" for i in np.argsort(-w)[:3]))
    print(f"  {text:38} {out[0]:40} -> {out[1]}")
