// The Reset conversation on WhatsApp. Pure logic: all I/O goes through deps
// ({ db, wa }) so it can be tested without Meta, Stripe or Supabase.
const crypto = require("crypto");
const { M, WAIT_DAYS, areaOf, movesFor, cueFor, tinyFor, timingFor, scriptFor, T, detectLang, isStart, CANCEL_WORDS, STOP_WORDS, HELP_WORDS, DELETE_WORDS, TIME_WORDS, NUDGE_HOURS, CALM_WORDS, PLAN_WORDS } = require("./copy");

const TRIAL_DAYS = 7;
const DAY = 24 * 60 * 60 * 1000;
const DUBAI_OFFSET_H = 4; // UTC+4, no DST

const phoneHash = (phone) => crypto.createHash("sha256").update("trial:" + String(phone)).digest("hex");

const profileIdFor = (phone) =>
  "wa_" + crypto.createHash("sha256").update(String(phone)).digest("hex").slice(0, 20);

function payLinks(user) {
  const add = (url) => (url ? `${url}${url.includes("?") ? "&" : "?"}client_reference_id=${user.profile_id}` : "(link coming soon)");
  return { monthly: add(process.env.PAY_LINK_MONTHLY), yearly: add(process.env.PAY_LINK_YEARLY) };
}

const entitled = (user, now) =>
  user.sub_status === "active" || (user.trial_ends_at && now < new Date(user.trial_ends_at));

// Outreach links carry ?ref=<name>; the landing adds "[name]" to the prefilled first
// message so we know who brought each user. Letters, digits, - and _ only, max 24.
const parseRef = (text) => {
  const m = /\[([A-Za-z0-9_-]{1,24})\]/.exec(text || "");
  return m ? m[1].toLowerCase() : null;
};

// A Click-to-WhatsApp ad with no [ref] in its pre-filled text: "ad-" + the ad id's last
// 12 digits (fits the 24-character ref). The [ref] in the text wins when both exist.
const adRef = (adId) => {
  const d = String(adId || "").replace(/\D/g, "");
  return d ? `ad-${d.slice(-12)}` : null;
};

const dubaiHour = (iso) => new Date(new Date(iso).getTime() + DUBAI_OFFSET_H * 3600 * 1000).getUTCHours();
const dubaiDayKey = (d) => new Date(new Date(d).getTime() + DUBAI_OFFSET_H * 3600 * 1000).toISOString().slice(0, 10);

/**
 * Smart moments: the Dubai hour this user most often resets at, if it's a clear habit
 * (3+ resets, and the top hour holds at least 2 of the last 10). Otherwise null.
 */
function usualHour(entries) {
  const recent = entries.filter((e) => e.created_at).slice(0, 10);
  if (recent.length < 3) return null;
  const counts = {};
  recent.forEach((e) => {
    const h = dubaiHour(e.created_at);
    counts[h] = (counts[h] || 0) + 1;
  });
  const [h, n] = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  return n >= 2 ? Number(h) : null;
}

// The public site (calm minute page and calm pictures live there).
const siteUrl = () => (process.env.SITE_URL || "https://reset-cjii.vercel.app").replace(/\/+$/, "");
const CALM_PICS = 5; // public/calm-1.jpg … calm-5.jpg (nature scenes), rotated by day

/** "Calm first": a calm picture + 3 breaths, a link to the full minute, then the reset button. */
async function sendCalm(deps, user, now) {
  const t = T[user.lang];
  const page = `${siteUrl()}/?calm${user.lang === "ar" ? "&lang=ar" : ""}`;
  const pic = `${siteUrl()}/calm-${(Math.floor(now.getTime() / DAY) % CALM_PICS) + 1}.jpg`;
  try {
    if (!deps.wa.image) throw new Error("no image sender");
    await deps.wa.image(user.phone, pic, t.calm(page));
  } catch (e) {
    await deps.wa.text(user.phone, t.calm(page)); // the words matter more than the picture
  }
  return deps.wa.buttons(user.phone, t.calmReady, [{ id: "start", title: t.startButton }]);
}

const within24h = (user, now) => user.last_inbound_at && now - new Date(user.last_inbound_at) < DAY;

