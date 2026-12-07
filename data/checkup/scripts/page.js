{
const D = JSON.parse(document.getElementById("data").textContent);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const col = { good: "var(--good)", ok: "var(--ok)", bad: "var(--bad)", none: "rgba(226,236,214,.13)" };
const tip = document.createElement("div"); tip.className = "tip"; document.body.appendChild(tip);
function showTip(e, html) { tip.innerHTML = html; tip.style.opacity = 1; const r = tip.getBoundingClientRect(); let x = e.pageX + 12, y = e.pageY + 12; if (x + r.width > window.scrollX + document.documentElement.clientWidth - 8) x = e.pageX - r.width - 12; tip.style.left = x + "px"; tip.style.top = y + "px"; }
function hideTip() { tip.style.opacity = 0; }
function fig(id, draw) { const box = document.getElementById(id); if (!box) return; const s = box.querySelector("svg"); const run = () => { try { draw(s, s.clientWidth, s.clientHeight); } catch (err) { console.error(id, err); } }; const ro = new ResizeObserver(run); ro.observe(s); }

// ---- the leaf field: every check-up sound, by Type, coloured by rating
const order = ["lead", "pad", "bass", "pluck", "kick", "snare", "clap", "hat", "cymbal", "tom", "rim", "perc", "riser", "downlifter", "impact", "zap", "drone"];
fig("leafField", (s, W) => {
  const cols = Math.max(2, Math.min(6, Math.floor(W / 165))), pw = W / cols, per = 10;
  const cell = Math.min(15, (pw - 14) / per), head = 22;
  const panels = order.map((t) => ({ t, items: D.field.filter((x) => x.type === t) }));
  const ph = (p) => head + Math.ceil(p.items.length / per) * cell + 14;
  const rowH = [];
  panels.forEach((p, i) => { const r = Math.floor(i / cols); rowH[r] = Math.max(rowH[r] || 0, ph(p)); });
  const total = rowH.reduce((a, b) => a + b, 0);
  if (Math.abs(s.parentElement.clientHeight - total) > 2) s.parentElement.style.height = total + "px";
  let out = "", y0 = 0;
  panels.forEach((p, i) => {
    const r = Math.floor(i / cols), c = i % cols;
    if (c === 0 && r > 0) y0 += rowH[r - 1];
    const x0 = c * pw;
    const rated = p.items.filter((x) => x.rating).length, good = p.items.filter((x) => x.rating === "good").length;
    out += `<text x="${x0}" y="${y0 + 14}">${p.t}</text><text x="${x0 + pw - 12}" y="${y0 + 14}" text-anchor="end" class="m">${rated ? Math.round((good / rated) * 100) + "% good" : "not rated"}</text>`;
    p.items.forEach((x, j) => {
      const cx = x0 + (j % per) * cell + cell / 2, cy = y0 + head + Math.floor(j / per) * cell + cell / 2, rr = cell * 0.4;
      out += `<path class="leaf" data-i="${esc(x.id)}" d="M${cx - rr} ${cy + rr}Q${cx - rr} ${cy - rr} ${cx + rr} ${cy - rr}Q${cx + rr} ${cy + rr} ${cx - rr} ${cy + rr}Z" fill="${col[x.rating || "none"]}"/>`;
    });
  });
  s.innerHTML = out;
  s.onmousemove = (e) => { const p = e.target.closest("path"); if (!p) return hideTip(); const x = D.field.find((f) => f.id === p.dataset.i); showTip(e, `<b>${esc(x.id.replaceAll(":", " · "))}</b><br>${x.rating ? esc(x.rating) : "not rated"}${x.tags.length ? " · " + esc(x.tags.join(", ")) : ""}${x.comment ? "<br>“" + esc(x.comment) + "”" : ""}`); };
  s.onmouseleave = hideTip;
});

// ---- dot rows of within-Type AUC (0..1, 0.5 = no difference)
function aucRows(tests, n = 6) {
  return `<div class="dots">${tests.slice(0, n).map((t) => {
    const c = t.verdict === "holds" ? "var(--good)" : t.verdict === "leans" ? "var(--ok)" : "rgba(226,236,214,.45)";
    const dir = t.auc >= 0.5 ? "higher" : "lower";
    return `<span title="${esc(t.label)}">${esc(t.label)}</span><span class="tr" title="Flagged sounds ${dir} than others of the same Type in ${Math.round(Math.max(t.auc, 1 - t.auc) * 100)}% of pairs"><span class="pt" style="left:${t.auc * 100}%;background:${c}"></span></span><span class="v">${t.auc.toFixed(2)}</span>`;
  }).join("")}</div>`;
}
document.querySelectorAll("[data-auc]").forEach((el) => { const [th, n, ...keys] = el.dataset.auc.split(","); let tests = D.themes[th]?.tests || []; if (keys.length) tests = keys.map((k) => tests.find((t) => t.feature === k)).filter(Boolean); el.innerHTML = aucRows(tests, Number(n)); });

// ---- spectra: lines of mean spectrum (dB below each sound's peak band)
function spectrum(s, W, H, series) {
  const m = { l: 40, r: 12, t: 10, b: 26 }, bands = D.specBands;
  const x = (i) => m.l + ((Math.log(bands[i]) - Math.log(bands[0])) / (Math.log(bands.at(-1)) - Math.log(bands[0]))) * (W - m.l - m.r);
  const y = (v) => m.t + (-v / 50) * (H - m.t - m.b);
  let out = "";
  for (const g of [0, -10, -20, -30, -40, -50]) out += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(g)}" y2="${y(g)}" stroke="rgba(226,236,214,.08)"/><text x="${m.l - 6}" y="${y(g) + 4}" text-anchor="end" class="m">${g}</text>`;
  for (const f of [100, 1000, 4000, 10000]) { const i = bands.findIndex((b) => b >= f); if (i < 0) continue; out += `<line x1="${x(i)}" x2="${x(i)}" y1="${m.t}" y2="${H - m.b}" stroke="rgba(226,236,214,.08)"/><text x="${x(i)}" y="${H - 8}" text-anchor="middle" class="m">${f >= 1000 ? f / 1000 + "k" : f}</text>`; }
  for (const se of series) {
    const pts = se.v.map((v, i) => (v == null ? null : [x(i), y(Math.max(-50, v))])).filter(Boolean);
    out += `<polyline fill="none" stroke="${se.c}" stroke-width="${se.w || 2}" ${se.dash ? 'stroke-dasharray="5 4"' : ""} points="${pts.map((p) => p.join(",")).join(" ")}"/>`;
  }
  s.innerHTML = out;
}
fig("specHigh", (s, W, H) => { const t = document.getElementById("specHighType").value; const d = D.spectraHigh[t]; spectrum(s, W, H, [{ v: d.others, c: "var(--sky)" }, { v: d.flagged, c: "var(--bad)", w: 2.5 }]); });
fig("specInd", (s, W, H) => { const t = document.getElementById("specIndType").value; const d = D.spectraIndustrial[t]; spectrum(s, W, H, [{ v: d.clean, c: "var(--sky)" }, { v: d.balanced, c: "var(--ok)", dash: 1 }, { v: d.industrial, c: "var(--bad)", w: 2.5 }]); });
for (const [sel, figId] of [["specHighType", "specHigh"], ["specIndType", "specInd"]]) {
  document.getElementById(sel)?.addEventListener("change", () => { const s = document.querySelector(`#${figId} svg`); s.style.width = "99.9%"; requestAnimationFrame(() => (s.style.width = "")); });
}

