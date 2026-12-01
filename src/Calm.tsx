// One calm minute on the web: ?calm (any time), ?calm=start (before work), ?calm=end (after work).
// Five nature scenes (our own pictures, drawn in code: scripts/calm-scenes → public/calm-1..5.jpg), each with
// its own natural soundscape made in the browser (src/natureSound.ts; no audio files, nothing to license),
// slow camera drift, live rain / twinkling stars, and a breathing circle (in 4 s, out 6 s, 6 rounds = 60 s).
// It ends with one line to write down and the way back to action: Reset on WhatsApp.
import { useEffect, useRef, useState } from "react";
import { playSoundscape, Soundscape } from "./natureSound";

type Lang = "en" | "ar";
type Mode = "start" | "end" | "any";

const IN = 4, OUT = 6, ROUNDS = 6, TOTAL = (IN + OUT) * ROUNDS; // seconds

type Scene = { img: string; sound: Soundscape; live?: "rain" | "stars"; name: { en: string; ar: string } };
export const SCENES: Scene[] = [
  { img: "/calm-1.jpg", sound: "wind", name: { en: "Desert dawn · wind", ar: "فجر الصحراء · ريح" } },
  { img: "/calm-2.jpg", sound: "waves", name: { en: "Sea at sunrise · waves", ar: "البحر عند الشروق · موج" } },
  { img: "/calm-3.jpg", sound: "lake", name: { en: "Mountain lake · birds", ar: "بحيرة الجبل · طيور" } },
  { img: "/calm-4.jpg", sound: "rain", live: "rain", name: { en: "Rain garden · rain", ar: "حديقة المطر · مطر" } },
  { img: "/calm-5.jpg", sound: "night", live: "stars", name: { en: "Desert night · crickets", ar: "ليل الصحراء · صراصير الليل" } },
];

/** Live layer over the picture: falling rain or twinkling stars (off for reduced motion). */
function Live({ kind }: { kind?: "rain" | "stars" }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !kind) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    const fit = () => { c.width = window.innerWidth; c.height = window.innerHeight; };
    fit();
    window.addEventListener("resize", fit);
    const drops = Array.from({ length: 180 }, () => ({ x: Math.random(), y: Math.random(), v: 0.6 + Math.random() * 0.8, l: 12 + Math.random() * 22 }));
    const stars = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random() * 0.6, p: Math.random() * 6.28, s: 0.6 + Math.random() * 1.4 }));
    const draw = (t: number) => {
      const W = c.width, H = c.height;
      ctx.clearRect(0, 0, W, H);
      if (kind === "rain") {
        ctx.strokeStyle = "rgba(235,242,240,0.35)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        drops.forEach((d) => {
          d.y += (d.v * 14) / H;
          if (d.y > 1) { d.y = -0.05; d.x = Math.random(); }
          const x = d.x * W, y = d.y * H;
          ctx.moveTo(x, y);
          ctx.lineTo(x - d.l * 0.12, y + d.l);
        });
        ctx.stroke();
      } else {
        stars.forEach((st) => {
          const a = 0.25 + 0.75 * Math.abs(Math.sin(t / 900 + st.p));
          ctx.fillStyle = `rgba(255,250,235,${a})`;
          ctx.beginPath();
          ctx.arc(st.x * W, st.y * H, st.s, 0, 7);
          ctx.fill();
        });
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", fit); };
  }, [kind]);
  return <canvas ref={ref} aria-hidden="true" style={{ position: "fixed", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} />;
}

const COPY = {
  en: {
    title: { start: "Before work: one calm minute", end: "After work: one calm minute", any: "One calm minute" },
    sub: { start: "Arrive first. Then pick the one thing.", end: "Close the day. Leave the rest for tomorrow.", any: "Breathe with the circle. Then one small move." },
    begin: "Start",
    in: "Breathe in",
    out: "Breathe out",
    sound: "Nature sound",
    scene: "Change scene",
    stop: "Stop",
    askStart: "What's the one thing first?",
    askEnd: "What got done today?",
    askAny: "What's the smallest move now?",
    holder: "One line",
    private: "Only for you. Not saved.",
    reset: "Reset on WhatsApp",
    again: "Another minute",
    closed: "Day closed. Well done.",
    close: "Close the day",
    back: "Back",
  },
  ar: {
    title: { start: "قبل العمل: دقيقة هدوء", end: "بعد العمل: دقيقة هدوء", any: "دقيقة هدوء" },
    sub: { start: "استعدّ أولًا، ثم اختر الأمر الأهم.", end: "أغلق يومك، واترك الباقي للغد.", any: "تنفّس مع الدائرة، ثم خطوة صغيرة واحدة." },
    begin: "ابدأ",
    in: "شهيق",
    out: "زفير",
    sound: "صوت الطبيعة",
    scene: "تغيير المشهد",
    stop: "إيقاف",
    askStart: "ما الأمر الأول الذي ستبدأ به؟",
    askEnd: "ما الذي أنجزته اليوم؟",
    askAny: "ما أصغر خطوة الآن؟",
    holder: "سطر واحد",
    private: "لك وحدك، ولا يُحفظ.",
    reset: "ابدأ Reset عبر واتساب",
    again: "دقيقة أخرى",
    closed: "أُغلق يومك. أحسنت.",
    close: "أغلق اليوم",
    back: "رجوع",
  },
} as const;