/** Up to 2 of the user's own answers used 2+ times that aren't already options (as in the app). */
function learned(past, defaults) {
  const counts = {};
  past.forEach((p) => {
    const v = (p || "").trim();
    if (v && !defaults.includes(v) && v.length <= 40) counts[v] = (counts[v] || 0) + 1;
  });
  return Object.entries(counts)
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([v]) => v);
}

const STEP = {
  // 1. what you avoid  2. how it feels (saved in entries.mind)  3. the pro move for that pair
  ask_avoid: { key: "avoid", field: "avoiding", next: "ask_feel" },
  ask_feel: { key: "feel", field: "mind", next: "ask_move" },
  ask_move: { key: "move", field: "move", next: null },
};
const PROMPT = { ask_avoid: "askAvoid", ask_feel: "askFeel", ask_move: "askMove" };

async function sendStep(deps, user, state) {
  const t = T[user.lang];
  const { key, field } = STEP[state];
  const defaults = key === "move" ? movesFor(user.lang, user.draft || {}) : key === "feel" ? M.feelings[user.lang] : M.tasks[user.lang];
  // Their own typed answers (2+ uses) come first; not for feelings, which stay a fixed, named set.
  const past = key === "feel" ? [] : (await deps.db.pastAnswers(user.profile_id)).map((e) => e[field]);
  // WhatsApp lists hold 10 rows: options + "Type my own", their own answers only in the room left.
  const room = Math.max(0, 9 - defaults.length);
  const rows = [...learned(past, defaults).slice(0, room), ...defaults].map((v) => ({ id: `opt:${v}`, title: v }));
  rows.push({ id: "type", title: t.typeOwn });
  // Typed what they avoid → echo their words back, so they know it landed.
  const typed = key === "feel" && user.draft && user.draft.avoiding && !M.tasks[user.lang].includes(user.draft.avoiding);
  const body = typed ? t.askFeelTyped(shorten(user.draft.avoiding)) : t[PROMPT[state]];
  await deps.wa.list(user.phone, body, t.listButton, rows);
}

const shorten = (s, n = 60) => (s.length > n ? `${s.slice(0, n - 1).trim()}…` : s);

/**
 * Type-or-tap: a message that names a thing they avoid ("call the bank", "تجديد الهوية")
 * skips the area list and goes straight to "how does it feel?". Greetings, the landing
 * prefill and anything we can't place still get the list.
 */
async function startFromText(deps, user, text) {
  const what = text.replace(/\[[A-Za-z0-9_-]{1,24}\]/, "").trim();
  if (!what || areaOf(M.tasks, what) < 0) return false;
  user = await deps.db.updateUser(user.phone, { state: "ask_feel", draft: { avoiding: what.slice(0, 120) } });
  await sendStep(deps, user, "ask_feel");
  return true;
}

async function startReset(deps, user) {
  user = await deps.db.updateUser(user.phone, { state: "ask_avoid", draft: {} });
  await sendStep(deps, user, "ask_avoid");
}

/** "In your free days: 6 resets, 4 moves kept." — shows what they'd be paying to keep. Empty if no resets. */
async function recapLine(deps, user) {
  try {
    const past = await deps.db.pastAnswers(user.profile_id);
    if (!past.length) return "";
    const waited = await waitedSpan(deps, user);
    return T[user.lang].recap(past.length, past.filter((e) => e.follow_up === "confirmed").length, waited || "");
  } catch (e) {
    return ""; // never block a payment message on stats
  }
}

/**
 * Proof of value: how much waiting they've cleared ("about 5 weeks"), from the optional
 * "how long had this been waiting?" tap. null if not migrated or nothing answered yet.
 */
async function waitedTotal(deps, user) {
  if (!deps.db.waitedDays) return null;
  const days = await deps.db.waitedDays(user.profile_id); // throws if 20261223_entries_waited.sql isn't run
  return days.reduce((a, b) => a + (Number(b) || 0), 0);
}
async function waitedSpan(deps, user) {
  try {
    const total = await waitedTotal(deps, user);
    return total ? T[user.lang].span(total) : null;
  } catch (e) {
    return null;
  }
}