// ---- rows vs columns: ratio dot plot per pass
fig("rowsFig", (s, W, H) => {
  const rows = D.rowsCols.slice().sort((a, b) => a.ratio - b.ratio);
  const m = { l: W < 520 ? 118 : 150, r: 50, t: 8, b: 26 }, rh = (H - m.t - m.b) / rows.length;
  const xmax = Math.max(1.4, ...rows.map((r) => r.ratio)) * 1.05, x = (v) => m.l + (v / xmax) * (W - m.l - m.r);
  const comp = new Set(D.complainedRows);
  let out = `<line x1="${x(1)}" x2="${x(1)}" y1="${m.t}" y2="${H - m.b}" stroke="rgba(226,236,214,.35)" stroke-dasharray="4 4"/><text x="${x(1)}" y="${H - 8}" text-anchor="middle" class="m">rows = columns</text><text x="${m.l}" y="${H - 8}" class="m">0</text>`;
  rows.forEach((r, i) => {
    const y = m.t + i * rh + rh / 2, key = `${r.pass}:${r.type}`, c = comp.has(key) ? "var(--bad)" : r.group === "pitched" ? "var(--good)" : "var(--sky)";
    out += `<text x="${m.l - 8}" y="${y + 4}" text-anchor="end" ${comp.has(key) ? "" : 'class="m"'}>${r.type} · ${r.pass}</text><line x1="${m.l}" x2="${x(r.ratio)}" y1="${y}" y2="${y}" stroke="${c}" stroke-opacity=".35"/><circle cx="${x(r.ratio)}" cy="${y}" r="5" fill="${c}"><title>${key}: rows ${r.rowDist}, columns ${r.colDist}</title></circle><text x="${x(r.ratio) + 9}" y="${y + 4}" class="m">${r.ratio.toFixed(2)}</text>`;
  });
  s.innerHTML = out;
});

