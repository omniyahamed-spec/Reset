// Type-or-tap: when someone types what they avoid ("call the bank about the card")
// instead of tapping an area, find the area and the feeling from plain keywords.
// No AI model: Meta bans general-purpose AI chatbots on the WhatsApp Business Platform,
// and a fixed word list is predictable, testable and free.
//
// Index order must match moves.json: tasks = Money, A work task, A message or email,
// A call, A decision, Health & body, Home & admin, Family & people, Rest;
// feelings = Overwhelmed, Anxious, Unsure, Bored, Tired, Want it perfect.
//
// A word ending in * matches as a prefix (pay* → paying, payment); otherwise the whole
// word must match. PHRASES (several words) match anywhere. Arabic words also match after
// the attached prefixes و ف ب ل ال (والبنك → بنك). The earliest keyword in the text wins,
// because the verb usually comes first: "email the bank" = a message, "pay the bank" = money.

const AREA_WORDS = [
  /* 0 Money */ {
    en: "pay* bill* invoice* tax taxes vat bank* loan* rent budget* money debt* fines insurance expense* refund* salary transfer*",
    ar: "فاتور* دفع* ادفع* سداد* اسدد* ضريب* بنك* قرض* ايجار* ميزاني* مال المال فلوس راتب* مخالف* تامين* مصروف* تحويل* بطاق*",
  },
  /* 1 A work task */ {
    en: "report* presentation* slides deck project* deadline* proposal* meeting* boss manager* client* work task* review* code coding study* assignment* thesis essay* homework exam* cv resume plan* strategy kpi* draft*",
    ar: "تقرير* عرض* مشروع* مشاريع* اجتماع* مدير* عميل* عملاء عمل* العمل اعمال* مهم* مهام* دراس* بحث* واجب* امتحان* خطه خطط* سيره استراتيجي*",
  },
  /* 2 A message or email */ {
    en: "email* e-mail* mail* message* messaging text texting reply* respond* answer* whatsapp dm inbox follow-up",
    ar: "بريد* ايميل* رسال* راسل* ارد الرد رد واتساب",
  },
  /* 3 A call */ {
    en: "call* phone ring dial*",
    ar: "اتصل* اتصال* مكالم* هاتف* اكلم* اتكلم*",
  },
  /* 4 A decision */ {
    en: "decide* decision* choose choosing choice* pick whether",
    ar: "قرار* اقرر* احسم* اختار* اختيار*",
  },
  /* 5 Health & body */ {
    en: "doctor* dentist* gym workout* exercis* run running diet* health* clinic* checkup check-up medic* weight walk walking",
    ar: "طبيب* دكتور* اسنان* النادي نادي رياض* تمرين* تمارين* حمي* صحه صحتي عياد* فحص* دواء* مشي* وزن*",
  },
  /* 6 Home & admin */ {
    en: "form forms visa* renew* paperwork document* laundry clean* tidy* dishes apartment flat car registration admin passport* licen* declutter* fix* repair* errand*",
    ar: "استمار* نموذج* تاشير* هوي* تجديد* جواز* معامل* اوراق* غسيل* تنظيف* ترتيب* سيار* رخص* اصلاح* اغراض*",
  },
  /* 7 Family & people */ {
    en: "mom mum mother dad father parent* brother* sister* friend* family wife husband kid* son daughter* partner relative* cousin* aunt uncle grandma grandpa",
    ar: "امي ابي والد* اخي اختي اخوتي صديق* اصدقاء* عائل* اسرت* زوج* اطفال* ابن* بنتي اقارب* جدت* جدي",
  },
  /* 8 Rest */ {
    en: "rest resting break relax* sleep* holiday* vacation* nap* scroll* unwind*",
    ar: "راح* استرخ* اجاز* نوم* انام* استراح*",
  },
];