/** After a kept move: one optional tap. Only if the column exists. */
async function askWaited(deps, user, entryId) {
  try {
    if ((await waitedTotal(deps, user)) === null) return false;
  } catch (e) {
    console.warn("wait question skipped (run 20261223_entries_waited.sql):", e.message);
    return false;
  }
  const t = T[user.lang];
  await deps.wa.buttons(user.phone, t.waitAsk, [
    { id: `wt:d:${entryId}`, title: t.waitDays },
    { id: `wt:w:${entryId}`, title: t.waitWeeks },
    { id: `wt:m:${entryId}`, title: t.waitMonths },
  ]);
  return true;
}

async function answerWaited(deps, user, code, entryId, now) {
  const last = (user.draft || {}).last || {};
  if (last.waitedEntry === entryId) return; // second tap: already counted
  try {
    await deps.db.updateEntry(entryId, { waited_days: WAIT_DAYS[code] });
  } catch (e) {
    console.warn("waited_days not saved:", e.message);
    return deps.wa.text(user.phone, T[user.lang].thanks);
  }
  await deps.db.updateUser(user.phone, { draft: { ...(user.draft || {}), last: { ...last, waitedEntry: entryId } } });
  const span = await waitedSpan(deps, user);
  await deps.wa.text(user.phone, span ? T[user.lang].waitNoted(span) : T[user.lang].thanks);
  // What used to follow a kept move straight away now follows this tap.
  if (!(await learnMoment(deps, user))) await maybeAskPmf(deps, user, now);
}

async function sendPaywall(deps, user, now, asked = false) {
  // At most once an hour, so a paused user isn't spammed. Someone who asks for the plans always gets them.
  if (!asked && user.paywall_sent_at && now - new Date(user.paywall_sent_at) < 60 * 60 * 1000) return;
  const { monthly, yearly } = payLinks(user);
  await deps.wa.text(user.phone, T[user.lang].paywall(monthly, yearly, await recapLine(deps, user)));
  await deps.db.updateUser(user.phone, { paywall_sent_at: now.toISOString() });
  await askNoPay(deps, user);
}

/*
 * Two one-tap questions, each asked once per user, so validation answers land in the
 * database instead of depending on someone chasing people on day 7.
 * Column null = migrated and not asked yet; undefined = not migrated -> never ask.
 * "asked" = sent, no answer yet. Never blocks the reset or the paywall.
 */
const PMF_ANSWERS = { very: "pmfVery", somewhat: "pmfSome", not: "pmfNot" };
const NOPAY_ANSWERS = { price: "nopayPrice", unused: "nopayUnused", not_useful: "nopayNotUseful" };

async function askOnce(deps, user, field, prefix, askKey, answers) {
  try {
    if (user[field] !== null) return false;
    const t = T[user.lang];
    await deps.db.updateUser(user.phone, { [field]: "asked" });
    await deps.wa.buttons(user.phone, t[askKey], Object.entries(answers).map(([id, k]) => ({ id: `${prefix}:${id}`, title: t[k] })));
    return true;
  } catch (e) {
    console.warn(`${field} question skipped (run 20261201_wa_answers.sql):`, e.message);
    return false;
  }
}

const askNoPay = (deps, user) =>
  user.sub_status === "active" ? false : askOnce(deps, user, "nopay", "np", "nopayAsk", NOPAY_ANSWERS);

/** Sean Ellis question: on trial day 5+, after 2+ resets, right after a kept move. */
async function maybeAskPmf(deps, user, now) {
  if (user.sub_status !== "trial" || !user.created_at || now - new Date(user.created_at) < 5 * DAY) return false;
  try {
    if ((await deps.db.pastAnswers(user.profile_id)).length < 2) return false;
  } catch (e) {
    return false;
  }
  return askOnce(deps, user, "pmf", "pmf", "pmfAsk", PMF_ANSWERS);
}

async function saveAnswer(deps, user, field, value) {
  try {
    await deps.db.updateUser(user.phone, { [field]: value });
  } catch (e) {
    console.warn(`${field} answer not saved:`, e.message);
  }
  return deps.wa.text(user.phone, T[user.lang].thanks);
}

/**
 * Send them off on a move: the coaching cue + timer with a "Done ✓" button (finish early),
 * then the copy-ready script if the move has one, and the check-in when the move's timer ends.
 */
