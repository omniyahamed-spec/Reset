// "Try it here": the real 3-tap reset on the landing page, no sign-up, nothing saved.
// Same steps as the WhatsApp bot: what you avoid → how it feels → the pro move. Ends with the 2-minute move,
// then offers WhatsApp for what the web can't do: the 5-minute check-in and tomorrow's nudge.
import { useEffect, useState } from "react";
// Same file as the WhatsApp bot (api/_lib/moves.json; a test checks they're identical).
import M from "./moves.json";

type Lang = "en" | "ar";

type Pair = { en: string; ar: string };
const PRO_IDX = M.proIdx as number[][];
const DEFAULT_AREA = 1; // typed answers → "A work task"
const MOVES = M.moves as { en: string[]; ar: string[] }[];

/** The pro move for this task × feeling first, then the task's own moves (same as the bot). */
function movesFor(lang: Lang, avoiding?: string, feeling?: string): string[] {
  const ti = M.tasks[lang].indexOf(avoiding || "");
  const fi = M.feelings[lang].indexOf(feeling || "");
  const base = (MOVES[ti] || MOVES[DEFAULT_AREA])[lang];
  const pro = ti >= 0 && fi >= 0 ? base[PRO_IDX[ti][fi]] : null;
  return pro ? [pro, ...base.filter((m) => m !== pro)] : [...base];
}
const cueFor = (lang: Lang, feeling?: string) => {
  const fi = M.feelings[lang].indexOf(feeling || "");
  return ((fi >= 0 ? M.cues[fi] : M.cueDefault) as Pair)[lang];
};
/** Minutes on the timer for this move (same table as the bot); plan = put it in the calendar now. */
type Timing = { min: number; plan?: boolean };
const TIMING = M.timing as Record<string, Timing>;
const timingFor = (move?: string): Timing => TIMING[move || ""] || { min: 2 };
const arMin = (n: number) => (n === 2 ? "دقيقتان" : n <= 10 ? `${n} دقائق` : `${n} دقيقة`);

const SCRIPTS = (M as any).scripts as Record<string, string>;
const BLOCKERS = (M as any).blockers as { label: Pair; move: Pair }[];

const tinyFor = (lang: Lang, task?: string) => {
  const ti = M.tasks[lang].indexOf(task || "");
  return ((M.tiny[ti] || M.tiny[DEFAULT_AREA]) as Pair)[lang];
};

const T = {
  en: {
    ey: "Try it here · 30 seconds",
    h: "Do one reset now.",
    sub: "No sign-up. Nothing is saved.",
    start: "Start my reset",
    breathe: "One slow breath first.",
    q: ["What are you avoiding?", "How does it feel?", "The pro move:"],
    step: (n: number) => `Step ${n} of 3`,
    go: (min: number) => `Go. ${min} minutes.`,
    plan: "Put it in your calendar or set an alarm now.",
    done: "Done ✓",
    notYet: "Not yet",
    smaller: (tiny: string) => `Normal. Even pros miss reps. Smaller: ${tiny}. Or pick another move.`,
    makeSmaller: "Make it smaller",
    somethingElse: "Something else is stopping me",
    notYetH: "Normal. Even pros miss reps. What would help?",
    askBlocker: "What's really stopping you?",
    blockerCue: "Pros name the real obstacle, then make the next step small enough to beat it.",
    scriptH: "Copy, fill the blanks, send:",
    copy: "Copy",
    copied: "Copied",
    wellH: "That's a rep. Champions stack reps.",
    momentum: "Momentum is on your side: keep going 5 more minutes if you can.",
    wellSub: "On WhatsApp, Reset checks in when your timer ends, learns your usual stuck moments and nudges you then.",
    keep: "Keep Reset on WhatsApp — 7 days free",
    again: "Do another reset",
    back: "Back",
  },
  ar: {
    ey: "جرّبه هنا · 30 ثانية",
    h: "أعد ضبط لحظتك الآن.",
    sub: "دون تسجيل، ولا يُحفظ شيء.",
    start: "ابدأ الآن",
    breathe: "خذ نفسًا بطيئًا أولًا.",
    q: ["ما الذي تتجنبه؟", "ما شعورك تجاهه؟", "خطوة المحترفين:"],
    step: (n: number) => `الخطوة ${n} من 3`,
    go: (min: number) => `ابدأ الآن: ${arMin(min)}.`,
    plan: "ضعها في تقويمك أو اضبط منبّهًا الآن.",
    done: "أنجزتها ✓",
    notYet: "ليس بعد",
    smaller: (tiny: string) => `هذا طبيعي؛ حتى المحترفون يخفقون أحيانًا. خطوة أصغر: ${tiny}، أو اختر خطوة أخرى.`,
    makeSmaller: "اجعلها أصغر",
    somethingElse: "شيء آخر يعيقني",
    notYetH: "هذا طبيعي؛ حتى المحترفون يخفقون أحيانًا. ما الذي يساعدك؟",
    askBlocker: "ما الذي يعيقك فعلًا؟",
    blockerCue: "يسمّي المحترفون العائق الحقيقي، ثم يجعلون الخطوة التالية صغيرة بما يكفي لتجاوزه.",
    scriptH: "انسخ، واملأ الفراغات، ثم أرسل:",
    copy: "نسخ",
    copied: "تم النسخ",
    wellH: "هذه جولة ناجحة. الأبطال يراكمون الجولات.",
    momentum: "الزخم في صالحك؛ إن استطعت فواصل 5 دقائق أخرى.",
    wellSub: "عبر واتساب يتابع معك Reset عند انتهاء المؤقت، ويتعلّم أوقات تعثّرك المعتادة فيذكّرك فيها.",
    keep: "تابع مع Reset عبر واتساب — 7 أيام مجانًا",
    again: "إعادة ضبط أخرى",
    back: "رجوع",
  },
} as const;


