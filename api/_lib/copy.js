// Everything Reset says on WhatsApp, in English and Arabic.
// WhatsApp limits: list row title <= 24 chars, button title <= 20 chars.

// The three steps (what you avoid → how it feels → the pro move) live in moves.json,
// shared word-for-word with the website (src/moves.json). Built on:
// - naming the task (specificity) and naming the feeling (affect labeling, Lieberman 2007;
//   procrastination as short-term mood repair, Sirois & Pychyl 2013);
// - the move = what elite performers do with that feeling: chunking, arousal control,
//   fast reversible decisions, sprint intervals, energy management, ship-then-improve;
//   plus next physical action (GTD), the 2-minute rule, do / schedule / delegate / drop.
const M = require("./moves.json");
const { areaOf, feelingOf } = require("./match");

/** Options for the move step: the pro move for this task × feeling first, then the task's moves. */
// Typed answers are matched to an area / feeling by keywords (match.js);
// if nothing matches they fall back to the "A work task" moves.
const DEFAULT_AREA = 1;
function movesFor(lang, draft = {}) {
  const ti = areaOf(M.tasks, draft.avoiding);
  const fi = feelingOf(M.feelings, draft.mind);
  const base = (M.moves[ti] || M.moves[DEFAULT_AREA])[lang];
  const pro = ti >= 0 && fi >= 0 ? base[M.proIdx[ti][fi]] : null;
  return pro ? [pro, ...base.filter((m) => m !== pro)] : [...base];
}
/** Minutes on the timer for this move (default 2), and whether the move now is scheduling it. */
const timingFor = (move) => ({ min: 2, plan: false, ...((M.timing || {})[move] || {}) });
// Arabic counted nouns: 2 → دقيقتان / دقيقتين, 3–10 → دقائق, 11+ → دقيقة
const arMin = (n, acc) => (n === 2 ? (acc ? "دقيقتين" : "دقيقتان") : n <= 10 ? `${n} دقائق` : `${n} دقيقة`);

/** Copy-ready text with blanks for moves where words are the hard part (or null). */
// Rough days of waiting → [count, unit]: under 2 weeks in days, under 2 months in weeks, then months.
const WAIT_DAYS = { d: 3, w: 14, m: 60 };
const spanParts = (d) => (d < 14 ? [Math.max(1, Math.round(d)), "day"] : d < 60 ? [Math.round(d / 7), "week"] : [Math.round(d / 30), "month"]);

const scriptFor = (move) => ((M.scripts || {})[move]) || null;

/** The coaching line for the feeling they named. */
const cueFor = (lang, feeling) => {
  const fi = feelingOf(M.feelings, feeling);
  return (fi >= 0 ? M.cues[fi] : M.cueDefault)[lang];
};
/** An even smaller move after a slip, by task. */
const tinyFor = (lang, task) => {
  const ti = areaOf(M.tasks, task);
  return (M.tiny[ti] || M.tiny[DEFAULT_AREA])[lang];
};