async function startMove(deps, user, { move, avoiding, cue, entryId, now }) {
  const t = T[user.lang];
  const timing = timingFor(move);
  const script = scriptFor(move);
  await deps.db.updateUser(user.phone, {
    state: "idle",
    draft: { last: { move, avoiding, min: timing.min, entry: entryId || null } }, // so the check can name their move
    followup_due_at: new Date(now.getTime() + timing.min * 60 * 1000).toISOString(),
    followup_entry_id: entryId || null,
  });
  const body = t.go(move, cue, timing) + (script ? `\n\n${t.scriptHint}` : "");
  if (entryId) await deps.wa.buttons(user.phone, body, [{ id: `fu:confirmed:${entryId}`, title: t.doneNow }]);
  else await deps.wa.text(user.phone, body);
  if (script) await deps.wa.text(user.phone, script);
}

async function answerFollowup(deps, user, entryId, answer, now) {
  const last = (user.draft || {}).last || {};
  // A second tap on an old "Done" (early button, then the check-in) changes nothing.
  if (last.closed && last.entry === entryId) return;
  const kept = answer === "confirmed" ? "confirmed" : "slipped";
  await deps.db.updateEntry(entryId, { follow_up: kept, follow_up_at: now.toISOString() });
  await deps.db.updateUser(user.phone, { followup_due_at: null, followup_entry_id: null, draft: { last: { ...last, entry: entryId, closed: answer === "confirmed" } } });
  const t = T[user.lang];
  if (answer === "smaller") {
    // An even smaller move for this area, on its own short timer, same reset.
    await deps.wa.text(user.phone, t.smallerIntro);
    return startMove(deps, user, { move: tinyFor(user.lang, last.avoiding), avoiding: last.avoiding, cue: T[user.lang].blockerCue, entryId, now });
  }
  if (answer === "else") {
    await deps.db.updateUser(user.phone, { state: "ask_blocker" });
    const rows = M.blockers.map((b, i) => ({ id: `bl:${i}`, title: b.label[user.lang] }));
    return deps.wa.list(user.phone, t.askBlocker, t.listButton, rows);
  }
  if (answer === "confirmed") {
    const n = (await deps.db.pastAnswers(user.profile_id)).filter((e) => e.follow_up === "confirmed").length;
    await deps.wa.text(user.phone, t.doneReply(Math.max(n, 1)));
    // Ask how long it had waited; the reminder-hour and day-5 question come after that tap.
    if (entryId && (await askWaited(deps, user, entryId))) return;
  } else {
    await deps.wa.text(user.phone, t.slippedReply(tinyFor(user.lang, last.avoiding)));
  }
  // After the move, not during it: maybe move their reminder to their usual stuck hour,
  // and on trial day 5+ ask the one validation question (only after a kept move).
  const moved = await learnMoment(deps, user);
  if (answer === "confirmed" && !moved) await maybeAskPmf(deps, user, now);
}

/**
 * msg: { kind: "text" | "reply" | "voice" | "other", text?: string, id?: string }
 */
