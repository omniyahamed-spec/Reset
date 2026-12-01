// "Try it here": the real 3-tap reset on the landing page, no sign-up, nothing saved.
// Same options as the WhatsApp bot (api/_lib/copy.js). Ends with the 2-minute move,
// then offers WhatsApp for what the web can't do: the 5-minute check-in and tomorrow's nudge.
import { useEffect, useState } from "react";

type Lang = "en" | "ar";

// Keep in sync with OPTIONS in api/_lib/copy.js
const OPTIONS = {
  mind: {
    en: ["Work", "A person", "Money", "Health", "A decision", "Everything"],
    ar: ["العمل", "شخص ما", "المال", "الصحة", "قرار", "كل شيء"],
  },
  avoid: {
    en: ["Starting", "A message", "A call", "A decision", "A hard task", "Resting"],
    ar: ["البدء", "رسالة", "مكالمة", "قرار", "مهمة صعبة", "الراحة"],
  },
} as const;

// Keep in sync with MOVES / PAY / movesFor in api/_lib/copy.js (a test checks every title).
const MOVES: Record<Lang, string[]>[] = [
  { en: ["Do 2 min of it", "Write the next step", "10 min, then stop", "Block 25 min today", "Delegate it", "Drop it"],
    ar: ["دقيقتان عليها فقط", "اكتب الخطوة التالية", "10 دقائق ثم توقّف", "خصّص 25 دقيقة اليوم", "فوّض المهمة", "ألغِ المهمة"] },
  { en: ["Send it now", "Write the first line", "Reply in 2 lines", "Ask one question", "Delegate it", "Drop it"],
    ar: ["أرسلها الآن", "اكتب السطر الأول", "ردّ في سطرين", "اطرح سؤالًا واحدًا", "فوّضها لغيرك", "تخلَّ عنها"] },
  { en: ["Call now", 'Text "Can I call at 5?"', "Write 3 talking points", "Book a time today", "Ask someone to call", "Drop it"],
    ar: ["اتصل الآن", "راسله: أتصل الساعة 5؟", "اكتب 3 نقاط للحديث", "حدّد موعدًا اليوم", "اطلب من غيرك الاتصال", "تخلَّ عنها"] },
  { en: ["Pick default, go", "Pros/cons in 2 min", "Ask one person", "Decide by a set time", "Delegate it", "Drop it"],
    ar: ["اختر الأرجح وامضِ", "مزايا وعيوب في دقيقتين", "استشر شخصًا واحدًا", "قرّر قبل موعد محدد", "فوّضه لغيرك", "تخلَّ عنه"] },
  { en: ["Brain-dump 3 ideas", "Do the easiest part", "10 min, then stop", "Break into 3 steps", "Block 25 min today", "Delegate a part"],
    ar: ["دوّن 3 أفكار سريعة", "ابدأ بالجزء الأسهل", "10 دقائق ثم توقّف", "قسّمها إلى 3 خطوات", "خصّص 25 دقيقة اليوم", "فوّض جزءًا منها"] },
  { en: ["Step away 5 min", "Walk 10 min", "Phone away 15 min", "Water + 3 breaths", "Stop at the hour", "Plan tomorrow, close"],
    ar: ["ابتعد 5 دقائق", "امشِ 10 دقائق", "أبعد الهاتف 15 دقيقة", "ماء و3 أنفاس", "توقّف عند رأس الساعة", "خطّط للغد وأغلق"] },
];
const PAY: Record<Lang, string> = { en: "Pay it now", ar: "ادفعها الآن" };

function movesFor(lang: Lang, mind?: string, avoiding?: string): string[] {
  const i = (OPTIONS.avoid[lang] as readonly string[]).indexOf(avoiding || "");
  const list = [...(MOVES[i] || MOVES[0])[lang]];
  if (mind === OPTIONS.mind[lang][2] && i !== 5) list.unshift(PAY[lang]);
  return list;
}

