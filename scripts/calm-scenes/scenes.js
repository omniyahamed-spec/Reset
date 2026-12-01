// Calm scenes for Reset, drawn in code (our own pictures, nothing to license).
// Run: node scripts/calm-scenes/render.js  → public/calm-1.jpg … calm-5.jpg
// Each function draws one 1600×1600 scene on a 2D canvas context.
/* eslint-disable */
(function () {
  // ---------- helpers ----------
  function rng(seed) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }
  function noise1(seed) {
    const r = rng(seed), pts = Array.from({ length: 512 }, r);
    return (x) => {
      const i = Math.floor(x), f = x - i, a = pts[i & 511], b = pts[(i + 1) & 511];
      const u = f * f * (3 - 2 * f);
      return a + (b - a) * u;
    };
  }
  function fbm(seed, oct = 5) {
    const ns = Array.from({ length: oct }, (_, k) => noise1(seed + k * 101));
    return (x) => {
      let v = 0, amp = 0.5, fr = 1, norm = 0;
      for (let k = 0; k < oct; k++) { v += ns[k](x * fr) * amp; norm += amp; amp *= 0.5; fr *= 2.03; }
      return v / norm;
    };
  }
  const lerp = (a, b, t) => a + (b - a) * t;
  function vgrad(ctx, y0, y1, stops) {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    stops.forEach(([o, c]) => g.addColorStop(o, c));
    return g;
  }
  function glow(ctx, x, y, r, color, alpha) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color.replace("A", alpha));
    g.addColorStop(1, color.replace("A", 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  /** a filled ridge: y(x) = base + amp*(fbm-0.5) */
  function ridge(ctx, W, H, { seed, base, amp, scale, fill, blur = 0, oct = 5, sharp = 0 }) {
    const f = fbm(seed, oct);
    ctx.save();
    if (blur) ctx.filter = `blur(${blur}px)`;
    ctx.beginPath();
    ctx.moveTo(-20, H + 20);
    for (let x = -20; x <= W + 20; x += 4) {
      let n = f(x / scale);
      if (sharp) n = 1 - Math.abs(n * 2 - 1) * sharp; // crest-like peaks
      ctx.lineTo(x, base - amp * (n - 0.5));
    }
    ctx.lineTo(W + 20, H + 20);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
    return (x) => { let n = f(x / scale); if (sharp) n = 1 - Math.abs(n * 2 - 1) * sharp; return base - amp * (n - 0.5); };
  }
  function grain(ctx, W, H, amount, seed) {
    const r = rng(seed);
    const img = ctx.getImageData(0, 0, W, H), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (r() - 0.5) * amount;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
  }
  function vignette(ctx, W, H, a) {
    const g = ctx.createRadialGradient(W / 2, H / 2, W * 0.35, W / 2, H / 2, W * 0.78);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(20,15,20,${a})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  // ---------- 1. Desert at dawn ----------
  function desertDawn(ctx, W, H) {
    ctx.fillStyle = vgrad(ctx, 0, H * 0.62, [[0, "#9fb4c8"], [0.35, "#e9c7b6"], [0.7, "#f7d9b0"], [1, "#fbe6c4"]]);
    ctx.fillRect(0, 0, W, H);
    glow(ctx, W * 0.68, H * 0.5, W * 0.55, "rgba(255,214,160,A)", 0.55);
    glow(ctx, W * 0.68, H * 0.5, W * 0.12, "rgba(255,246,226,A)", 0.95);
    ctx.fillStyle = "rgba(255,249,236,0.97)"; ctx.beginPath(); ctx.arc(W * 0.68, H * 0.5, W * 0.035, 0, 7); ctx.fill();
    // thin clouds
    ctx.save(); ctx.filter = "blur(14px)"; ctx.fillStyle = "rgba(255,230,215,0.45)";
    [[0.2, 0.22, 0.32], [0.62, 0.3, 0.4], [0.35, 0.38, 0.25]].forEach(([x, y, w]) => { ctx.beginPath(); ctx.ellipse(W * x, H * y, W * w, H * 0.012, 0, 0, 7); ctx.fill(); });
    ctx.restore();
    // dune layers: far (hazy pink) → near (warm sand). Smooth, wind-shaped curves.
    const layers = [
      { base: 0.6, amp: 0.05, scale: 520, c1: "#e8c0a8", c2: "#ddb09a", blur: 2 },
      { base: 0.66, amp: 0.07, scale: 480, c1: "#e5ac8a", c2: "#d39a7e", blur: 1 },
      { base: 0.74, amp: 0.09, scale: 440, c1: "#df9f78", c2: "#c4825f" },
      { base: 0.84, amp: 0.11, scale: 420, c1: "#d99068", c2: "#b06e50" },
      { base: 0.96, amp: 0.12, scale: 400, c1: "#d0845a", c2: "#9a5c42" },
    ];
    layers.forEach((L, i) => {
      const opt = { seed: 11 + i * 7, base: H * L.base, amp: H * L.amp, scale: L.scale, oct: 2 };
      const y = ridge(ctx, W, H, { ...opt, fill: vgrad(ctx, H * (L.base - L.amp), H, [[0, L.c1], [1, L.c2]]), blur: L.blur || 0 });
      // soft shadow just under the crest (the lee side), then a warm rim of light on the crest
      ctx.save();
      ctx.beginPath(); ctx.moveTo(0, H); for (let x = 0; x <= W; x += 4) ctx.lineTo(x, y(x)); ctx.lineTo(W, H); ctx.closePath(); ctx.clip();
      ctx.filter = "blur(18px)"; ctx.fillStyle = `rgba(140,80,70,${0.18 + i * 0.03})`;
      ctx.beginPath(); ctx.moveTo(0, H); for (let x = 0; x <= W; x += 4) ctx.lineTo(x, y(x) + 10 + Math.max(0, y(x + 40) - y(x)) * 2.2); ctx.lineTo(W, H); ctx.closePath();
      ctx.fill("evenodd");
      ctx.restore();
      ctx.save(); ctx.filter = "blur(1.5px)";
      ctx.strokeStyle = `rgba(255,236,208,${0.22 + i * 0.05})`; ctx.lineWidth = 2 + i * 0.6;
      ctx.beginPath(); for (let x = 0; x <= W; x += 4) x ? ctx.lineTo(x, y(x)) : ctx.moveTo(x, y(x)); ctx.stroke();
      ctx.restore();
    });
    // wind ripples on the nearest dune
    ctx.save(); ctx.filter = "blur(1px)"; ctx.strokeStyle = "rgba(255,226,196,0.14)"; ctx.lineWidth = 2;
    for (let k = 0; k < 10; k++) { const yy = H * (0.93 + k * 0.007); ctx.beginPath(); ctx.moveTo(W * 0.05, yy); ctx.bezierCurveTo(W * 0.3, yy - 14, W * 0.55, yy + 12, W * 0.9, yy - 4); ctx.stroke(); }
    ctx.restore();
    vignette(ctx, W, H, 0.25);
    grain(ctx, W, H, 10, 5);
  }

  // ---------- 2. Sea at sunrise ----------
  function seaSunrise(ctx, W, H) {
    const hz = H * 0.5;
    ctx.fillStyle = vgrad(ctx, 0, hz, [[0, "#7f9fb8"], [0.45, "#d8b8b4"], [0.8, "#f5cfa6"], [1, "#fbe1b8"]]);
    ctx.fillRect(0, 0, W, hz);
    glow(ctx, W * 0.5, hz - H * 0.06, W * 0.6, "rgba(255,210,150,A)", 0.5);
    glow(ctx, W * 0.5, hz - H * 0.06, W * 0.1, "rgba(255,248,230,A)", 1);
    ctx.fillStyle = "#fff6e3"; ctx.beginPath(); ctx.arc(W * 0.5, hz - H * 0.06, W * 0.04, 0, 7); ctx.fill();
    ctx.save(); ctx.filter = "blur(10px)"; ctx.fillStyle = "rgba(247,206,190,0.5)";
    [[0.25, 0.3, 0.3], [0.75, 0.24, 0.26], [0.55, 0.36, 0.2]].forEach(([x, y, w]) => { ctx.beginPath(); ctx.ellipse(W * x, H * y, W * w, H * 0.01, 0, 0, 7); ctx.fill(); });
    ctx.restore();
    // sea
    ctx.fillStyle = vgrad(ctx, hz, H, [[0, "#c9b3a6"], [0.25, "#8fa2a6"], [0.7, "#5e7b84"], [1, "#46636d"]]);
    ctx.fillRect(0, hz, W, H - hz);
    // glitter path
    const r = rng(7);
    for (let i = 0; i < 2600; i++) {
      const t = Math.pow(r(), 1.6), y = hz + t * (H * 0.36);
      const spread = 30 + t * W * 0.25, x = W * 0.5 + (r() - 0.5) * 2 * spread * (0.4 + r());
      const a = (1 - t) * 0.9 * r();
      ctx.fillStyle = `rgba(255,240,210,${a})`;
      ctx.fillRect(x, y, 6 + r() * 26 * (1 - t * 0.5), 1.4 + t * 2.4);
    }
    // swell lines
    for (let k = 0; k < 60; k++) {
      const t = k / 60, y = hz + Math.pow(t, 1.8) * (H - hz);
      ctx.strokeStyle = `rgba(230,240,240,${0.04 + t * 0.07})`; ctx.lineWidth = 1 + t * 3;
      ctx.beginPath(); ctx.moveTo(0, y);
      for (let x = 0; x <= W; x += 40) ctx.lineTo(x, y + Math.sin(x / (60 + t * 140) + k) * (2 + t * 8));
      ctx.stroke();
    }
    // wet sand + foam at the bottom
    ctx.fillStyle = vgrad(ctx, H * 0.86, H, [[0, "rgba(214,190,160,0)"], [0.35, "rgba(214,190,160,0.85)"], [1, "#cdb08c"]]);
    ctx.beginPath(); ctx.moveTo(0, H * 0.9);
    for (let x = 0; x <= W; x += 20) ctx.lineTo(x, H * 0.9 + Math.sin(x / 180) * 18 + Math.sin(x / 47) * 4);
    ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,250,0.75)"; ctx.lineWidth = 3;
    ctx.beginPath(); for (let x = 0; x <= W; x += 20) { const y = H * 0.9 + Math.sin(x / 180) * 18 + Math.sin(x / 47) * 4; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke();
    vignette(ctx, W, H, 0.22);
    grain(ctx, W, H, 9, 6);
  }

  // ---------- 3. Mountain lake at dusk (Hatta-like) ----------
  function mountainLake(ctx, W, H) {
    const hz = H * 0.58;
    ctx.fillStyle = vgrad(ctx, 0, hz, [[0, "#43566e"], [0.4, "#8d8ca3"], [0.75, "#e0a990"], [1, "#f2c79e"]]);
    ctx.fillRect(0, 0, W, hz);
    glow(ctx, W * 0.3, hz - H * 0.03, W * 0.45, "rgba(255,200,150,A)", 0.45);
    const mtn = [
      { base: 0.5, amp: 0.2, scale: 300, fill: "#a7899a", blur: 3 },
      { base: 0.54, amp: 0.22, scale: 250, fill: "#7e6c82", blur: 1.5 },
      { base: 0.57, amp: 0.2, scale: 210, fill: "#56506a" },
      { base: 0.59, amp: 0.12, scale: 160, fill: "#3b3a50" },
    ];
    const ridges = [];
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, hz); ctx.clip();
    mtn.forEach((m, i) => ridges.push({ m, y: ridge(ctx, W, H, { seed: 40 + i * 13, base: H * m.base, amp: H * m.amp, scale: m.scale, fill: m.fill, blur: m.blur || 0, sharp: 0.7 }) }));
    // mist between layers
    ctx.fillStyle = vgrad(ctx, hz - H * 0.08, hz, [[0, "rgba(240,200,180,0)"], [1, "rgba(240,205,185,0.5)"]]);
    ctx.fillRect(0, hz - H * 0.08, W, H * 0.08);
    ctx.restore();
    // water: mirrored sky + mountains, darker, rippled
    ctx.save();
    ctx.translate(0, hz * 2); ctx.scale(1, -1);
    ctx.globalAlpha = 0.75; ctx.filter = "blur(3px)";
    ctx.drawImage(ctx.canvas, 0, 0, W, hz, 0, 0, W, hz);
    ctx.restore();
    ctx.fillStyle = vgrad(ctx, hz, H, [[0, "rgba(40,50,70,0.15)"], [1, "rgba(25,32,48,0.75)"]]);
    ctx.fillRect(0, hz, W, H - hz);
    const r = rng(9);
    for (let k = 0; k < 220; k++) {
      const t = r(), y = hz + Math.pow(t, 1.4) * (H - hz), x = r() * W, w = 30 + r() * 200 * (0.3 + t);
      ctx.fillStyle = `rgba(250,215,185,${0.05 + 0.12 * (1 - t)})`;
      ctx.fillRect(x, y, w, 1.2 + t * 2);
    }
    // shore reeds
    ctx.strokeStyle = "rgba(25,28,38,0.85)"; ctx.lineWidth = 2;
    for (let k = 0; k < 90; k++) { const x = r() * W * 0.35, h = 40 + r() * 120; ctx.beginPath(); ctx.moveTo(x, H); ctx.quadraticCurveTo(x + 8, H - h * 0.6, x + (r() - 0.3) * 30, H - h); ctx.stroke(); }
    // two birds
    ctx.strokeStyle = "rgba(40,40,55,0.7)"; ctx.lineWidth = 3;
    [[0.62, 0.22], [0.67, 0.25]].forEach(([x, y]) => { ctx.beginPath(); ctx.moveTo(W * x - 16, H * y); ctx.quadraticCurveTo(W * x - 6, H * y - 10, W * x, H * y); ctx.quadraticCurveTo(W * x + 6, H * y - 10, W * x + 16, H * y); ctx.stroke(); });
    vignette(ctx, W, H, 0.3);
    grain(ctx, W, H, 9, 7);
  }

  // ---------- 4. Rain garden ----------
  function rainGarden(ctx, W, H) {
    ctx.fillStyle = vgrad(ctx, 0, H, [[0, "#b9c7c2"], [0.5, "#93aaa2"], [1, "#4d6a5f"]]);
    ctx.fillRect(0, 0, W, H);
    const r = rng(21);
    const rows = [
      { y: 0.42, size: 120, col: "rgba(150,175,165,0.9)", blur: 8, n: 22 },
      { y: 0.5, size: 150, col: "rgba(116,147,134,0.95)", blur: 5, n: 18 },
      { y: 0.6, size: 190, col: "rgba(83,117,101,0.97)", blur: 3, n: 15 },
      { y: 0.72, size: 230, col: "rgba(58,92,76,1)", blur: 1.5, n: 12 },
      { y: 0.86, size: 280, col: "rgba(40,70,57,1)", blur: 0, n: 10 },
    ];
    rows.forEach((R, i) => {
      ctx.save(); ctx.filter = R.blur ? `blur(${R.blur}px)` : "none"; ctx.fillStyle = R.col;
      for (let k = 0; k < R.n; k++) {
        const x = (k + r() * 0.8) * (W / (R.n - 1)) - W * 0.05, y = H * R.y + (r() - 0.5) * 60, s = R.size * (0.7 + r() * 0.6);
        for (let b = 0; b < 6; b++) { ctx.beginPath(); ctx.arc(x + (r() - 0.5) * s, y + (r() - 0.5) * s * 0.6, s * (0.35 + r() * 0.3), 0, 7); ctx.fill(); }
        ctx.fillRect(x - 6, y, 12, H);
      }
      ctx.fillRect(0, H * R.y + 40, W, H);
      ctx.restore();
      // mist band
      ctx.fillStyle = vgrad(ctx, H * R.y - 40, H * R.y + 80, [[0, "rgba(220,230,226,0)"], [0.5, "rgba(220,230,226,0.28)"], [1, "rgba(220,230,226,0)"]]);
      ctx.fillRect(0, H * R.y - 40, W, 120);
    });
    // stone path + a lantern-like stone, wet sheen
    ctx.fillStyle = "rgba(60,70,68,0.9)";
    for (let k = 0; k < 7; k++) { const t = k / 7; ctx.beginPath(); ctx.ellipse(W * (0.5 + Math.sin(k) * 0.06), H * (0.8 + t * 0.2), 70 + t * 120, 18 + t * 30, 0, 0, 7); ctx.fill(); }
    ctx.fillStyle = "rgba(230,240,236,0.18)";
    for (let k = 0; k < 7; k++) { const t = k / 7; ctx.beginPath(); ctx.ellipse(W * (0.5 + Math.sin(k) * 0.06) - 10, H * (0.8 + t * 0.2) - 6, 40 + t * 70, 5 + t * 8, 0, 0, 7); ctx.fill(); }
    // rain
    ctx.strokeStyle = "rgba(235,242,240,0.28)"; ctx.lineWidth = 1.5;
    for (let k = 0; k < 1700; k++) { const x = r() * W, y = r() * H, l = 20 + r() * 50; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - l * 0.12, y + l); ctx.stroke(); }
    vignette(ctx, W, H, 0.3);
    grain(ctx, W, H, 10, 8);
  }

  // ---------- 5. Desert night ----------
  function desertNight(ctx, W, H) {
    ctx.fillStyle = vgrad(ctx, 0, H, [[0, "#0b1424"], [0.45, "#1b2c45"], [0.7, "#34405a"], [1, "#1a2230"]]);
    ctx.fillRect(0, 0, W, H);
    // milky way band
    const r = rng(33);
    ctx.save(); ctx.translate(W / 2, H * 0.34); ctx.rotate(-0.45); ctx.filter = "blur(22px)";
    for (let k = 0; k < 260; k++) {
      const x = (r() - 0.5) * W * 1.5, yy = (r() - 0.5) * H * 0.12 * (1 - Math.abs(x) / W), s = 20 + r() * 70;
      ctx.fillStyle = `rgba(${180 + r() * 50},${180 + r() * 40},${215 + r() * 30},${0.02 + r() * 0.035})`;
      ctx.beginPath(); ctx.arc(x, yy, s, 0, 7); ctx.fill();
    }
    ctx.restore();
    for (let k = 0; k < 2200; k++) {
      const x = r() * W, y = r() * H * 0.72, s = Math.pow(r(), 6) * 2.6 + 0.4, a = 0.3 + r() * 0.7;
      ctx.fillStyle = `rgba(${235 + r() * 20},${230 + r() * 25},255,${a * (1 - y / (H * 0.8))})`;
      ctx.beginPath(); ctx.arc(x, y, s, 0, 7); ctx.fill();
    }
    // crescent moon
    glow(ctx, W * 0.78, H * 0.2, W * 0.12, "rgba(255,240,210,A)", 0.25);
    const mc = document.createElement("canvas"); mc.width = mc.height = 200; const m = mc.getContext("2d");
    m.fillStyle = "#f8ecd2"; m.beginPath(); m.arc(100, 100, 48, 0, 7); m.fill();
    m.globalCompositeOperation = "destination-out"; m.beginPath(); m.arc(120, 88, 44, 0, 7); m.fill();
    ctx.drawImage(mc, W * 0.78 - 100, H * 0.2 - 100);
    // dunes with a faint moon rim
    [[0.7, 0.07, "#2a3346"], [0.78, 0.1, "#1f2737"], [0.9, 0.14, "#151b27"]].forEach(([b, a, c], i) => {
      const y = ridge(ctx, W, H, { seed: 70 + i * 9, base: H * b, amp: H * a, scale: 460, fill: c, oct: 2 });
      ctx.strokeStyle = "rgba(220,215,200,0.22)"; ctx.lineWidth = 2;
      ctx.beginPath(); for (let x = 0; x <= W; x += 4) x ? ctx.lineTo(x, y(x)) : ctx.moveTo(x, y(x)); ctx.stroke();
    });
    grain(ctx, W, H, 8, 9);
  }

  window.CALM_SCENES = [desertDawn, seaSunrise, mountainLake, rainGarden, desertNight];
})();