const T = {
  en: {
    welcome: "I'm Reset. When your head is full and you can't start, message me. Three taps, one small move, done.\n\nYour first 7 days are free. I'll send one short reminder a day, at 9 AM (Dubai time) to begin with, then at the hour you usually get stuck. Reply \"time\" to choose the hour, or \"no reminders\" to turn it off.",
    welcomeBack: "Welcome back to Reset. Your free trial was already used on this number.",
    askAvoid: "What are you avoiding right now? Pick one, or just type it (e.g. \"call the bank\").",
    askFeel: "How does it feel?",
    askFeelTyped: (what) => `"${what}". How does it feel?`,
    askMove: "The pro move. Pick one and start right away.",
    listButton: "Choose",
    typeOwn: "Type my own",
    typeIt: "Type it in one line.",
    go: (move, cue, { min, plan }) =>
      plan
        ? `${cue}\n\nGo: ${move}. Put it in your calendar or set an alarm now: ${min} minutes.\n\nI'll check in when the ${min} minutes are up.`
        : `${cue}\n\nGo: ${move}. Timer: ${min} minutes.\n\nI'll check in when the ${min} minutes are up.`,
    followup: (move, min) => (move ? `Time's up (${min || 2} min). "${move}": done?` : "Time's up. Is it done?"),
    stillDone: "Done",
    slipped: "Not yet",
    doneNow: "Done ✓",
    smaller: "Make it smaller",
    somethingElse: "Something else",
    scriptHint: "Copy the next message and fill in the blanks.",
    smallerIntro: "Normal. Even pros miss reps. Smaller:",
    askBlocker: "What's really stopping you? Name it and we'll shrink it.",
    blockerCue: "Pros name the real obstacle, then make the next step small enough to beat it.",
    doneReply: (n) => `That's a rep: ${n} kept. Champions stack reps.\n\nMomentum is on your side. If you can, keep going 5 more minutes.`,
    slippedReply: (tiny) => `Normal. Even pros miss reps, and being kind to yourself makes the next one more likely.\n\nSmaller: ${tiny}. Message me "reset" when you're ready.`,
    voice: "Tap or type for now — I can't read voice notes yet.",
    recap: (r, k, waited = "") =>
      `In your free days: ${r} reset${r === 1 ? "" : "s"}, ${k} move${k === 1 ? "" : "s"} kept.${waited ? `\nThings you cleared had been waiting ${waited} in total.` : ""}\n\n`,
    waitAsk: "One tap: how long had this been waiting?",
    waitDays: "Days",
    waitWeeks: "Weeks",
    waitMonths: "Months or more",
    waitNoted: (span) => `Noted. Waiting you've cleared so far: ${span}.`,
    span: (d) => {
      const [n, unit] = spanParts(d);
      return `about ${n} ${unit}${n === 1 ? "" : "s"}`;
    },
    paywall: (monthly, yearly, recap = "") =>
      `Your 7 free days are over.\n\n${recap}Keep Reset:\n• 29 AED / month: ${monthly}\n• 249 AED / year (save 28%): ${yearly}\n\nCancel anytime.`,
    trialEnding: (monthly, recap = "") => `Your free trial ends tomorrow.\n\n${recap}Keep Reset for 29 AED / month: ${monthly}`,
    plans: (monthly, yearly, recap = "") =>
      `Your trial is still on.\n\n${recap}To keep Reset after it ends:\n• 29 AED / month: ${monthly}\n• 249 AED / year (save 28%): ${yearly}\n\nCancel anytime.`,
    activated: "You're in. Reset is yours. Message me whenever you're stuck.",
    ended: "Your Reset subscription has ended. Message me if you want it back.",
    manage: (url) => `Manage or cancel your subscription here: ${url}`,
    manageMissing: "To cancel, reply with your email and we'll do it for you.",
    help: "Send any message to start a reset.\n• \"plans\" — subscribe (29 AED / month)\n• \"cancel\" — manage your subscription\n• \"calm\" — one calm minute before you start\n• \"time\" — choose when I remind you\n• \"stop\" — stop the daily reminder\n• \"delete my data\" — erase everything\n• \"عربي\" — switch to Arabic",
    nudge: "Anything you're avoiding right now? Tap to reset.",
    // Free-form twin of the reset_weekly_summary template (docs/WHATSAPP_TEMPLATES.md).
    weekly: (kept, waited) =>
      `Your weekly Reset summary.\n\nThings you had been putting off and finished this week: ${kept}.${waited ? `\nThey had been waiting ${waited} in total.` : ""}\n\nReady for the next one?`,
    notRecorded: "not recorded",
    timeAsk: "When should I remind you each day? Pick the hour you usually get stuck (Dubai time).",
    timeButton: "Pick a time",
    timeOff: "No reminders",
    timeSet: (h) => `Done. I'll remind you every day at ${h}.`,
    timeLearned: (h) => `You usually reset around ${h}, so from tomorrow I'll remind you then instead. Reply "time" to pick another hour.`,
    hour: (h) => (h === 0 ? "12 AM" : h < 12 ? `${h} AM` : h === 12 ? "12 PM" : `${h - 12} PM`),
    startButton: "Reset now",
    calmButton: "Calm first",
    calm: (url) => `One calm minute.\n\nBreathe in for 4… out for 6. Three times. Let your shoulders drop.\n\nWant the full minute with rain and a breathing circle? ${url}\n\nWhen you're ready, tap below.`,
    calmReady: "Ready? One small move.",
    switched: "Switched to English.",
    deleteAsk: "Delete everything Reset has about you: your resets, your history and this number's account? This can't be undone.",
    deleteYes: "Yes, delete",
    deleteNo: "Keep it",
    deleted: "Done. Everything is deleted. If you message again, you start fresh.",
    deletedPaid: (url) => `Done. Your data is deleted. Your subscription is separate: cancel it here so you're not charged again: ${url}`,
    deleteKept: "Kept. Nothing was deleted.",
    stopped: "Stopped. No more daily reminders. I'll only reply when you message me.",
    stoppedPaid: (url) => `Stopped. No more daily reminders. To cancel your subscription too: ${url}`,
    pmfAsk: "One quick question: if Reset disappeared tomorrow, how would you feel?",
    pmfVery: "Very disappointed",
    pmfSome: "A bit disappointed",
    pmfNot: "Not really",
    nopayAsk: "If you're not continuing, what's the main reason? One tap helps me make Reset better.",
    nopayPrice: "The price",
    nopayUnused: "I didn't use it",
    nopayNotUseful: "Not useful for me",
    thanks: "Thank you — noted. Message me whenever you're stuck.",
  },
  ar: {
    welcome: "أنا Reset. عندما يمتلئ ذهنك ولا تستطيع البدء، راسلني: ثلاث ضغطات، وخطوة صغيرة، وانتهى الأمر.\n\nالأيام السبعة الأولى مجانية. سأرسل إليك تذكيرًا قصيرًا واحدًا كل يوم، في الساعة 9 صباحًا (بتوقيت دبي) في البداية، ثم في الساعة التي تتعثّر فيها عادةً. أرسل \"الوقت\" لتختار الساعة، أو \"إيقاف التذكير\" لإيقافه.",
    welcomeBack: "مرحبًا بعودتك إلى Reset. لقد استُخدمت التجربة المجانية سابقًا على هذا الرقم.",
    askAvoid: "ما الذي تتجنبه الآن؟ اختر من القائمة، أو اكتبه بكلماتك (مثل: «الاتصال بالبنك»).",
    askFeel: "ما شعورك تجاهه؟",
    askFeelTyped: (what) => `«${what}». ما شعورك تجاهه؟`,
    askMove: "خطوة المحترفين: اختر واحدة وابدأ فورًا.",
    listButton: "اختر",
    typeOwn: "سأكتبها بنفسي",
    typeIt: "اكتبها في سطر واحد.",
    go: (move, cue, { min, plan }) =>
      plan
        ? `${cue}\n\nابدأ الآن: ${move}. ضعها في تقويمك أو اضبط منبّهًا الآن: ${arMin(min)}.\n\nسأعود إليك بعد ${arMin(min, true)}.`
        : `${cue}\n\nابدأ الآن: ${move}. المؤقت: ${arMin(min)}.\n\nسأعود إليك بعد ${arMin(min, true)}.`,
    followup: (move, min) => (move ? `انتهى الوقت (${arMin(min || 2)}). «${move}»: هل أنجزتها؟` : "انتهى الوقت. هل أنجزتها؟"),
    stillDone: "أنجزتها",
    slipped: "ليس بعد",
    doneNow: "أنجزتها ✓",
    smaller: "اجعلها أصغر",
    somethingElse: "شيء آخر يعيقني",
    scriptHint: "انسخ الرسالة التالية واملأ الفراغات.",
    smallerIntro: "هذا طبيعي؛ حتى المحترفون يخفقون أحيانًا. خطوة أصغر:",
    askBlocker: "ما الذي يعيقك فعلًا؟ سمِّه لنصغّره معًا.",
    blockerCue: "يسمّي المحترفون العائق الحقيقي، ثم يجعلون الخطوة التالية صغيرة بما يكفي لتجاوزه.",
    doneReply: (n) => `هذه جولة ناجحة: ${n} حتى الآن. الأبطال يراكمون الجولات.\n\nالزخم في صالحك؛ إن استطعت فواصل 5 دقائق أخرى.`,
    slippedReply: (tiny) => `هذا طبيعي؛ حتى المحترفون يخفقون أحيانًا، والرفق بنفسك يجعل نجاح المرة القادمة أرجح.\n\nخطوة أصغر: ${tiny}. راسلني متى كنت مستعدًا.`,
    voice: "يُرجى الضغط على أحد الخيارات أو الكتابة؛ لا أستطيع قراءة الرسائل الصوتية حاليًا.",
    recap: (r, k, waited = "") =>
      `خلال أيامك المجانية: ${r} من جلسات Reset، و${k} من الخطوات أنجزتها.${waited ? `\nوما أنجزته كان مؤجلًا ${waited} في مجموعه.` : ""}\n\n`,
    waitAsk: "ضغطة واحدة: منذ متى كانت هذه المهمة مؤجلة؟",
    waitDays: "أيام",
    waitWeeks: "أسابيع",
    waitMonths: "أشهر أو أكثر",
    waitNoted: (span) => `سُجِّل ذلك. مجموع التأجيل الذي أنهيته حتى الآن: ${span}.`,
    span: (d) => {
      const [n, unit] = spanParts(d);
      // After نحو the noun is genitive: نحو يوم، نحو يومين، نحو 3 أيام، نحو 12 يومًا
      const f = { day: ["يوم", "يومين", "أيام", "يومًا"], week: ["أسبوع", "أسبوعين", "أسابيع", "أسبوعًا"], month: ["شهر", "شهرين", "أشهر", "شهرًا"] }[unit];
      if (n === 1) return `نحو ${f[0]}`;
      if (n === 2) return `نحو ${f[1]}`;
      return `نحو ${n} ${n <= 10 ? f[2] : f[3]}`;
    },
    paywall: (monthly, yearly, recap = "") =>
      `انتهت أيامك المجانية السبعة.\n\n${recap}للاستمرار مع Reset:\n• 29 درهمًا شهريًا: ${monthly}\n• 249 درهمًا سنويًا (توفير 28%): ${yearly}\n\nيمكنك الإلغاء في أي وقت.`,
    trialEnding: (monthly, recap = "") => `تنتهي تجربتك المجانية غدًا.\n\n${recap}للاستمرار بـ 29 درهمًا شهريًا: ${monthly}`,
    plans: (monthly, yearly, recap = "") =>
      `تجربتك المجانية ما زالت سارية.\n\n${recap}للاستمرار مع Reset بعدها:\n• 29 درهمًا شهريًا: ${monthly}\n• 249 درهمًا سنويًا (توفير 28%): ${yearly}\n\nيمكنك الإلغاء في أي وقت.`,
    activated: "تم تفعيل اشتراكك في Reset. راسلني متى شعرت بالتعثّر.",
    ended: "انتهى اشتراكك في Reset. راسلني إذا رغبت في تجديده.",
    manage: (url) => `يمكنك إدارة اشتراكك أو إلغاؤه من هنا: ${url}`,
    manageMissing: "للإلغاء، أرسل بريدك الإلكتروني وسنلغي الاشتراك نيابةً عنك.",
    help: "أرسل أي رسالة لتبدأ.\n• \"اشتراك\": الاشتراك (29 درهمًا شهريًا)\n• \"إلغاء\": إدارة الاشتراك\n• \"هدوء\": دقيقة هدوء قبل أن تبدأ\n• \"الوقت\": اختيار موعد التذكير\n• \"توقف\": إيقاف التذكير اليومي\n• \"احذف بياناتي\": حذف كل بياناتك\n• \"English\": التحويل إلى الإنجليزية",
    nudge: "هل هناك أمر تتجنبه الآن؟ اضغط وابدأ.",
    weekly: (kept, waited) =>
      `ملخصك الأسبوعي في Reset.\n\nعدد الأمور المؤجلة التي أنجزتها هذا الأسبوع: ${kept}.${waited ? `\nوكانت مؤجلة ${waited} في مجموعها.` : ""}\n\nهل أنت مستعد للخطوة التالية؟`,
    notRecorded: "غير مسجّلة",
    timeAsk: "متى تريد أن أذكّرك كل يوم؟ اختر الساعة التي تتعثّر فيها عادةً (بتوقيت دبي).",
    timeButton: "اختر الوقت",
    timeOff: "بدون تذكير",
    timeSet: (h) => `تم. سأذكّرك كل يوم في ${h}.`,
    timeLearned: (h) => `لاحظت أنك تبدأ Reset عادةً نحو ${h}، لذا سأذكّرك في هذا الوقت بدءًا من الغد. أرسل "الوقت" لتختار ساعة أخرى.`,
    hour: (h) => {
      const n = h % 12 === 0 ? 12 : h % 12;
      const part = h < 12 ? "صباحًا" : h < 15 ? "ظهرًا" : h < 18 ? "عصرًا" : "مساءً";
      return `الساعة ${n} ${part}`;
    },
    startButton: "ابدأ الآن",
    calmButton: "لحظة هدوء أولًا",
    calm: (url) => `دقيقة هدوء.\n\nخذ شهيقًا لأربع ثوانٍ… وزفيرًا لست ثوانٍ. ثلاث مرات. ودع كتفيك يسترخيان.\n\nأتريد الدقيقة كاملة مع صوت المطر ودائرة التنفس؟ ${url}\n\nعندما تكون مستعدًا، اضغط أدناه.`,
    calmReady: "هل أنت مستعد؟ خطوة صغيرة واحدة.",
    switched: "تم التحويل إلى العربية.",
    deleteAsk: "هل تريد حذف كل ما لدينا عنك: خطواتك وسجلك وحساب هذا الرقم؟ لا يمكن استرجاع البيانات بعد الحذف.",
    deleteYes: "نعم، احذف",
    deleteNo: "لا، أبقِها",
    deleted: "تم حذف كل بياناتك. إذا راسلتنا مجددًا، فستبدأ من جديد.",
    deletedPaid: (url) => `تم حذف بياناتك. الاشتراك منفصل عن البيانات، فيُرجى إلغاؤه من هنا حتى لا تُخصم منك رسوم أخرى: ${url}`,
    deleteKept: "حسنًا، لم يُحذف شيء.",
    stopped: "تم الإيقاف. لن تصلك تذكيرات يومية بعد الآن، ولن أرد إلا عندما تراسلني.",
    stoppedPaid: (url) => `تم الإيقاف. لن تصلك تذكيرات يومية بعد الآن. ولإلغاء اشتراكك أيضًا: ${url}`,
    pmfAsk: "سؤال قصير: لو اختفى Reset غدًا، فكيف سيكون شعورك؟",
    pmfVery: "بخيبة أمل كبيرة",
    pmfSome: "ببعض الخيبة",
    pmfNot: "لن أتأثر",
    nopayAsk: "إذا قرّرت عدم الاستمرار، فما السبب الرئيسي؟ ضغطة واحدة تساعدني على تحسين Reset.",
    nopayPrice: "السعر",
    nopayUnused: "لم أستخدمه",
    nopayNotUseful: "لم يكن مفيدًا لي",
    thanks: "شكرًا لك، وصلت إجابتك. راسلني متى شعرت بالتعثّر.",
  },
};

