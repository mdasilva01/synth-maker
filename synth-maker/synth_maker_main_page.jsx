import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Play, Pause, SlidersHorizontal, Waves, Sigma, Keyboard, Save, RotateCcw, Sparkles, Plus, X } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

const waveTypes = ["sine", "saw", "square", "triangle", "custom"];

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function getWaveY(type, x, harmonics, morph) {
  const t = x * Math.PI * 2;
  if (type === "sine") return Math.sin(t);
  if (type === "saw") {
    let y = 0;
    for (let n = 1; n <= 12; n++) y += Math.sin(n * t) / n;
    return -(2 / Math.PI) * y;
  }
  if (type === "square") {
    let y = 0;
    for (let n = 1; n <= 12; n += 2) y += Math.sin(n * t) / n;
    return (4 / Math.PI) * y;
  }
  if (type === "triangle") {
    let y = 0;
    for (let k = 0; k < 8; k++) {
      const n = 2 * k + 1;
      y += ((-1) ** k) * Math.sin(n * t) / (n * n);
    }
    return (8 / (Math.PI * Math.PI)) * y;
  }

  let y = 0;
  harmonics.forEach((amp, i) => {
    const n = i + 1;
    y += amp * Math.sin(n * t + morph * n * 0.15);
  });
  const normalizer = Math.max(1, harmonics.reduce((a, b) => a + Math.abs(b), 0));
  return y / normalizer;
}

function Waveform({ type, harmonics, amplitude, phase, morph }) {
  const path = useMemo(() => {
    const width = 720;
    const height = 220;
    const mid = height / 2;
    const points = [];
    for (let i = 0; i <= 220; i++) {
      const xNorm = i / 220;
      const shifted = (xNorm + phase / 360) % 1;
      const y = getWaveY(type, shifted, harmonics, morph) * amplitude;
      const x = xNorm * width;
      const py = mid - y * 76;
      points.push(`${x.toFixed(2)},${py.toFixed(2)}`);
    }
    return `M ${points.join(" L ")}`;
  }, [type, harmonics, amplitude, phase, morph]);

  const gridLines = [0, 1, 2, 3, 4, 5];

  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-black/40 p-4 shadow-2xl">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(120,120,255,0.25),transparent_35%),linear-gradient(135deg,rgba(255,255,255,0.08),transparent_35%)]" />
      <svg viewBox="0 0 720 220" className="relative h-[220px] w-full">
        {gridLines.map((line) => (
          <line key={`v-${line}`} x1={(line / 5) * 720} x2={(line / 5) * 720} y1="0" y2="220" stroke="rgba(255,255,255,0.08)" />
        ))}
        {[30, 70, 110, 150, 190].map((y) => (
          <line key={`h-${y}`} x1="0" x2="720" y1={y} y2={y} stroke="rgba(255,255,255,0.08)" />
        ))}
        <line x1="0" x2="720" y1="110" y2="110" stroke="rgba(255,255,255,0.18)" />
        <motion.path
          d={path}
          fill="none"
          stroke="url(#waveGradient)"
          strokeWidth="5"
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.8, ease: "easeOut" }}
        />
        <defs>
          <linearGradient id="waveGradient" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="#a78bfa" />
            <stop offset="45%" stopColor="#22d3ee" />
            <stop offset="100%" stopColor="#f0abfc" />
          </linearGradient>
        </defs>
      </svg>
      <div className="relative mt-3 flex items-center justify-between text-xs text-white/50">
        <span>time t</span>
        <span>amplitude y(t)</span>
      </div>
    </div>
  );
}

function ControlSlider({ label, value, min, max, step = 1, unit = "", onChange }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <span className="text-white/70">{label}</span>
        <span className="rounded-full bg-white/10 px-2 py-1 text-xs text-white/80">{value}{unit}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-cyan-300"
      />
    </div>
  );
}

function HarmonicBar({ index, value, onChange }) {
  return (
    <div className="flex items-end gap-1">
      <div className="flex h-32 w-8 items-end rounded-full bg-white/5 p-1">
        <motion.div
          className="w-full rounded-full bg-gradient-to-t from-violet-400 to-cyan-300"
          animate={{ height: `${clamp(value, 0, 1) * 100}%` }}
        />
      </div>
      <input
        aria-label={`harmonic ${index + 1}`}
        type="range"
        min="0"
        max="1"
        step="0.01"
        value={value}
        onChange={(e) => onChange(index, Number(e.target.value))}
        className="hidden"
      />
    </div>
  );
}

function MiniKey({ label, active }) {
  return (
    <motion.button
      whileTap={{ scale: 0.96 }}
      className={`h-20 flex-1 rounded-b-xl border border-white/10 text-xs ${active ? "bg-cyan-300 text-slate-950" : "bg-white/90 text-slate-900"}`}
    >
      {label}
    </motion.button>
  );
}