async function handleInbound(deps, { phone, name, msg, now = new Date() }) {
  const text = (msg.text || "").trim();
  const lower = text.toLowerCase();
  let user = await deps.db.getUser(phone);

  if (!user) {
    const profile_id = profileIdFor(phone);
    const hadTrial = deps.db.trialUsed ? await deps.db.trialUsed(phoneHash(phone)) : false;
    await deps.db.ensureProfile(profile_id, name);
    user = await deps.db.createUser({
      phone,
      profile_id,
      name: name || null,
      lang: detectLang(text),
      state: "idle",
      draft: {},
      sub_status: "trial",
      trial_ends_at: new Date(now.getTime() + (hadTrial ? 0 : TRIAL_DAYS) * DAY).toISOString(),
      last_inbound_at: now.toISOString(),
      nudge_hour: 9,
    });
    const ref = parseRef(text) || adRef(msg.adId);
    if (ref) {
      // Separate write: if the ref column isn't migrated yet, joining must still work.
      try {
        user = (await deps.db.updateUser(phone, { ref })) || user;
      } catch (e) {
        console.warn("ref not saved (run 20261125_wa_ref.sql):", e.message);
      }
    }
    if (hadTrial) {
      await deps.wa.text(phone, T[user.lang].welcomeBack);
      return sendPaywall(deps, user, now);
    }
    await deps.wa.text(phone, T[user.lang].welcome);
    if (msg.kind === "voice") await deps.wa.text(phone, T[user.lang].voice);
    if (msg.kind === "text" && (await startFromText(deps, user, text))) return;
    return startReset(deps, user);
  }

  user = await deps.db.updateUser(phone, { last_inbound_at: now.toISOString() });
  const t = () => T[user.lang];

  // Commands work in any state.
  if (["عربي", "العربية", "arabic"].includes(lower)) {
    user = await deps.db.updateUser(phone, { lang: "ar" });
    return deps.wa.text(phone, t().switched);
  }
  if (["english", "انجليزي", "إنجليزي", "الإنجليزية"].includes(lower)) {
    user = await deps.db.updateUser(phone, { lang: "en" });
    return deps.wa.text(phone, t().switched);
  }
  if (CANCEL_WORDS.includes(lower)) {
    const url = process.env.STRIPE_PORTAL_URL;
    return deps.wa.text(phone, url ? t().manage(url) : t().manageMissing);
  }
  if (HELP_WORDS.includes(lower)) return deps.wa.text(phone, t().help);
  if (DELETE_WORDS.includes(lower)) {
    return deps.wa.buttons(phone, t().deleteAsk, [
      { id: "del:yes", title: t().deleteYes },
      { id: "del:no", title: t().deleteNo },
    ]);
  }
  if (msg.kind === "reply" && msg.id === "del:no") return deps.wa.text(phone, t().deleteKept);
  if (msg.kind === "reply" && msg.id === "del:yes") {
    const copy = t();
    const paid = user.sub_status === "active" && process.env.STRIPE_PORTAL_URL;
    if (deps.db.markTrialUsed) await deps.db.markTrialUsed(phoneHash(phone));
    await deps.db.deleteUserData(phone, user.profile_id);
    return deps.wa.text(phone, paid ? copy.deletedPaid(process.env.STRIPE_PORTAL_URL) : copy.deleted);
  }
  if (TIME_WORDS.includes(lower)) {
    const rows = NUDGE_HOURS.map((h) => ({ id: `hr:${h}`, title: t().hour(h) }));
    rows.push({ id: "hr:off", title: t().timeOff });
    return deps.wa.list(phone, t().timeAsk, t().timeButton, rows);
  }
  if (msg.kind === "reply" && msg.id && msg.id.startsWith("hr:")) {
    const v = msg.id.slice(3);
    const h = Number(v);
    if (v === "off" || !Number.isInteger(h) || h < 0 || h > 23) {
      await deps.db.updateUser(phone, { nudge_hour: null });
      return deps.wa.text(phone, t().stopped);
    }
    user = await deps.db.updateUser(phone, { nudge_hour: h });
    try {
      await deps.db.updateUser(phone, { nudge_chosen: true }); // separate: column may not be migrated yet
    } catch (e) {
      console.warn("nudge_chosen not saved (run 20261127_wa_smart_moments.sql):", e.message);
    }
    return deps.wa.text(phone, t().timeSet(t().hour(h)));
  }
  if (STOP_WORDS.includes(lower)) {
    await deps.db.updateUser(phone, { nudge_hour: null });
    const url = process.env.STRIPE_PORTAL_URL;
    return deps.wa.text(phone, user.sub_status === "active" && url ? t().stoppedPaid(url) : t().stopped);
  }

  // One-tap answers to the two validation questions (work after the trial too).
  if (msg.kind === "reply" && msg.id && msg.id.startsWith("pmf:") && PMF_ANSWERS[msg.id.slice(4)]) {
    return saveAnswer(deps, user, "pmf", msg.id.slice(4));
  }
  if (msg.kind === "reply" && msg.id && msg.id.startsWith("np:") && NOPAY_ANSWERS[msg.id.slice(3)]) {
    return saveAnswer(deps, user, "nopay", msg.id.slice(3));
  }

  // "How long had this been waiting?" (d / w / m) after a kept move.
  if (msg.kind === "reply" && msg.id && /^wt:[dwm]:/.test(msg.id)) {
    const [, code, entryId] = msg.id.split(":");
    return answerWaited(deps, user, code, entryId, now);
  }

  // 5-minute follow-up answer (works even after the trial ends: it's the user's own data).
  if (msg.kind === "reply" && msg.id && msg.id.startsWith("fu:")) {
    const [, answer, entryId] = msg.id.split(":");
    return answerFollowup(deps, user, entryId, answer, now);
  }

  // "Something else is stopping me" → the reason they picked gets its own move.
  if (msg.kind === "reply" && msg.id && msg.id.startsWith("bl:")) {
    const b = M.blockers[Number(msg.id.slice(3))];
    const last = (user.draft || {}).last || {};
    if (b) return startMove(deps, user, { move: b.move[user.lang], avoiding: last.avoiding, cue: t().blockerCue, entryId: last.entry, now });
  }

  if (msg.kind === "voice") return deps.wa.text(phone, t().voice);

  // "See plans" tap on the trial-ending template, or "plans" / "اشتراك" typed any time.
  if ((msg.kind === "reply" && msg.id === "plans") || PLAN_WORDS.includes(lower)) {
    if (user.sub_status === "active") return deps.wa.text(phone, t().activated);
    if (entitled(user, now)) {
      const { monthly, yearly } = payLinks(user);
      return deps.wa.text(phone, t().plans(monthly, yearly, await recapLine(deps, user)));
    }
    return sendPaywall(deps, user, now, true);
  }

  if (!entitled(user, now)) return sendPaywall(deps, user, now);

  if (CALM_WORDS.includes(lower) || (msg.kind === "reply" && msg.id === "calm")) return sendCalm(deps, user, now);

  const step = STEP[user.state];
  if (!step && msg.kind === "text" && (await startFromText(deps, user, text))) return;
  if (!step || (msg.kind === "reply" && msg.id === "start") || (msg.kind === "text" && isStart(text))) return startReset(deps, user);

  if (msg.kind === "reply" && msg.id === "type") return deps.wa.text(phone, t().typeIt);

  const answer = msg.kind === "reply" && msg.id && msg.id.startsWith("opt:") ? msg.id.slice(4) : text;
  if (!answer) return sendStep(deps, user, user.state);

  const draft = { ...(user.draft || {}), [step.field]: answer.slice(0, 120) };

  if (step.next) {
    user = await deps.db.updateUser(phone, { state: step.next, draft });
    return sendStep(deps, user, step.next);
  }

  // Last tap: save the reset, send them off, schedule the check for when their timer ends.
  const base = { profile_id: user.profile_id, mind: draft.mind, avoiding: draft.avoiding, move: draft.move, status: "done", feedback: "" };
  base.created_at = now.toISOString();
  let entry;
  try {
    entry = await deps.db.insertEntry({ ...base, source: "whatsapp" });
  } catch (e) {
    entry = await deps.db.insertEntry(base); // older table without `source`
  }
  return startMove(deps, user, { move: draft.move, avoiding: draft.avoiding, cue: cueFor(user.lang, draft.mind), entryId: entry && entry.id ? String(entry.id) : null, now });
}