// ---- option-distance matrices for chosen pass:type
function matrix(el, key) {
  const r = D.rowsCols.find((x) => `${x.pass}:${x.type}` === key); if (!r) return;
  const all = r.matrix.flat().filter((v, i) => v > 0), max = Math.max(...all);
  el.innerHTML = `<table class="small"><tr><th></th>${r.options.map((o) => `<th>${esc(o)}</th>`).join("")}</tr>${r.options.map((a, i) => `<tr><th>${esc(a)}</th>${r.matrix[i].map((v, j) => i === j ? "<td></td>" : `<td class="n" style="background:rgba(110,164,212,${(v / max) * 0.55})">${v.toFixed(2)}</td>`).join("")}</tr>`).join("")}</table>`;
}
document.querySelectorAll("[data-matrix]").forEach((el) => matrix(el, el.dataset.matrix));

// ---- hiss: what each change removes
(function () {
  const el = document.getElementById("hissBars"); if (!el) return;
  const names = { noReverb: "Reverb off", noDelay: "Delay off", noChorus: "Chorus off", noNoise: "Noise off", noiseShort: "Noise 60% shorter", noiseDark: "Noise an octave darker", noCrush: "Bitcrush off" };
  let html = "";
  for (const t of ["clap", "snare", "perc", "rim", "hat", "cymbal", "tom"]) {
    const h = D.hiss[t]; if (!h) continue;
    html += `<h3 style="margin-top:14px">${t} <span class="mute small">(${h.full_hiss ? h.full_hiss.n : 0} sounds)</span></h3><div class="bars">`;
    for (const [k, label] of Object.entries(names)) {
      if (!h[k]) continue;
      const v = Math.max(0, Math.min(1, h[k].median));
      html += `<span>${label} <span class="mute small">(${h[k].n})</span></span><span><span class="b" style="display:block;width:${v * 100}%;background:${k.startsWith("noise") || k === "noNoise" ? "var(--ok)" : "var(--sky)"}"></span></span><span class="v">${Math.round(h[k].median * 100)}%</span>`;
    }
    html += "</div>";
  }
  el.innerHTML = html;
})();