export default function SynthMakerMainPage() {
  const [playing, setPlaying] = useState(false);
  const [waveType, setWaveType] = useState("custom");
  const [frequency, setFrequency] = useState(220);
  const [amplitude, setAmplitude] = useState(0.72);
  const [phase, setPhase] = useState(0);
  const [detune, setDetune] = useState(0);
  const [morph, setMorph] = useState(3);
  const [filterCutoff, setFilterCutoff] = useState(3200);
  const [resonance, setResonance] = useState(0.8);
  const [attack, setAttack] = useState(0.04);
  const [decay, setDecay] = useState(0.18);
  const [sustain, setSustain] = useState(0.62);
  const [release, setRelease] = useState(0.35);
  const [harmonics, setHarmonics] = useState([1, 0.55, 0.25, 0.15, 0.08, 0.05, 0.02, 0.01]);

  const updateHarmonic = (index, nextValue) => {
    setHarmonics((current) => current.map((value, i) => (i === index ? nextValue : value)));
  };

  const equation = waveType === "custom"
    ? `y(t) = ${amplitude.toFixed(2)} · Σ Aₙ sin(2π · n · ${frequency}t + φₙ)`
    : `y(t) = ${amplitude.toFixed(2)} · ${waveType}(${frequency}Hz · t + ${phase}°)`;

  return (
    <main className="min-h-screen bg-slate-950 p-4 text-white md:p-6">
      <div className="mx-auto grid max-w-7xl gap-4 lg:grid-cols-[280px_1fr_330px]">
        <aside className="space-y-4">
          <Card className="border-white/10 bg-white/[0.06] text-white shadow-2xl backdrop-blur">
            <CardContent className="p-5">
              <div className="mb-5 flex items-center gap-3">
                <div className="rounded-2xl bg-cyan-300/20 p-3 text-cyan-200">
                  <Waves size={22} />
                </div>
                <div>
                  <h1 className="text-xl font-semibold tracking-tight">Fourier Foundry</h1>
                  <p className="text-xs text-white/50">Build a synth from math upward.</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button onClick={() => setPlaying(!playing)} className="rounded-2xl bg-cyan-300 text-slate-950 hover:bg-cyan-200">
                  {playing ? <Pause className="mr-2 h-4 w-4" /> : <Play className="mr-2 h-4 w-4" />}
                  {playing ? "Stop" : "Play"}
                </Button>
                <Button variant="secondary" className="rounded-2xl bg-white/10 text-white hover:bg-white/20">
                  <Save className="mr-2 h-4 w-4" /> Save
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="border-white/10 bg-white/[0.06] text-white backdrop-blur">
            <CardContent className="space-y-4 p-5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-medium"><SlidersHorizontal size={18} /> Oscillator</h2>
                <button className="rounded-full bg-white/10 p-2 text-white/60 hover:text-white"><RotateCcw size={14} /></button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {waveTypes.map((type) => (
                  <button
                    key={type}
                    onClick={() => setWaveType(type)}
                    className={`rounded-2xl px-3 py-2 text-sm capitalize transition ${waveType === type ? "bg-cyan-300 text-slate-950" : "bg-white/10 text-white/70 hover:bg-white/15"}`}
                  >
                    {type}
                  </button>
                ))}
              </div>

              <ControlSlider label="Frequency" value={frequency} min={40} max={880} unit=" Hz" onChange={setFrequency} />
              <ControlSlider label="Amplitude" value={amplitude} min={0} max={1} step={0.01} onChange={setAmplitude} />
              <ControlSlider label="Phase" value={phase} min={0} max={360} unit="°" onChange={setPhase} />
              <ControlSlider label="Detune" value={detune} min={-1200} max={1200} unit=" cents" onChange={setDetune} />
              <ControlSlider label="Morph" value={morph} min={0} max={10} step={0.1} onChange={setMorph} />
            </CardContent>
          </Card>
        </aside>

        <section className="space-y-4">
          <Card className="overflow-hidden border-white/10 bg-white/[0.05] text-white shadow-2xl backdrop-blur">
            <CardContent className="p-5">
              <div className="mb-4 flex flex-col justify-between gap-3 md:flex-row md:items-center">
                <div>
                  <p className="text-xs uppercase tracking-[0.35em] text-cyan-200/80">patch canvas</p>
                  <h2 className="mt-1 text-3xl font-semibold tracking-tight">Design the sound, see the equation.</h2>
                </div>
                <div className="rounded-2xl border border-white/10 bg-black/30 px-4 py-3 font-mono text-sm text-cyan-100 shadow-inner">
                  {equation}
                </div>
              </div>

              <Waveform type={waveType} harmonics={harmonics} amplitude={amplitude} phase={phase} morph={morph} />
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card className="border-white/10 bg-white/[0.06] text-white backdrop-blur">
              <CardContent className="p-5">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 font-medium"><Sigma size={18} /> Harmonic mixer</h2>
                  <span className="rounded-full bg-white/10 px-2 py-1 text-xs text-white/50">A₁...A₈</span>
                </div>
                <div className="flex items-end justify-between gap-3 rounded-2xl bg-black/25 p-4">
                  {harmonics.map((value, i) => (
                    <button key={i} onClick={() => updateHarmonic(i, value > 0.05 ? Math.max(0, value - 0.15) : 1)} className="group text-center">
                      <HarmonicBar index={i} value={value} onChange={updateHarmonic} />
                      <div className="mt-2 text-xs text-white/45 group-hover:text-white">{i + 1}</div>
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-sm leading-relaxed text-white/50">
                  Each bar controls a sine component. Stacking them creates the final waveform and changes the tone.
                </p>
              </CardContent>
            </Card>

            <Card className="border-white/10 bg-white/[0.06] text-white backdrop-blur">
              <CardContent className="space-y-4 p-5">
                <h2 className="flex items-center gap-2 font-medium"><Sparkles size={18} /> Envelope</h2>
                <ControlSlider label="Attack" value={attack} min={0} max={1} step={0.01} unit="s" onChange={setAttack} />
                <ControlSlider label="Decay" value={decay} min={0} max={1} step={0.01} unit="s" onChange={setDecay} />
                <ControlSlider label="Sustain" value={sustain} min={0} max={1} step={0.01} onChange={setSustain} />
                <ControlSlider label="Release" value={release} min={0} max={2} step={0.01} unit="s" onChange={setRelease} />
              </CardContent>
            </Card>
          </div>

          <Card className="border-white/10 bg-white/[0.06] text-white backdrop-blur">
            <CardContent className="p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-medium"><Keyboard size={18} /> Test keyboard</h2>
                <span className="text-xs text-white/50">click notes to audition patch</span>
              </div>
              <div className="flex gap-1 rounded-2xl bg-black/30 p-3">
                {["C", "D", "E", "F", "G", "A", "B", "C"].map((note, i) => (
                  <MiniKey key={`${note}-${i}`} label={note} active={i === 2 && playing} />
                ))}
              </div>
            </CardContent>
          </Card>
        </section>

        <aside className="space-y-4">
          <Card className="border-white/10 bg-white/[0.06] text-white backdrop-blur">
            <CardContent className="space-y-4 p-5">
              <div className="flex items-center justify-between">
                <h2 className="font-medium">Patch chain</h2>
                <button className="rounded-full bg-white/10 p-2 text-white/70 hover:text-white"><Plus size={15} /></button>
              </div>

              {[
                ["Oscillator", `${waveType}, ${frequency} Hz`],
                ["Harmonic Mixer", "8 partials"],
                ["Envelope", `A ${attack}s / R ${release}s`],
                ["Filter", `LP ${filterCutoff} Hz`],
              ].map(([title, detail], index) => (
                <motion.div
                  key={title}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.04 }}
                  className="flex items-center justify-between rounded-2xl border border-white/10 bg-black/25 p-4"
                >
                  <div>
                    <p className="font-medium">{title}</p>
                    <p className="text-xs text-white/50">{detail}</p>
                  </div>
                  <button className="rounded-full p-2 text-white/35 hover:bg-white/10 hover:text-white"><X size={14} /></button>
                </motion.div>
              ))}
            </CardContent>
          </Card>

          <Card className="border-white/10 bg-white/[0.06] text-white backdrop-blur">
            <CardContent className="space-y-4 p-5">
              <h2 className="font-medium">Filter</h2>
              <div className="grid grid-cols-3 gap-2">
                {["low", "band", "high"].map((type, i) => (
                  <button key={type} className={`rounded-2xl px-3 py-2 text-sm ${i === 0 ? "bg-cyan-300 text-slate-950" : "bg-white/10 text-white/70"}`}>{type}</button>
                ))}
              </div>
              <ControlSlider label="Cutoff" value={filterCutoff} min={80} max={12000} unit=" Hz" onChange={setFilterCutoff} />
              <ControlSlider label="Resonance" value={resonance} min={0.1} max={10} step={0.1} onChange={setResonance} />
            </CardContent>
          </Card>

          <Card className="border-white/10 bg-white/[0.06] text-white backdrop-blur">
            <CardContent className="p-5">
              <h2 className="mb-3 font-medium">Math inspector</h2>
              <div className="space-y-3 rounded-2xl bg-black/30 p-4 font-mono text-sm text-white/75">
                <p>f = {frequency} Hz</p>
                <p>A = {amplitude.toFixed(2)}</p>
                <p>φ = {phase}°</p>
                <p>detune = {detune} cents</p>
                <p>partials = [{harmonics.map((h) => h.toFixed(2)).join(", ")}]</p>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-white/50">
                This panel should eventually explain what each parameter does to the sound and the plotted function.
              </p>
            </CardContent>
          </Card>
        </aside>
      </div>
    </main>
  );
}