/**
 * Smart moments: move the daily reminder to the hour this user actually gets stuck.
 * Only if they haven't picked an hour themselves (nudge_chosen === false, i.e. migrated),
 * haven't turned reminders off, and the habit is clear. Never blocks the reset.
 */
async function learnMoment(deps, user) {
  try {
    if (user.nudge_chosen !== false || user.nudge_hour === null || user.nudge_hour === undefined) return false;
    const h = usualHour(await deps.db.pastAnswers(user.profile_id));
    if (h === null || h === user.nudge_hour) return false;
    await deps.db.updateUser(user.phone, { nudge_hour: h });
    await deps.wa.text(user.phone, T[user.lang].timeLearned(T[user.lang].hour(h)));
    return true;
  } catch (e) {
    console.warn("smart moment skipped:", e.message);
  }
  return false;
}

const MONTHS = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  ar: ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
};
/** "25 Nov" / "25 نوفمبر" in Dubai time — the {{1}} of the trial-ending template. */
function dubaiDay(iso, lang) {
  const d = new Date(new Date(iso).getTime() + DUBAI_OFFSET_H * 3600 * 1000);
  return `${d.getUTCDate()} ${MONTHS[lang === "ar" ? "ar" : "en"][d.getUTCMonth()]}`;
}

const dubaiDate = (now) => new Date(now.getTime() + DUBAI_OFFSET_H * 3600 * 1000);