const T = {
  en: {
    ey: "Try it here · 30 seconds",
    h: "Do one reset now.",
    sub: "No sign-up. Nothing is saved.",
    start: "Start my reset",
    breathe: "One slow breath first.",
    q: ["What's in your head right now?", "What are you avoiding?", "What's the smallest move?"],
    step: (n: number) => `Step ${n} of 3`,
    go: "Go. Now.",
    goSub: "You have 2 minutes. Just this one move.",
    done: "Done ✓",
    notYet: "Not yet",
    smaller: "That's OK. Make it smaller: pick a tinier move.",
    wellH: "You moved. That's a reset.",
    wellSub: "On WhatsApp, Reset checks back in 5 minutes, learns your usual stuck moments and nudges you then.",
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
    q: ["ما الذي يشغل ذهنك الآن؟", "ما الذي تتجنبه؟", "ما أصغر خطوة ممكنة؟"],
    step: (n: number) => `الخطوة ${n} من 3`,
    go: "ابدأ الآن.",
    goSub: "أمامك دقيقتان لهذه الخطوة وحدها.",
    done: "أنجزتها ✓",
    notYet: "ليس بعد",
    smaller: "لا بأس. اجعلها أصغر: اختر خطوة أبسط.",
    wellH: "تحرّكت، وهذه هي إعادة الضبط.",
    wellSub: "عبر واتساب يتابع معك Reset بعد 5 دقائق، ويتعلّم أوقات تعثّرك المعتادة فيذكّرك فيها.",
    keep: "تابع مع Reset عبر واتساب — 7 أيام مجانًا",
    again: "إعادة ضبط أخرى",
    back: "رجوع",
  },
} as const;

const SECONDS = 120;

export function TryReset({ lang, wa, onTrack }: { lang: Lang; wa: string; onTrack: (name: string, p?: Record<string, string>) => void }) {
  const t = T[lang];
  // phase: 0 = intro, 1..3 = questions, 4 = go (timer), 5 = done
  const [phase, setPhase] = useState(0);
  const [picks, setPicks] = useState<string[]>([]);
  const [left, setLeft] = useState(SECONDS);
  const [smaller, setSmaller] = useState(false);

  useEffect(() => {
    if (phase !== 4) return;
    setLeft(SECONDS);
    const id = window.setInterval(() => setLeft((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  useEffect(() => {
    // The hero "Try it now" button opens this card already started.
    const open = () => {
      setPicks([]);
      setSmaller(false);
      setPhase(1);
      onTrack("try_start", { lang, from: "hero" });
    };
    window.addEventListener("rl-try", open);
    return () => window.removeEventListener("rl-try", open);
  }, [lang, onTrack]);

  const start = () => {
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
    setPhase(phase + 1);
  };
  const done = () => {
    onTrack("try_done", { lang });
    setPhase(5);
  };
  const notYet = () => {
    onTrack("try_not_yet", { lang });
    setSmaller(true);
    setPhase(3);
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
          {phase === 3 && smaller && <p className="rl-try-note">{t.smaller}</p>}
          <div className="rl-try-chips">
            {(phase === 1 ? OPTIONS.mind[lang] : phase === 2 ? OPTIONS.avoid[lang] : movesFor(lang, picks[0], picks[1])).map((o) => (
              <button key={o} onClick={() => pick(o)} className={picks[phase - 1] === o ? "sel" : ""}>{o}</button>
            ))}
          </div>
        </div>
      )}

      {phase === 4 && (
        <div className="rl-try-body rl-try-go">
          <div className="rl-try-move">{picks[2]}</div>
          <h3 className="rl-try-q" style={{ marginTop: 4 }}>{t.go}</h3>
          <p className="rl-try-sub" style={{ textAlign: "center" }}>{t.goSub}</p>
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

      {phase === 5 && (
        <div className="rl-try-body" style={{ textAlign: "center" }}>
          <div className="rl-try-check" aria-hidden="true">✓</div>
          <h3 className="rl-try-q">{t.wellH}</h3>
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
