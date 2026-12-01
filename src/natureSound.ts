// Natural soundscapes made in the browser with Web Audio (no audio files, nothing to license):
// desert wind, sea waves, lake + birds, rain, desert night (crickets). Each one fades in and out.
export type Soundscape = "wind" | "waves" | "lake" | "rain" | "night";

type Ctx = AudioContext;

/** 4 s of pink or brown noise, looped. */
function noiseBuffer(ctx: Ctx, kind: "pink" | "brown"): AudioBuffer {
  const len = ctx.sampleRate * 4;
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === "brown") {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
    }
  }
  return buf;
}

function loop(ctx: Ctx, buf: AudioBuffer) {
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.loop = true;
  s.loopStart = Math.random() * 3;
  s.start(0, Math.random() * 3);
  return s;
}

function filter(ctx: Ctx, type: BiquadFilterType, freq: number, q = 0.7) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

/** Slow sine modulation of an AudioParam around its value. */
function lfo(ctx: Ctx, param: AudioParam, rate: number, depth: number) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.value = rate;
  g.gain.value = depth;
  o.connect(g).connect(param);
  o.start();
  return o;
}

export function playSoundscape(kind: Soundscape): { stop: () => void } | null {
  try {
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    const ctx: Ctx = new AC();
    const master = ctx.createGain();
    master.gain.value = 0;
    master.gain.linearRampToValueAtTime(0.9, ctx.currentTime + 2.5);
    // a little room: short stereo delay so it doesn't sound "inside the head"
    const verb = ctx.createDelay(0.2);
    verb.delayTime.value = 0.045;
    const verbGain = ctx.createGain();
    verbGain.gain.value = 0.25;
    master.connect(ctx.destination);
    master.connect(verb).connect(verbGain).connect(ctx.destination);

    const pink = noiseBuffer(ctx, "pink");
    const brown = noiseBuffer(ctx, "brown");
    const timers: number[] = [];
    const every = (ms: () => number, fn: () => void) => {
      const tick = () => {
        fn();
        timers.push(window.setTimeout(tick, ms()));
      };
      timers.push(window.setTimeout(tick, ms()));
    };

    if (kind === "rain") {
      const bed = loop(ctx, pink), hp = filter(ctx, "highpass", 500), lp = filter(ctx, "lowpass", 7000), g = ctx.createGain();
      g.gain.value = 0.32;
      bed.connect(hp).connect(lp).connect(g).connect(master);
      const low = loop(ctx, brown), lg = ctx.createGain();
      lg.gain.value = 0.18;
      low.connect(filter(ctx, "lowpass", 300)).connect(lg).connect(master);
      // individual drops on leaves and stones
      every(() => 25 + Math.random() * 90, () => {
        const t = ctx.currentTime, s = ctx.createBufferSource(), bp = filter(ctx, "bandpass", 1800 + Math.random() * 4000, 6), dg = ctx.createGain(), pan = ctx.createStereoPanner();
        s.buffer = pink;
        pan.pan.value = Math.random() * 2 - 1;
        dg.gain.setValueAtTime(0.0001, t);
        dg.gain.exponentialRampToValueAtTime(0.25 + Math.random() * 0.35, t + 0.004);
        dg.gain.exponentialRampToValueAtTime(0.0001, t + 0.05 + Math.random() * 0.06);
        s.connect(bp).connect(dg).connect(pan).connect(master);
        s.start(t, Math.random() * 3, 0.15);
      });
    }

    if (kind === "waves" || kind === "lake") {
      const sea = loop(ctx, brown), lp = filter(ctx, "lowpass", kind === "waves" ? 900 : 500), g = ctx.createGain();
      g.gain.value = kind === "waves" ? 0.5 : 0.22;
      lfo(ctx, lp.frequency, kind === "waves" ? 0.09 : 0.13, kind === "waves" ? 600 : 200);
      lfo(ctx, g.gain, kind === "waves" ? 0.09 : 0.13, kind === "waves" ? 0.38 : 0.12);
      sea.connect(lp).connect(g).connect(master);
      // foam: brighter hiss riding the wave crest
      const foam = loop(ctx, pink), fhp = filter(ctx, "highpass", 2500), fg = ctx.createGain();
      fg.gain.value = kind === "waves" ? 0.06 : 0.015;
      lfo(ctx, fg.gain, kind === "waves" ? 0.09 : 0.13, kind === "waves" ? 0.06 : 0.015);
      foam.connect(fhp).connect(fg).connect(master);
    }

    if (kind === "wind" || kind === "night" || kind === "lake") {
      const air = loop(ctx, pink), bp = filter(ctx, "bandpass", 420, 0.9), g = ctx.createGain();
      g.gain.value = kind === "wind" ? 0.45 : 0.12;
      air.connect(bp).connect(g).connect(master);
      // gusts: the wind's pitch and strength drift slowly
      every(() => 1800 + Math.random() * 2500, () => {
        const t = ctx.currentTime;
        bp.frequency.setTargetAtTime(250 + Math.random() * 700, t, 1.2);
        g.gain.setTargetAtTime((kind === "wind" ? 0.25 : 0.06) + Math.random() * (kind === "wind" ? 0.4 : 0.1), t, 1.5);
      });
      if (kind === "wind") {
        // fine sand hiss
        const sand = loop(ctx, pink), shp = filter(ctx, "highpass", 4000), sg = ctx.createGain();
        sg.gain.value = 0.035;
        lfo(ctx, sg.gain, 0.15, 0.025);
        sand.connect(shp).connect(sg).connect(master);
      }
    }

    if (kind === "lake") {
      // a bird now and then: 2–4 quick rising notes
      every(() => 3500 + Math.random() * 6000, () => {
        const n = 2 + Math.floor(Math.random() * 3), base = 2600 + Math.random() * 1500, pan = ctx.createStereoPanner();
        pan.pan.value = Math.random() * 1.6 - 0.8;
        pan.connect(master);
        for (let k = 0; k < n; k++) {
          const t = ctx.currentTime + k * (0.11 + Math.random() * 0.05), o = ctx.createOscillator(), g = ctx.createGain();
          o.type = "sine";
          o.frequency.setValueAtTime(base, t);
          o.frequency.exponentialRampToValueAtTime(base * (1.25 + Math.random() * 0.3), t + 0.07);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(0.05, t + 0.015);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
          o.connect(g).connect(pan);
          o.start(t);
          o.stop(t + 0.1);
        }
      });
    }

    if (kind === "night") {
      // crickets: short pulse trains around 4.5 kHz, two of them a little out of step
      [-0.5, 0.6].forEach((p, i) => {
        const pan = ctx.createStereoPanner();
        pan.pan.value = p;
        pan.connect(master);
        every(() => 700 + Math.random() * 500 + i * 130, () => {
          const t0 = ctx.currentTime, f = 4300 + i * 350;
          for (let k = 0; k < 3; k++) {
            const t = t0 + k * 0.045, o = ctx.createOscillator(), g = ctx.createGain();
            o.frequency.value = f;
            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(0.018, t + 0.008);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
            o.connect(g).connect(pan);
            o.start(t);
            o.stop(t + 0.035);
          }
        });
      });
    }

    return {
      stop: () => {
        timers.forEach((id) => window.clearTimeout(id));
        try {
          master.gain.cancelScheduledValues(ctx.currentTime);
          master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
          master.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.8);
          window.setTimeout(() => ctx.close(), 900);
        } catch {}
      },
    };
  } catch {
    return null;
  }
}