// A trial reminder that failed is tried again after an hour, not every minute.
// Kept per warm server instance, like the duplicate-message check in api/whatsapp.js.
const TRIAL_RETRY_MS = 60 * 60 * 1000;
const trialFailedAt = new Map();

async function sendFollowup(deps, user) {
  const t = T[user.lang];
  await deps.db.updateUser(user.phone, { followup_due_at: null });
  if (!user.followup_entry_id) return false;
  const last = (user.draft || {}).last || {};
  await deps.wa.buttons(user.phone, t.followup(last.move, last.min), [
    { id: `fu:confirmed:${user.followup_entry_id}`, title: t.stillDone },
    { id: `fu:smaller:${user.followup_entry_id}`, title: t.smaller },
    { id: `fu:else:${user.followup_entry_id}`, title: t.somethingElse },
  ]);
  return true;
}

/** One reminder the day before the trial ends. */
async function sendTrialReminder(deps, user, now) {
  const left = user.trial_ends_at ? new Date(user.trial_ends_at) - now : -1;
  if (user.sub_status !== "trial" || user.trial_reminded || left <= 0 || left > DAY) return false;
  const failed = trialFailedAt.get(user.phone);
  if (failed && now - failed < TRIAL_RETRY_MS) return false;
  try {
    if (within24h(user, now)) {
      await deps.wa.text(user.phone, T[user.lang].trialEnding(payLinks(user).monthly, await recapLine(deps, user)));
    } else if (process.env.WHATSAPP_TRIAL_TEMPLATE) {
      // No links in the template (keeps it utility); the "See plans" tap opens a free 24h window.
      await deps.wa.template(user.phone, process.env.WHATSAPP_TRIAL_TEMPLATE, user.lang, {
        body: [dubaiDay(user.trial_ends_at, user.lang)],
        buttons: ["plans"],
      });
    } else {
      return false; // try again next minute, e.g. once they message us
    }
  } catch (e) {
    trialFailedAt.set(user.phone, now);
    throw e;
  }
  trialFailedAt.delete(user.phone);
  await deps.db.updateUser(user.phone, { trial_reminded: true });
  return true;
}

// Weekly receipt: Friday (end of the UAE work week), in the daily reminder's slot.
const RECEIPT_DAY = 5;

/**
 * What they finished in the last 7 days: { kept, waited } or null if nothing was kept.
 * waited = "about 3 weeks" from this week's "how long had it waited?" taps, or null.
 * Never throws: a stats error means a normal reminder instead.
 */
async function weekReceipt(deps, user, now) {
  try {
    const since = now.getTime() - 7 * DAY;
    const week = (await deps.db.pastAnswers(user.profile_id)).filter((e) => e.created_at && new Date(e.created_at).getTime() >= since);
    const kept = week.filter((e) => e.follow_up === "confirmed").length;
    if (!kept) return null;
    let waited = null;
    try {
      if (deps.db.waitedDays) {
        const total = (await deps.db.waitedDays(user.profile_id, new Date(since).toISOString())).reduce((a, b) => a + (Number(b) || 0), 0);
        if (total) waited = T[user.lang].span(total);
      }
    } catch (e) {
      // waited_days not migrated: receipt without the waiting line
    }
    return { kept, waited };
  } catch (e) {
    console.warn("weekly receipt skipped:", e.message);
    return null;
  }
}