const ARABIC = /[؀-ۿ]/;
const detectLang = (text) => (ARABIC.test(text || "") ? "ar" : "en");

// A greeting or the landing page's prefilled "Reset [ref]" sent mid-reset means "start again",
// never an answer. Whole message only: "Reset my bank password" is still their own words.
const START_WORDS = ["reset", "start", "hi", "hello", "hey", "salam", "ابدأ reset", "ابدأ", "ابدا", "مرحبا", "أهلا", "اهلا", "السلام عليكم", "سلام"];
const isStart = (text) =>
  START_WORDS.includes(
    (text || "")
      .replace(/\[[A-Za-z0-9_-]{1,24}\]/g, "") // the ?ref tag
      .replace(/[\u064B-\u0652]/g, "") // Arabic vowel marks: مرحبًا = مرحبا
      .replace(/[!.,،؟?\u{1F44B}]/gu, "")
      .trim()
      .toLowerCase()
  );

const CANCEL_WORDS = ["cancel", "unsubscribe", "الغاء", "إلغاء", "الغ", "إلغاء الاشتراك"];
// WhatsApp users expect "STOP" to stop messages (Meta opt-out practice): it turns off reminders.
const STOP_WORDS = ["stop", "توقف", "وقف", "أوقف", "اوقف", "no reminders", "بدون تذكير", "إيقاف التذكير", "ايقاف التذكير"];
const HELP_WORDS = ["help", "?", "مساعدة", "؟"];
// Opens the reminder-hour picker.
const TIME_WORDS = ["time", "reminder time", "remind me", "الوقت", "وقت", "وقت التذكير", "موعد التذكير"];
// Hours offered in the picker (Dubai time).
const NUDGE_HOURS = [8, 10, 13, 16, 19, 21];
// One calm minute (breathing + a calm picture), then the reset.
const CALM_WORDS = ["calm", "relax", "breathe", "calm first", "هدوء", "استرخاء", "تنفس", "تنفّس", "لحظة هدوء"];
const DELETE_WORDS = ["delete my data", "delete", "احذف بياناتي", "احذف"];
// Payment links on request: pay during the trial, or find the links again later.
// (Bare "pay" stays a money task for the matcher: "pay the bill".)
const PLAN_WORDS = ["plans", "plan", "subscribe", "pricing", "price", "prices", "upgrade", "الاشتراك", "اشتراك", "اشترك", "الخطط", "الأسعار", "الاسعار", "السعر"];

module.exports = { M, WAIT_DAYS, spanParts, areaOf, movesFor, cueFor, tinyFor, timingFor, scriptFor, arMin, T, detectLang, isStart, CANCEL_WORDS, STOP_WORDS, HELP_WORDS, DELETE_WORDS, TIME_WORDS, NUDGE_HOURS, CALM_WORDS, PLAN_WORDS };