// ---- seed vs option share
(function () {
  const el = document.getElementById("seedBars"); if (!el) return;
  const rows = D.seedEffects.filter((r) => r.seedShare != null).sort((a, b) => b.seedShare - a.seedShare);
  el.innerHTML = `<div class="bars" style="grid-template-columns:minmax(5.5em,7em) minmax(0,1fr) 7.5em">${rows.map((r) => `<span>${r.type}</span><span class="stackbar"><span style="width:${r.seedShare * 100}%;background:var(--ok)" title="seed ${Math.round(r.seedShare * 100)}%"></span><span style="width:${r.optionShare * 100}%;background:var(--sky)" title="Character ${Math.round(r.optionShare * 100)}%"></span></span><span class="v">${Math.round(r.seedShare * 100)}% · ${Math.round(r.optionShare * 100)}%</span>`).join("")}</div>`;
})();
function grid(el, type) {
  const r = D.seedEffects.find((x) => x.type === type); if (!r?.grid) return;
  const g = r.grid, c = (v) => (v == null ? "transparent" : v >= 1.75 ? "rgba(143,220,138,.5)" : v >= 1 ? "rgba(213,163,105,.5)" : "rgba(226,104,58,.6)");
  el.innerHTML = `<table class="small"><tr><th>${esc(type)}</th>${g.seeds.map((s) => `<th class="n">seed ${s}</th>`).join("")}</tr>${g.options.map((o, i) => `<tr><td>${esc(o)}</td>${g.values[i].map((v) => `<td class="n" style="background:${c(v)}">${v == null ? "" : v === 2 ? "good" : v === 1 ? "OK" : v === 0 ? "bad" : v}</td>`).join("")}</tr>`).join("")}</table>`;
}
document.querySelectorAll("[data-grid]").forEach((el) => grid(el, el.dataset.grid));

// ---- prediction
(function () {
  const el = document.getElementById("predBars"); if (!el) return;
  const rows = D.pred;
  const x = (v) => ((v - 0.3) / 0.7) * 100;
  el.innerHTML = `<div class="dots" style="grid-template-columns:minmax(8em,10em) minmax(0,1fr) 7em">${rows.map((p) => `<span>${esc(p.features)}</span><span class="tr" style="border:0;background:linear-gradient(90deg,transparent ${x(p.ci[0])}%,rgba(110,164,212,.35) ${x(p.ci[0])}%,rgba(110,164,212,.35) ${x(p.ci[1])}%,transparent ${x(p.ci[1])}%)"><span class="pt" style="left:${x(p.auc)}%;background:var(--sky)"></span></span><span class="v">${p.auc.toFixed(2)} (${p.ci[0].toFixed(2)}–${p.ci[1].toFixed(2)})</span>`).join("")}</div><p class="mute small">Scale runs from 0.3 to 1.0; the dashed line is chance (0.5). Shaded: 95% range.</p>`;
})();

// ---- vocabulary map: bright vs noisy
fig("vocabFig", (s, W, H) => {
  const v = D.vocab.filter((w) => w.n >= 1 && Number.isFinite(w.bright) && Number.isFinite(w.noisy));
  const m = { l: 34, r: 14, t: 14, b: 30 }, lim = 2.2;
  const x = (a) => m.l + ((Math.max(-lim, Math.min(lim, a)) + lim) / (2 * lim)) * (W - m.l - m.r);
  const y = (a) => m.t + (1 - (Math.max(-lim, Math.min(lim, a)) + lim) / (2 * lim)) * (H - m.t - m.b);
  let out = `<line x1="${x(0)}" x2="${x(0)}" y1="${m.t}" y2="${H - m.b}" stroke="rgba(226,236,214,.15)"/><line x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}" stroke="rgba(226,236,214,.15)"/>`;
  out += `<text x="${W - m.r}" y="${H - 8}" text-anchor="end" class="m">brighter →</text><text x="${m.l}" y="${H - 8}" class="m">← darker</text><text x="${m.l + 4}" y="${m.t + 10}" class="m">noisier ↑</text>`;
  const placed = [];
  for (const w of v.sort((a, b) => b.n - a.n)) {
    const cx = x(w.bright), cy = y(w.noisy);
    let ly = cy - 9; while (placed.some((p) => Math.abs(p.x - cx) < 60 && Math.abs(p.y - ly) < 14)) ly += 14;
    placed.push({ x: cx, y: ly });
    out += `<circle cx="${cx}" cy="${cy}" r="${3 + Math.sqrt(w.n) * 1.6}" fill="var(--ok)" fill-opacity=".55"><title>${esc(w.word)}: ${w.n} sound(s)</title></circle><text x="${cx}" y="${ly}" text-anchor="middle">${esc(w.word)}</text>`;
  }
  s.innerHTML = out;
});
// ---- names
{ const el = document.getElementById("names"); if (el) el.innerHTML = D.names.map((n) => `<span>${esc(n)}</span>`).join(""); }
}