/** Daily nudge at the user's hour (Dubai time), once a day, only while they have access. */
async function sendNudge(deps, user, now) {
  const local = dubaiDate(now);
  const today = local.toISOString().slice(0, 10);
  if (user.nudge_hour === null || user.nudge_hour === undefined || local.getUTCHours() !== user.nudge_hour) return false;
  if (user.last_nudge_on === today || !entitled(user, now)) return false;
  // They already came by today: no reminder needed (and no template cost).
  const cameBy = user.last_inbound_at && dubaiDayKey(user.last_inbound_at) === today;
  const open = within24h(user, now);
  if (!cameBy && !open && !process.env.WHATSAPP_NUDGE_TEMPLATE) return false;
  // Marked before sending: a failed or slow send skips today instead of repeating every minute.
  await deps.db.updateUser(user.phone, { last_nudge_on: today });
  const t = T[user.lang];
  const week = local.getUTCDay() === RECEIPT_DAY ? await weekReceipt(deps, user, now) : null;
  // Came by today: no reminder needed, but Friday's receipt still goes (the window is open, so it's free).
  if (cameBy && !week) return false;
  if (week && (open || process.env.WHATSAPP_RECEIPT_TEMPLATE)) {
    // Friday: the week's receipt takes the reminder's place (one message, not two).
    if (open) {
      await deps.wa.buttons(user.phone, t.weekly(week.kept, week.waited), [
        { id: "start", title: t.startButton },
        { id: "calm", title: t.calmButton },
      ]);
    } else {
      await deps.wa.template(user.phone, process.env.WHATSAPP_RECEIPT_TEMPLATE, user.lang, {
        body: [String(week.kept), week.waited || t.notRecorded],
        buttons: ["start"],
      });
    }
    return true;
  }
  if (open) {
    await deps.wa.buttons(user.phone, t.nudge, [
      { id: "start", title: t.startButton },
      { id: "calm", title: t.calmButton },
    ]);
  } else {
    await deps.wa.template(user.phone, process.env.WHATSAPP_NUDGE_TEMPLATE, user.lang, { buttons: ["start"] });
  }
  return true;
}

/**
 * Runs every minute: 5-minute follow-ups, trial-ending reminder, daily nudge at the user's hour.
 * Each send stands alone: a number that blocked us or a rejected template never stops the others.
 */
async function tick(deps, now = new Date()) {
  const sent = { followups: 0, trialReminders: 0, nudges: 0, failed: 0 };
  const attempt = async (key, send) => {
    try {
      if (await send()) sent[key]++;
    } catch (e) {
      sent.failed++;
      console.error(`tick ${key} failed`, e.message);
    }
  };
  for (const user of await deps.db.dueFollowups(now.toISOString())) {
    await attempt("followups", () => sendFollowup(deps, user));
  }
  for (const user of await deps.db.allUsers()) {
    await attempt("trialReminders", () => sendTrialReminder(deps, user, now));
    await attempt("nudges", () => sendNudge(deps, user, now));
  }
  return sent;
}

/** Stripe → subscription status. Returns what changed (for logs/tests). */
async function applyStripeEvent(deps, event) {
  const o = event.data && event.data.object;
  if (!o) return "ignored";

  if (event.type === "checkout.session.completed") {
    if (!o.client_reference_id) return "no-reference";
    const user = await deps.db.getUserByProfile(o.client_reference_id);
    if (!user) return "unknown-user";
    // Stripe retries deliveries: don't send "You're in" twice for the same subscription.
    if (user.sub_status === "active" && o.subscription && user.stripe_subscription_id === o.subscription) return "unchanged";
    await deps.db.updateUser(user.phone, {
      sub_status: "active",
      stripe_customer_id: o.customer || null,
      stripe_subscription_id: o.subscription || null,
    });
    await deps.wa.text(user.phone, T[user.lang].activated).catch(() => {}); // outside 24h: skip, access is still on
    return "activated";
  }

  if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const user = await deps.db.getUserBySubscription(o.id);
    if (!user) return "unknown-subscription";
    const live = event.type === "customer.subscription.updated" && ["active", "trialing", "past_due"].includes(o.status);
    const status = live ? "active" : "canceled";
    if (status === user.sub_status) return "unchanged";
    await deps.db.updateUser(user.phone, { sub_status: status });
    if (status === "canceled") await deps.wa.text(user.phone, T[user.lang].ended).catch(() => {});
    return status;
  }
  return "ignored";
}

module.exports = { weekReceipt, sendCalm, usualHour, parseRef, adRef, handleInbound, tick, applyStripeEvent, profileIdFor, phoneHash, entitled, learned, dubaiDay, TRIAL_DAYS };
