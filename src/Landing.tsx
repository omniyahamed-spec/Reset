// Public landing page: Reset lives in WhatsApp. One action: "Start on WhatsApp".
// English + Arabic: ?lang=ar / ?lang=en, otherwise the browser language decides.
// ?qr shows a printable poster with a QR code to this page (for events, flyers).
import { useEffect, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import { Privacy, Terms } from "./Legal";
import { Calm } from "./Calm";
import "./landing.css";
import { TryReset } from "./TryReset";

const C = {
  bg: "#F4F7F7",
  ink: "#1D2B30",
  sub: "#4F6067",
  muted: "#5F7076",
  line: "#E3ECEC",
  brand: "#3B6B70",
  soft: "#E3EFEF",
  chat: "#E7F3EF",
};

type Lang = "en" | "ar";

const NUMBER = (process.env.REACT_APP_WHATSAPP_NUMBER || "").replace(/\D/g, "");
// The first message decides the bot's language (Arabic letters → Arabic).
const FIRST_MSG: Record<Lang, string> = { en: "Reset", ar: "ابدأ Reset" };
// Outreach links carry ?ref=<name> (e.g. ?ref=sara, ?ref=gym-poster). The ref rides along
// in the first WhatsApp message as "[name]"; the bot saves it (parseRef in api/_lib/flow.js).
export function getRef(search: string): string {
  const r = (new URLSearchParams(search).get("ref") || "").trim().toLowerCase();
  return /^[a-z0-9_-]{1,24}$/.test(r) ? r : "";
}
export const refSuffix = (ref: string) => (ref ? ` [${ref}]` : "");
export const waLink = (lang: Lang, ref = "") =>
  NUMBER ? `https://wa.me/${NUMBER}?text=${encodeURIComponent(FIRST_MSG[lang] + refSuffix(ref))}` : "";

export function pickLang(search: string, browser: string | undefined): Lang {
  const q = new URLSearchParams(search).get("lang");
  if (q === "ar" || q === "en") return q;
  return (browser || "").toLowerCase().startsWith("ar") ? "ar" : "en";
}

// Funnel events into the Google Analytics tag already in public/index.html.
const track = (name: string, params: Record<string, string> = {}) => {
  try {
    (window as any).gtag?.("event", name, params);
  } catch {}
};

const pageUrl = (lang: Lang, ref = "") => {
  const p = new URLSearchParams();
  if (lang === "ar") p.set("lang", "ar");
  if (ref) p.set("ref", ref);
  const q = p.toString();
  return `${window.location.origin}/${q ? `?${q}` : ""}`;
};

// Option labels match api/_lib/copy.js so the preview shows what the bot really sends.
const COPY = {
  en: {
    switchTo: "العربية",
    kicker: "Made in the UAE · for busy days",
    tryBtn: "Try a reset here first",
    h1a: "Clear one thing you've been avoiding.",
    h1b: "In the next 10 minutes.",
    heroLead: "Tell Reset what you're avoiding. Get the one small move a top performer would make, with a timer. When it ends, Reset comes back, asks “done?”, and counts the waiting you've cleared.",
    // Same words and numbers the bot sends (api/_lib/copy.js recap, 6 resets / 4 kept / 34 days).
    receiptEy: "Example: your message at the end of the free week",
    receiptBig: "5 weeks",
    receiptBigSub: "of waiting, cleared",
    receiptMsg: "In your free days: 6 resets, 4 moves kept.\nThings you cleared had been waiting about 5 weeks in total.",
    familiarEy: "Sound familiar?",
    familiarH: "The thing you know you should do.",
    familiar: [["6×", "The email you've opened and closed again."], ["Tomorrow", "The call you keep moving."], ["Almost", "The report that's almost started."], ["Still", "The gym bag by the door."], ["Again", "The decision you keep circling."], ["Later", "The message you'll send later."]],
    howEy: "How it works",
    howH: "Three taps. Thirty seconds.",
    steps: [["What are you avoiding?", "Tap an area (money, work, a message, a call, a decision, health, home, family, rest) or just type it: \"call the bank\". Each area has its own top 4 moves."], ["How does it feel?", "Overwhelmed, anxious, unsure, bored, tired, perfectionist. Naming the feeling lowers its grip."], ["The pro move", "What a top athlete or CEO does with that exact feeling. Each move has its own timer (2–15 min); Reset checks in when it ends."]],
    botName: "Reset",
    botSub: "replies in seconds",
    founderEy: "Why Reset",
    founderQ: "So many apps are built to keep you scrolling. Reset is built to get you moving: one small step on the thing you've been avoiding, then back to your life.",
    founderBy: "Omnia, founder · UAE",
    priceH: "Less than one coffee a week.",
    trialChip: "First 7 days free",
    best: "Best value",
    endH: "What are you avoiding right now?",
    endSub: "Open WhatsApp. Three taps. One small move.",
    tagline: "So many apps for distraction. This one is for action.",
    h1: "Stuck? Reset in 30 seconds. On WhatsApp.",
    lead: "Three taps: what you're avoiding, how it feels, and the move a top performer would make. Then you do it. Reset checks in when your timer ends.",
    ctaTrial: "Start on WhatsApp — 7 days free",
    cta: "Start on WhatsApp",
    soon: "Opening soon",
    noApp: "No app to install. No card needed to start.",
    chat: [
      ["bot", "What are you avoiding right now?"],
      ["me", "Money"],
      ["bot", "How does it feel?"],
      ["me", "Anxious"],
      ["bot", "The pro move. Pick one and start right away."],
      ["me", "Look at the number"],
      ["bot", "Athletes call this arousal control: one slow breath, then act before the feeling decides. Go: Look at the number. Timer: 2 minutes."],
      ["bot", "Time's up (2 min). \"Look at the number\": done?"],
      ["me", "Done ✓"],
      ["bot", "One tap: how long had this been waiting?"],
      ["me", "Weeks"],
      ["bot", "Noted. Waiting you've cleared so far: about 2 weeks."],
    ],
    forWho: "For the moment you know what to do and still don't start: the message you keep not sending, the task you keep reopening, the decision you keep circling.",
    price: "Price",
    trialLine: "First 7 days free. Then:",
    month: "per month",
    year: "per year · save 28%",
    aed: "AED",
    payNote: 'Pay by Apple Pay, Google Pay or card when your trial ends. Cancel anytime by sending "cancel".',
    scan: "On a computer? Scan with your phone to open WhatsApp.",
    shareTitle: "Know someone who's stuck?",
    shareBtn: "Send them Reset",
    shareText: "This helped me stop avoiding things — 3 taps on WhatsApp, then one small move:",
    copied: "Link copied",
    privacy: "Privacy",
    terms: "Terms",
    neverSell: "We never sell your data.",
    posterH: "Stuck? Reset in 30 seconds.",
    posterSub: "Scan · 3 taps on WhatsApp · one small move. 7 days free.",
    calmTitle: "One calm minute",
    calmSub: "Five nature scenes with their own sounds: desert wind, sea waves, lake birds, rain, desert night. Breathe for one minute, then one small move.",
    calmBefore: "Before work",
    calmAfter: "After work",
  },
  ar: {
    switchTo: "English",
    kicker: "صُنع في الإمارات · للأيام المزدحمة",
    tryBtn: "جرّب إعادة الضبط هنا أولًا",
    h1a: "أنجز أمرًا واحدًا تؤجّله.",
    h1b: "خلال الدقائق العشر القادمة.",
    heroLead: "أخبر Reset بما تتجنبه، واحصل على الخطوة الصغيرة التي يتخذها أصحاب الأداء العالي، مع مؤقّت. وعند انتهائه يعود إليك Reset ليسألك: هل أنجزتها؟ ويحسب لك مدة التأجيل التي أنهيتها.",
    receiptEy: "مثال: رسالتك في نهاية الأسبوع المجاني",
    receiptBig: "5 أسابيع",
    receiptBigSub: "من التأجيل انتهت",
    receiptMsg: "خلال أيامك المجانية: 6 من جلسات Reset، و4 من الخطوات أنجزتها.\nوما أنجزته كان مؤجلًا نحو 5 أسابيع في مجموعه.",
    familiarEy: "هل يبدو هذا مألوفًا؟",
    familiarH: "الأمر الذي تعرف أن عليك فعله.",
    familiar: [["6 مرات", "البريد الذي فتحته ثم أغلقته مجددًا."], ["غدًا", "المكالمة التي تؤجّلها كل يوم."], ["تقريبًا", "التقرير الذي كدت تبدأ به."], ["ما زالت", "حقيبة النادي عند الباب."], ["مجددًا", "القرار الذي تدور حوله."], ["لاحقًا", "الرسالة التي سترسلها لاحقًا."]],
    howEy: "كيف يعمل",
    howH: "ثلاث ضغطات، ثلاثون ثانية.",
    steps: [["ما الذي تتجنبه؟", "اختر مجالًا (المال، العمل، رسالة، مكالمة، قرار، الصحة، المنزل، العائلة، الراحة) أو اكتبه بكلماتك: «الاتصال بالبنك». لكل مجال أفضل 4 خطوات خاصة به."], ["ما شعورك تجاهه؟", "مُثقَل، قلِق، متردّد، ضجِر، متعب، أو تريدها مثالية. تسمية الشعور تخفّف قبضته."], ["خطوة المحترفين", "ما يفعله الرياضي البطل أو المدير التنفيذي مع هذا الشعور بالذات. لكل خطوة مؤقّتها (من دقيقتين إلى 15 دقيقة)، ويتابع معك Reset عند انتهائه."]],
    botName: "Reset",
    botSub: "يرد خلال ثوانٍ",
    founderEy: "لماذا Reset",
    founderQ: "صُمّمت تطبيقات كثيرة لتبقيك تتصفّح، أما Reset فصُمّم ليدفعك إلى الحركة: خطوة صغيرة نحو ما تتجنبه، ثم تعود إلى حياتك.",
    founderBy: "أمنية، المؤسِّسة · الإمارات",
    priceH: "أقل من ثمن فنجان قهوة في الأسبوع.",
    trialChip: "الأيام السبعة الأولى مجانية",
    best: "الأوفر",
    endH: "ما الذي تتجنبه الآن؟",
    endSub: "افتح واتساب: ثلاث ضغطات، وخطوة صغيرة واحدة.",
    tagline: "تطبيقات كثيرة للتشتّت، وهذا التطبيق للإنجاز.",
    h1: "متعثّر؟ أعد ضبط يومك في 30 ثانية عبر واتساب.",
    lead: "ثلاث ضغطات: ما تتجنبه، وشعورك تجاهه، والخطوة التي يتخذها أصحاب الأداء العالي. ثم تنفّذها، ويتابع معك Reset عند انتهاء المؤقت.",
    ctaTrial: "ابدأ عبر واتساب — 7 أيام مجانًا",
    cta: "ابدأ عبر واتساب",
    soon: "قريبًا",
    noApp: "لا حاجة إلى تثبيت تطبيق، ولا إلى بطاقة للبدء.",
    chat: [
      ["bot", "ما الذي تتجنبه الآن؟"],
      ["me", "المال"],
      ["bot", "ما شعورك تجاهه؟"],
      ["me", "قلِق"],
      ["bot", "خطوة المحترفين: اختر واحدة وابدأ فورًا."],
      ["me", "انظر إلى الرقم فقط"],
      ["bot", "يسمّيه الرياضيون ضبط الاستثارة: نفس بطيء واحد، ثم تحرّك قبل أن يقرّر الشعور عنك. ابدأ الآن: انظر إلى الرقم فقط. المؤقت: دقيقتان."],
      ["bot", "انتهى الوقت (دقيقتان). «انظر إلى الرقم فقط»: هل أنجزتها؟"],
      ["me", "أنجزتها ✓"],
      ["bot", "ضغطة واحدة: منذ متى كانت هذه المهمة مؤجلة؟"],
      ["me", "أسابيع"],
      ["bot", "سُجِّل ذلك. مجموع التأجيل الذي أنهيته حتى الآن: نحو أسبوعين."],
    ],
    forWho: "للّحظة التي تعرف فيها ما عليك فعله ومع ذلك لا تبدأ: الرسالة التي تؤجّلها، والمهمة التي تفتحها ثم تغلقها، والقرار الذي تدور حوله.",
    price: "الأسعار",
    trialLine: "الأيام السبعة الأولى مجانية، ثم:",
    month: "شهريًا",
    year: "سنويًا · توفير 28%",
    aed: "درهم",
    payNote: 'الدفع عبر Apple Pay أو Google Pay أو البطاقة عند انتهاء التجربة. يمكنك الإلغاء في أي وقت بإرسال "إلغاء".',
    scan: "تتصفّح من الحاسوب؟ امسح الرمز بهاتفك لفتح واتساب.",
    shareTitle: "هل تعرف شخصًا متعثّرًا؟",
    shareBtn: "أرسل إليه Reset",
    shareText: "ساعدني هذا على التوقف عن التأجيل: ثلاث ضغطات عبر واتساب، ثم خطوة صغيرة:",
    copied: "تم نسخ الرابط",
    privacy: "الخصوصية",
    terms: "الشروط",
    neverSell: "لا نبيع بياناتك أبدًا.",
    posterH: "متعثّر؟ أعد ضبط يومك في 30 ثانية.",
    posterSub: "امسح الرمز · ثلاث ضغطات عبر واتساب · خطوة صغيرة. 7 أيام مجانًا.",
    calmTitle: "دقيقة هدوء",
    calmSub: "خمسة مشاهد من الطبيعة بأصواتها: ريح الصحراء، وموج البحر، وطيور البحيرة، والمطر، وليل الصحراء. تنفّس دقيقة واحدة، ثم خطوة صغيرة.",
    calmBefore: "قبل العمل",
    calmAfter: "بعد العمل",
  },
} as const;

function Qr({ text, size }: { text: string; size: number }) {
  const qr = qrcode(0, "M");
  qr.addData(unescape(encodeURIComponent(text)), "Byte"); // UTF-8 bytes
  qr.make();
  const n = qr.getModuleCount();
  const cells: string[] = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) cells.push(`M${c + 4} ${r + 4}h1v1h-1z`);
  return (
    <svg role="img" aria-label="QR code" viewBox={`0 0 ${n + 8} ${n + 8}`} width={size} height={size} shapeRendering="crispEdges" style={{ display: "block", background: "#fff", borderRadius: 8 }}>
      <path d={cells.join("")} fill={C.ink} />
    </svg>
  );
}