const FEEL_WORDS = [
  /* 0 Overwhelmed */ {
    en: "overwhelm* swamped drowning stress* busy pressure* buried",
    ar: "مثقل* ضغط* مضغوط* كثير* زحم* مزدحم*",
  },
  /* 1 Anxious */ {
    en: "anxi* nervous scared afraid fear* worr* panic* dread* uneasy",
    ar: "قلق* خوف* خائف* متوتر* توتر* رهب* خشي*",
  },
  /* 2 Unsure */ {
    en: "unsure confus* stuck lost doubt* unclear",
    ar: "متردد* تردد* حائر* محتار* حير* شك اشك*",
  },
  /* 3 Bored */ {
    en: "bored boring boredom dull meh tedious uninspir* unmotivat*",
    ar: "ملل* ممل* زهق*",
  },
  /* 4 Tired */ {
    en: "tired exhaust* drained sleepy fatigue* burn*",
    ar: "متعب* تعب* مرهق* ارهاق* نعس* منهك* طاق*",
  },
  /* 5 Want it perfect */ {
    en: "perfect* flawless",
    ar: "مثالي* مثالية كامل* اتقان* متقن*",
  },
];

// Arabic: drop tashkeel and tatweel, unify alef/hamza forms, ta marbuta and alef maqsura.
const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/’/g, "'");

const compile = (groups) => groups.map((g) => `${g.en} ${g.ar}`.split(" ").filter(Boolean).map(norm));
const AREA_KW = compile(AREA_WORDS);
const FEEL_KW = compile(FEEL_WORDS);
// Phrases: [text, group index]; they compete on position with single words.
const PHRASES = {
  area: [
    ["credit card", 0], ["follow up", 2], ["write to", 2], ["get back to", 2], ["should i", 4], ["which one", 4],
    ["emirates id", 6], ["day off", 8],
  ],
  feel: [
    ["too much", 0], ["not sure", 2], ["don't know", 2], ["dont know", 2], ["لا اعرف", 2], ["لا ادري", 2],
    ["مش عارف", 2], ["no energy", 4], ["low energy", 4], ["not good enough", 5], ["not ready", 5],
  ],
};

const AR_PREFIXES = ["وال", "بال", "فال", "كال", "لل", "ال", "و", "ف", "ب", "ل"];
function variants(tok) {
  const out = [tok];
  for (const p of AR_PREFIXES) {
    if (tok.startsWith(p) && tok.length - p.length >= 2) out.push(tok.slice(p.length));
  }
  return out;
}

function hit(tok, kw) {
  if (kw.endsWith("*")) {
    const stem = kw.slice(0, -1);
    return variants(tok).some((v) => v.startsWith(stem));
  }
  return variants(tok).some((v) => v === kw);
}

/** Index of the best group for this text, or -1. Earliest keyword wins. */
function best(text, kwGroups, phrases) {
  const s = norm(text);
  if (!s.trim()) return -1;
  let found = -1;
  let at = Infinity;
  for (const [ph, gi] of phrases) {
    const i = s.indexOf(norm(ph));
    if (i >= 0 && i < at) { at = i; found = gi; }
  }
  const re = /[a-z؀-ۿ'-]+/g;
  let m;
  while ((m = re.exec(s)) && m.index < at) {
    for (let gi = 0; gi < kwGroups.length; gi++) {
      if (kwGroups[gi].some((kw) => hit(m[0], kw))) { found = gi; at = m.index; break; }
    }
  }
  return found;
}

/** Area index (0–8) for a typed or tapped answer, or -1. Tapped titles match exactly first. */
function areaOf(tasks, text) {
  for (const lang of Object.keys(tasks)) {
    const i = tasks[lang].indexOf(text);
    if (i >= 0) return i;
  }
  return best(text, AREA_KW, PHRASES.area);
}

/** Feeling index (0–5) for a typed or tapped answer, or -1. */
function feelingOf(feelings, text) {
  for (const lang of Object.keys(feelings)) {
    const i = feelings[lang].indexOf(text);
    if (i >= 0) return i;
  }
  return best(text, FEEL_KW, PHRASES.feel);
}

module.exports = { areaOf, feelingOf, norm };