export function TryReset({ lang, wa, onTrack }: { lang: Lang; wa: string; onTrack: (name: string, p?: Record<string, string>) => void }) {
  const t = T[lang];
  // phase: 0 = intro, 1..3 = questions, 4 = go (timer), 5 = done, 6 = not yet (two choices), 7 = what's stopping you
  const [phase, setPhase] = useState(0);
  const [picks, setPicks] = useState<string[]>([]);
  // After "Not yet": the smaller move or the blocker's move replaces the picked one.
  const [alt, setAlt] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const [copied, setCopied] = useState(false);
  const move = alt || picks[2];
  const script = SCRIPTS[move || ""] || null;
  const timing = timingFor(move);
  const SECONDS = timing.min * 60;
  const [left, setLeft] = useState(SECONDS);
  const [smaller, setSmaller] = useState(false);

  useEffect(() => {
    if (phase !== 4) return;
    setLeft(SECONDS);
    const id = window.setInterval(() => setLeft((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => window.clearInterval(id);
  }, [phase, SECONDS, run]);

  useEffect(() => {
    // The hero "Try it now" button opens this card already started.
    const open = () => {
      setAlt(null);
      setPicks([]);
      setSmaller(false);
      setPhase(1);
      onTrack("try_start", { lang, from: "hero" });
    };
    window.addEventListener("rl-try", open);
    return () => window.removeEventListener("rl-try", open);
  }, [lang, onTrack]);

  const start = () => {
    setAlt(null);
    setPicks([]);
    setSmaller(false);
    setPhase(1);
    onTrack("try_start", { lang, from: "card" });
  };
  const pick = (v: string) => {
    const next = [...picks.slice(0, phase - 1), v];
    setPicks(next);
    setSmaller(false);
    if (phase === 3) onTrack("try_move", { lang });
    setAlt(null);
    setPhase(phase + 1);
  };
  const done = () => {
    onTrack("try_done", { lang });
    setPhase(5);
  };
  const notYet = () => {
    onTrack("try_not_yet", { lang });
    setPhase(6);
  };
  const goWith = (m: string, kind: string) => {
    onTrack("try_unstick", { lang, kind });
    setAlt(m);
    setCopied(false);
    setRun((r) => r + 1);
    setPhase(4);
  };
  const copyScript = async () => {
    try {
      await navigator.clipboard.writeText(script || "");
      setCopied(true);
    } catch {}
  };

  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, "0");
  const frac = left / SECONDS;
  const R = 52, CIRC = 2 * Math.PI * R;

  return (
    <div className="rl-try" id="try">
      <div className="rl-eyebrow">{t.ey}</div>

      {phase === 0 && (
        <div className="rl-try-body">
          <h2 className="rl-h2" style={{ marginBottom: 6 }}>{t.h}</h2>
          <p className="rl-try-sub">{t.sub}</p>
          <div className="rl-try-breath" aria-hidden="true" />
          <p className="rl-try-sub" style={{ textAlign: "center" }}>{t.breathe}</p>
          <button className="rl-try-main" onClick={start}>{t.start}</button>
        </div>
      )}

      {phase >= 1 && phase <= 3 && (
        <div className="rl-try-body" key={phase}>
          <div className="rl-try-top">
            <button className="rl-try-back" onClick={() => setPhase(phase - 1)}>{lang === "ar" ? "→" : "←"} {t.back}</button>
            <div className="rl-try-dots" aria-label={t.step(phase)}>
              {[1, 2, 3].map((n) => <i key={n} className={n <= phase ? "on" : ""} />)}
            </div>
          </div>
          {picks.slice(0, phase - 1).map((p, i) => (
            <div key={i} className="rl-try-trail"><span>{T[lang].q[i]}</span><b>{p}</b></div>
          ))}
          <h3 className="rl-try-q">{t.q[phase - 1]}</h3>
          {phase === 3 && smaller && <p className="rl-try-note">{t.smaller(tinyFor(lang, picks[0]))}</p>}
          <div className="rl-try-chips">
            {(phase === 1 ? M.tasks[lang] : phase === 2 ? M.feelings[lang] : movesFor(lang, picks[0], picks[1])).map((o, i) => (
              <button key={o} onClick={() => pick(o)} className={(picks[phase - 1] === o ? "sel " : "") + (phase === 3 && i === 0 && M.tasks[lang].includes(picks[0]) && M.feelings[lang].includes(picks[1]) ? "pro" : "")}>{o}</button>
            ))}
          </div>
        </div>
      )}

      {phase === 4 && (
        <div className="rl-try-body rl-try-go">
          <div className="rl-try-move">{move}</div>
          <h3 className="rl-try-q" style={{ marginTop: 4 }}>{t.go(timing.min)}</h3>
          {timing.plan && <p className="rl-try-note" style={{ textAlign: "center" }}>{t.plan}</p>}
          <p className="rl-try-cue">{alt ? t.blockerCue : cueFor(lang, picks[1])}</p>
          {script && (
            <div className="rl-try-script">
              <div className="rl-try-script-h">
                <span>{t.scriptH}</span>
                <button onClick={copyScript}>{copied ? t.copied : t.copy}</button>
              </div>
              <pre>{script}</pre>
            </div>
          )}
          <svg viewBox="0 0 120 120" width="150" height="150" aria-hidden="true" style={{ display: "block", margin: "6px auto 10px" }}>
            <circle cx="60" cy="60" r={R} fill="none" stroke="rgba(35,72,76,0.12)" strokeWidth="8" />
            <circle cx="60" cy="60" r={R} fill="none" stroke="#d9824a" strokeWidth="8" strokeLinecap="round"
              strokeDasharray={CIRC} strokeDashoffset={CIRC * (1 - frac)} transform="rotate(-90 60 60)" style={{ transition: "stroke-dashoffset 1s linear" }} />
            <text x="60" y="67" textAnchor="middle" fontSize="22" fontWeight="700" fill="#1b2a2f" style={{ direction: "ltr" }}>{mm}:{ss}</text>
          </svg>
          <div className="rl-try-row">
            <button className="rl-try-main" onClick={done}>{t.done}</button>
            <button className="rl-try-ghost" onClick={notYet}>{t.notYet}</button>
          </div>
        </div>
      )}

      {phase === 6 && (
        <div className="rl-try-body">
          <div className="rl-try-move">{move}</div>
          <h3 className="rl-try-q" style={{ textAlign: "center" }}>{t.notYetH}</h3>
          <div style={{ display: "grid", gap: 10 }}>
            <button className="rl-try-main" onClick={() => goWith(tinyFor(lang, picks[0]), "smaller")}>
              {t.makeSmaller}: {tinyFor(lang, picks[0])}
            </button>
            <button className="rl-try-ghost" onClick={() => setPhase(7)}>{t.somethingElse}</button>
          </div>
        </div>
      )}

      {phase === 7 && (
        <div className="rl-try-body">
          <div className="rl-try-top">
            <button className="rl-try-back" onClick={() => setPhase(6)}>{lang === "ar" ? "→" : "←"} {t.back}</button>
          </div>
          <h3 className="rl-try-q">{t.askBlocker}</h3>
          <div className="rl-try-chips">
            {BLOCKERS.map((b) => (
              <button key={b.label.en} onClick={() => goWith(b.move[lang], "blocker")}>{b.label[lang]}</button>
            ))}
          </div>
        </div>
      )}

      {phase === 5 && (
        <div className="rl-try-body" style={{ textAlign: "center" }}>
          <div className="rl-try-check" aria-hidden="true">✓</div>
          <h3 className="rl-try-q">{t.wellH}</h3>
          <p className="rl-try-sub" style={{ textAlign: "center" }}>{t.momentum}</p>
          <p className="rl-try-sub" style={{ textAlign: "center" }}>{t.wellSub}</p>
          {wa && (
            <a className="rl-cta" href={wa} onClick={() => onTrack("start_whatsapp", { lang, where: "try_done" })} style={{ display: "flex" }}>
              {t.keep}
            </a>
          )}
          <button className="rl-try-ghost" style={{ marginTop: 10 }} onClick={start}>{t.again}</button>
        </div>
      )}
    </div>
  );
}