export function calmMode(search: string): Mode {
  const v = new URLSearchParams(search).get("calm");
  return v === "start" || v === "end" ? v : "any";
}

export function Calm({ lang, wa }: { lang: Lang; wa: string }) {
  const t = COPY[lang];
  const rtl = lang === "ar";
  const mode = calmMode(window.location.search);
  const [scene, setScene] = useState(() => Math.floor(Date.now() / 864e5) % SCENES.length);
  const [stage, setStage] = useState<"ready" | "breathe" | "after" | "closed">("ready");
  const [elapsed, setElapsed] = useState(0);
  const [sound, setSound] = useState(false);
  const [line, setLine] = useState("");
  const audio = useRef<{ stop: () => void } | null>(null);
  const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    if (stage !== "breathe") return;
    const t0 = Date.now() - elapsed * 1000;
    const id = window.setInterval(() => {
      const s = (Date.now() - t0) / 1000;
      if (s >= TOTAL) {
        setElapsed(TOTAL);
        setStage("after");
      } else setElapsed(s);
    }, 100);
    return () => window.clearInterval(id);
  }, [stage]);

  // The scene's own sound plays whenever it's switched on (and changes with the scene).
  const kind = SCENES[scene].sound;
  useEffect(() => {
    if (!sound) return;
    audio.current = playSoundscape(kind);
    return () => {
      audio.current?.stop();
      audio.current = null;
    };
  }, [sound, kind]);

  const inCycle = elapsed % (IN + OUT);
  const breathingIn = inCycle < IN;
  // 0 → 1 while breathing in, 1 → 0 while breathing out (eased).
  const p = breathingIn ? inCycle / IN : 1 - (inCycle - IN) / OUT;
  const ease = 0.5 - Math.cos(Math.PI * p) / 2;
  const scale = reduced ? 1 : 0.62 + 0.38 * ease;
  const left = Math.max(0, Math.ceil(TOTAL - elapsed));

  const glass = {
    background: "rgba(255,255,255,0.78)",
    backdropFilter: "blur(6px)",
    WebkitBackdropFilter: "blur(6px)",
    borderRadius: 20,
    padding: 20,
    color: "#1D2B30",
  } as const;
  const btn = (primary: boolean) =>
    ({
      display: "block",
      width: "100%",
      textAlign: "center",
      background: primary ? "#3B6B70" : "rgba(255,255,255,0.9)",
      color: primary ? "#fff" : "#3B6B70",
      border: primary ? "none" : "1px solid #3B6B70",
      borderRadius: 14,
      padding: "13px 16px",
      fontSize: 16,
      fontWeight: 700,
      textDecoration: "none",
      cursor: "pointer",
      fontFamily: "inherit",
      boxSizing: "border-box",
    }) as const;
  const chip = {
    background: "rgba(255,255,255,0.75)",
    border: "none",
    borderRadius: 999,
    padding: "7px 12px",
    fontSize: 14,
    color: "#1D2B30",
    cursor: "pointer",
    fontFamily: "inherit",
  } as const;

  const ask = mode === "start" ? t.askStart : mode === "end" ? t.askEnd : t.askAny;

  return (
    <div
      dir={rtl ? "rtl" : "ltr"}
      lang={lang}
      style={{
        minHeight: "100vh",
        backgroundColor: "#2b3440",
        position: "relative",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px 16px",
        boxSizing: "border-box",
      }}
    >
      <style>{`@keyframes calm-drift{from{transform:scale(1.02) translate(0,0)}to{transform:scale(1.12) translate(-2%,-1%)}}`}</style>
      {SCENES.map((sc, i) => (
        <div
          key={sc.img}
          aria-hidden="true"
          style={{
            position: "fixed",
            inset: 0,
            backgroundImage: `url(${sc.img})`,
            backgroundSize: "cover",
            backgroundPosition: "center",
            opacity: i === scene ? 1 : 0,
            transition: "opacity 1.2s ease",
            animation: reduced ? "none" : "calm-drift 60s ease-in-out infinite alternate",
          }}
        />
      ))}
      {!reduced && SCENES[scene].live && <Live key={scene} kind={SCENES[scene].live} />}
      <div style={{ position: "fixed", bottom: 14, left: 0, right: 0, textAlign: "center", zIndex: 2, fontSize: 13, color: "rgba(255,255,255,0.85)", textShadow: "0 1px 4px rgba(0,0,0,0.4)" }}>{SCENES[scene].name[lang]}</div>
      <div style={{ position: "fixed", top: 14, left: 14, right: 14, display: "flex", justifyContent: "space-between", gap: 8, zIndex: 3 }}>
        <a href={`/${lang === "ar" ? "?lang=ar" : ""}`} style={{ ...chip, textDecoration: "none" }}>{t.back}</a>
        <div style={{ display: "flex", gap: 8 }}>
          <button style={chip} onClick={() => setScene((s) => (s + 1) % SCENES.length)}>{t.scene}</button>
          <button style={chip} aria-pressed={sound} onClick={() => setSound((s) => !s)}>
            {sound ? "♪ " : ""}{t.sound}
          </button>
        </div>
      </div>

      <div style={{ position: "relative", zIndex: 2, width: "100%", display: "flex", justifyContent: "center" }}>
      {stage === "ready" && (
        <div style={{ ...glass, maxWidth: 380, width: "100%", textAlign: "center" }}>
          <h1 style={{ fontSize: 24, margin: "0 0 8px" }}>{t.title[mode]}</h1>
          <p style={{ fontSize: 16, color: "#4F6067", margin: "0 0 18px", lineHeight: 1.5 }}>{t.sub[mode]}</p>
          <button style={btn(true)} onClick={() => { setElapsed(0); setStage("breathe"); }}>{t.begin} · 1:00</button>
        </div>
      )}

      {stage === "breathe" && (
        <div style={{ textAlign: "center" }}>
          <div
            aria-hidden="true"
            style={{
              width: 240,
              height: 240,
              borderRadius: "50%",
              margin: "0 auto",
              background: "radial-gradient(circle at 40% 35%, rgba(255,255,255,0.95), rgba(255,255,255,0.45) 60%, rgba(255,255,255,0.15))",
              boxShadow: "0 0 60px rgba(255,255,255,0.55)",
              transform: `scale(${scale})`,
              transition: "transform 0.1s linear",
            }}
          />
          <div aria-live="polite" style={{ ...glass, display: "inline-block", padding: "10px 18px", marginTop: 22 }}>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{breathingIn ? t.in : t.out}</div>
            <div style={{ fontSize: 14, color: "#4F6067" }}>0:{String(left).padStart(2, "0")}</div>
          </div>
          <div>
            <button style={{ ...chip, marginTop: 14 }} onClick={() => setStage("after")}>{t.stop}</button>
          </div>
        </div>
      )}

      {stage === "after" && (
        <div style={{ ...glass, maxWidth: 380, width: "100%" }}>
          <label htmlFor="calm-line" style={{ display: "block", fontSize: 20, fontWeight: 700, marginBottom: 10 }}>{ask}</label>
          <input
            id="calm-line"
            value={line}
            onChange={(e) => setLine(e.target.value)}
            placeholder={t.holder}
            maxLength={120}
            style={{ width: "100%", boxSizing: "border-box", fontSize: 16, padding: "12px 14px", borderRadius: 12, border: "1px solid #C9D8D8", fontFamily: "inherit", marginBottom: 6 }}
          />
          <div style={{ fontSize: 13, color: "#5F7076", marginBottom: 16 }}>{t.private}</div>
          <div style={{ display: "grid", gap: 10 }}>
            {mode === "end" ? (
              <button style={btn(true)} onClick={() => setStage("closed")}>{t.close}</button>
            ) : wa ? (
              <a style={btn(true)} href={wa}>{t.reset}</a>
            ) : null}
            <button style={btn(false)} onClick={() => { setElapsed(0); setStage("breathe"); }}>{t.again}</button>
          </div>
        </div>
      )}

      {stage === "closed" && (
        <div style={{ ...glass, maxWidth: 380, width: "100%", textAlign: "center" }}>
          <div style={{ fontSize: 22, fontWeight: 700, marginBottom: 14 }}>{t.closed}</div>
          <button style={btn(false)} onClick={() => { setElapsed(0); setStage("breathe"); }}>{t.again}</button>
        </div>
      )}
      </div>
    </div>
  );
}