function Poster({ lang, refName }: { lang: Lang; refName: string }) {
  const t = COPY[lang];
  return (
    <div dir={lang === "ar" ? "rtl" : "ltr"} style={{ minHeight: "100vh", background: "#fff", color: C.ink, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div style={{ textAlign: "center", maxWidth: 420 }}>
        <div style={{ fontSize: 14, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", marginBottom: 16 }}>Reset</div>
        <h1 style={{ fontSize: 30, lineHeight: 1.25, margin: "0 0 18px" }}>{t.posterH}</h1>
        <div style={{ display: "flex", justifyContent: "center", marginBottom: 18 }}>
          <Qr text={pageUrl(lang, refName)} size={260} />
        </div>
        <div style={{ fontSize: 17, color: C.sub, lineHeight: 1.5 }}>{t.posterSub}</div>
        <div style={{ fontSize: 14, color: C.muted, marginTop: 10 }}>{pageUrl(lang).replace(/^https?:\/\//, "")}</div>
      </div>
    </div>
  );
}

function WaIcon() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" />
    </svg>
  );
}

/** UAE dusk: low sun, a generic skyline far away, dunes in front, a few birds. Our own drawing.
 *  Dunes stretch to any width; the sun, skyline and birds keep their shape. */
function Dusk({ className }: { className: string }) {
  // [x, height, width] in a 240-wide strip
  const towers = [
    [8, 26, 6], [16, 40, 5], [23, 31, 7], [32, 52, 5], [39, 36, 6], [47, 22, 8], [57, 44, 5], [64, 30, 6],
    [150, 28, 6], [158, 46, 5], [165, 34, 7], [174, 58, 4], [180, 38, 6], [188, 26, 7], [197, 42, 5], [204, 30, 6], [212, 20, 8],
  ];
  return (
    <div className={className} aria-hidden="true">
      <svg className="rl-sky" viewBox="0 0 240 100" preserveAspectRatio="xMidYMax meet">
        <circle cx="118" cy="60" r="34" fill="#fff1dc" opacity="0.18" />
        <circle className="rl-sun" cx="118" cy="60" r="20" fill="#fff1dc" opacity="0.95" />
        <g fill="#8d7f84" opacity="0.38">
          {towers.map(([x, h, w], i) => (
            <rect key={i} x={x} y={100 - h} width={w} height={h} rx="0.8" />
          ))}
          <path d="M175 100 L177 30 L179 100 Z" />
        </g>
        <g className="rl-bird" fill="none" stroke="#4b4f55" strokeWidth="0.9" strokeLinecap="round" opacity="0.55">
          <path d="M20 30 q3 -3 6 0 q3 -3 6 0" />
          <path d="M38 22 q2 -2 4 0 q2 -2 4 0" />
        </g>
      </svg>
      <svg className="rl-dunes" viewBox="0 0 400 60" preserveAspectRatio="none">
        <path d="M0 18 C60 2 110 6 170 16 C230 26 300 4 400 12 L400 60 L0 60 Z" fill="#c98f74" />
        <path d="M0 32 C80 18 150 24 220 34 C290 44 340 26 400 30 L400 60 L0 60 Z" fill="#a8786a" />
        <path d="M0 46 C90 38 170 42 250 50 C320 56 360 48 400 48 L400 60 L0 60 Z" fill="#7d6560" />
      </svg>
    </div>
  );
}

function NightDunes() {
  const stars = [[30, 20], [80, 40], [140, 14], [210, 34], [260, 12], [330, 28], [370, 46], [110, 60]];
  return (
    <svg aria-hidden="true" viewBox="0 0 400 110" preserveAspectRatio="xMidYMax slice" style={{ display: "block", width: "100%", height: 110, marginTop: 22 }}>
      {stars.map(([x, y], i) => (
        <circle key={i} className="rl-star" cx={x} cy={y} r={i % 2 ? 1.2 : 1.6} fill="#f6e7cf" style={{ animationDelay: `${i * 0.4}s` }} />
      ))}
      <circle cx="320" cy="34" r="10" fill="#f6e7cf" opacity="0.9" />
      <circle cx="325" cy="31" r="9" fill="#1f3d42" />
      <path d="M0 84 C70 66 140 72 210 82 C280 92 330 72 400 78 L400 110 L0 110 Z" fill="#2c4c50" />
      <path d="M0 98 C90 88 170 92 250 100 C320 106 360 98 400 98 L400 110 L0 110 Z" fill="#203b3f" />
    </svg>
  );
}

/** WhatsApp-style phone: the real 3-tap flow, typed in when it scrolls into view. */
function Phone({ t }: { t: (typeof COPY)[Lang] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [play, setPlay] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return setPlay(true);
    const io: IntersectionObserver = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setPlay(true);
          io.disconnect();
        }
      },
      { threshold: 0.3 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div className="rl-phone" ref={ref}>
      <div className="rl-screen">
        <div className="rl-bar">
          <div className="rl-avatar">R</div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{t.botName}</div>
            <small>{t.botSub}</small>
          </div>
        </div>
        <div className={`rl-chat${play ? " rl-play" : ""}`}>
          {t.chat.map(([who, line], i) => (
            <div key={i} className={`rl-msg${who === "me" ? " me" : ""}`} style={{ ["--i" as any]: i }}>
              <span>{line}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Landing() {
  const qs = new URLSearchParams(window.location.search);
  const [lang, setLang] = useState<Lang>(() => pickLang(window.location.search, navigator.language));
  const [copied, setCopied] = useState(false);
  if (qs.has("privacy")) return <Privacy />;
  if (qs.has("terms")) return <Terms />;
  const ref = getRef(window.location.search);
  if (qs.has("qr")) return <Poster lang={lang} refName={ref} />;
  if (qs.has("calm")) return <Calm lang={lang} wa={waLink(lang, ref)} />;

  const t = COPY[lang];
  const rtl = lang === "ar";
  const wa = waLink(lang, ref);
  const desktop = typeof window.matchMedia === "function" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  const switchLang = () => {
    const next: Lang = rtl ? "en" : "ar";
    setLang(next);
    track("switch_lang", { to: next });
    const p = new URLSearchParams(window.location.search);
    p.set("lang", next);
    window.history.replaceState(null, "", `${window.location.pathname}?${p.toString()}`);
    document.documentElement.lang = next;
  };

  const share = async () => {
    const url = pageUrl(lang, ref);
    track("share_click", { lang });
    const nav = navigator as Navigator & { share?: (d: { text?: string; url?: string }) => Promise<void> };
    if (nav.share) {
      try {
        await nav.share({ text: t.shareText, url });
        return;
      } catch (e) {
        if ((e as Error)?.name === "AbortError") return; // user closed the share sheet
      }
    }
    if (!desktop) {
      window.location.href = `https://wa.me/?text=${encodeURIComponent(`${t.shareText} ${url}`)}`;
      return;
    }
    try {
      await navigator.clipboard.writeText(`${t.shareText} ${url}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.open(`https://wa.me/?text=${encodeURIComponent(`${t.shareText} ${url}`)}`, "_blank", "noopener");
    }
  };

  const cta = (label: string, where: string) =>
    wa ? (
      <a className="rl-cta" href={wa} onClick={() => track("start_whatsapp", { lang, where, ref: ref || "direct" })}>
        <WaIcon />
        {label}
      </a>
    ) : (
      <div className="rl-cta soon">{t.soon}</div>
    );

  return (
    <div className="rl" dir={rtl ? "rtl" : "ltr"} lang={lang}>
      {/* Hero: the noise settles into one step */}
      <header className="rl-hero">
        <div className="rl-wrap">
          <nav className="rl-nav">
            <div className="rl-logo"><i />Reset</div>
            <button className="rl-lang" onClick={switchLang} lang={rtl ? "en" : "ar"}>{t.switchTo}</button>
          </nav>
          <div className="rl-hero-grid">
            <div>
              <span className="rl-kicker">{t.kicker}</span>
              <h1 className="rl-h1">
                {t.h1a} <em>{t.h1b}</em>
              </h1>
              <p className="rl-lead">{t.heroLead}</p>
              <div className="rl-hero-btns">
                <button
                  className="rl-try-hero"
                  onClick={() => {
                    window.dispatchEvent(new Event("rl-try"));
                    document.getElementById("try")?.scrollIntoView({ behavior: "smooth", block: "center" });
                  }}
                >
                  {t.tryBtn}
                </button>
                {cta(t.ctaTrial, "top")}
              </div>
              <p className="rl-note">{t.noApp}</p>
              {/* Proof, not promises: what the bot actually sends at the end of the trial. */}
              <figure className="rl-receipt">
                <figcaption>{t.receiptEy}</figcaption>
                <div className="rl-receipt-big">
                  <strong>{t.receiptBig}</strong> {t.receiptBigSub}
                </div>
                <div className="rl-receipt-msg">{t.receiptMsg}</div>
              </figure>
            </div>
            <Phone t={t} />
          </div>
        </div>
        <Dusk className="rl-scene" />
      </header>

      {/* Try it here: the real 3 taps, right on the page */}
      <section className="rl-sec" style={{ paddingBottom: 0 }}>
        <div className="rl-wrap" style={{ maxWidth: 560 }}>
          <TryReset lang={lang} wa={wa} onTrack={track} />
        </div>
      </section>

      {/* Sound familiar */}
      <section className="rl-sec">
        <div className="rl-wrap">
          <div className="rl-eyebrow">{t.familiarEy}</div>
          <h2 className="rl-h2">{t.familiarH}</h2>
          <div className="rl-cards">
            {t.familiar.map(([big, line], i) => (
              <div key={i} className="rl-card">
                <strong>{big}</strong>
                {line}
              </div>
            ))}
          </div>
          <p style={{ color: "var(--sub)", lineHeight: 1.6, margin: "18px 0 0", fontSize: 15 }}>{t.forWho}</p>
        </div>
      </section>

      {/* How it works */}
      <section className="rl-sec" style={{ paddingTop: 0 }}>
        <div className="rl-wrap">
          <div className="rl-eyebrow">{t.howEy}</div>
          <h2 className="rl-h2">{t.howH}</h2>
          <div className="rl-steps">
            {t.steps.map(([h, p], i) => (
              <div key={i} className="rl-stepcard">
                <div className="rl-num">{i + 1}</div>
                <div>
                  <h3>{h}</h3>
                  <p>{p}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Calm minute + founder */}
      <section className="rl-sec" style={{ paddingTop: 0 }}>
        <div className="rl-wrap rl-two">
          <div className="rl-calm">
            <div className="rl-breath" aria-hidden="true" />
            <h2 className="rl-h2">{t.calmTitle}</h2>
            <p>{t.calmSub}</p>
            <div className="rl-calm-btns">
              {(["start", "end"] as const).map((m) => (
                <a key={m} href={`/?calm=${m}${rtl ? "&lang=ar" : ""}${ref ? `&ref=${ref}` : ""}`} onClick={() => track("calm_open", { lang, mode: m })}>
                  {m === "start" ? t.calmBefore : t.calmAfter}
                </a>
              ))}
            </div>
            <NightDunes />
          </div>
          <div className="rl-founder" style={{ marginTop: 0 }}>
            <div className="rl-mono" aria-hidden="true">{rtl ? "أ" : "O"}</div>
            <div>
              <div className="rl-eyebrow">{t.founderEy}</div>
              <blockquote>{rtl ? `«${t.founderQ}»` : `“${t.founderQ}”`}</blockquote>
              <cite>— {t.founderBy}</cite>
            </div>
          </div>
        </div>
      </section>

      {/* Price */}
      <section className="rl-sec" style={{ paddingTop: 0 }}>
        <div className="rl-wrap" style={{ maxWidth: 640 }}>
          <div className="rl-eyebrow">{t.price}</div>
          <h2 className="rl-h2">{t.priceH}</h2>
          <div className="rl-trial">{t.trialChip}</div>
          <div className="rl-price">
            <div className="rl-plan">
              <div className="amt">29 <small>{t.aed}</small></div>
              <div className="per">{t.month}</div>
            </div>
            <div className="rl-plan best">
              <span className="rl-badge">{t.best}</span>
              <div className="amt">249 <small>{t.aed}</small></div>
              <div className="per">{t.year}</div>
            </div>
          </div>
          <p className="rl-fine">{t.payNote}</p>
        </div>
      </section>

      {/* Final call */}
      <footer className="rl-end">
        <div className="rl-wrap">
          <div className="rl-end-inner">
            <h2 className="rl-h2">{t.endH}</h2>
            <p style={{ color: "#3f5055", margin: "0 0 20px", fontSize: 17 }}>{t.endSub}</p>
            {cta(t.cta, "bottom")}
            {wa && desktop && (
              <div className="rl-qr">
                <Qr text={wa} size={104} />
                <div>{t.scan}</div>
              </div>
            )}
            <div className="rl-share">
              {t.shareTitle}
              <br />
              <button onClick={share}>{copied ? t.copied : t.shareBtn}</button>
            </div>
            <div className="rl-foot">
              <div style={{ marginBottom: 6 }}>{t.tagline}</div>
              <a href="/?privacy">{t.privacy}</a> · <a href="/?terms">{t.terms}</a> · {t.neverSell}
            </div>
          </div>
        </div>
        <Dusk className="rl-scene" />
      </footer>
    </div>
  );
}
