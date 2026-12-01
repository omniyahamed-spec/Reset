// WhatsApp flow tests with an in-memory database and a recording sender.
// Run: node tests/whatsapp.test.js   (no Meta, Stripe or Supabase needed)
const assert = require("assert");
const { Readable } = require("stream");
const crypto = require("crypto");
const { handleInbound, tick, applyStripeEvent, dubaiDay, usualHour, TRIAL_DAYS } = require("../api/_lib/flow");
const { normalize, processBody, firstTime, SNAG } = require("../api/whatsapp");
const { rawBody, metaSignatureOk, stripeSignatureOk } = require("../api/_lib/http");

function memDb() {
  const users = new Map();
  const entries = [];
  const trials = new Set();
  let nextId = 1;
  return {
    users,
    entries,
    async getUser(phone) { return users.get(phone) || null; },
    async getUserByProfile(id) { return [...users.values()].find((u) => u.profile_id === id) || null; },
    async getUserBySubscription(id) { return [...users.values()].find((u) => u.stripe_subscription_id === id) || null; },
    async createUser(u) { users.set(u.phone, { ...u }); return users.get(u.phone); },
    async updateUser(phone, patch) { const u = { ...users.get(phone), ...patch }; users.set(phone, u); return u; },
    async ensureProfile() {},
    async insertEntry(e) { const row = { id: nextId++, ...e }; entries.push(row); return row; },
    async updateEntry(id, patch) { Object.assign(entries.find((e) => String(e.id) === String(id)), patch); },
    async pastAnswers(pid) { return entries.filter((e) => e.profile_id === pid); },
    async dueFollowups(iso) { return [...users.values()].filter((u) => u.followup_due_at && u.followup_due_at <= iso); },
    async allUsers() { return [...users.values()]; },
    async deleteUserData(phone, pid) {
      for (let i = entries.length - 1; i >= 0; i--) if (entries[i].profile_id === pid) entries.splice(i, 1);
      users.delete(phone);
    },
    async trialUsed(h) { return trials.has(h); },
    async markTrialUsed(h) { trials.add(h); },
  };
}

function recorder() {
  const sent = [];
  const push = (type) => async (to, ...args) => { sent.push({ type, to, args }); return {}; };
  return { sent, text: push("text"), list: push("list"), buttons: push("buttons"), template: push("template"), image: push("image") };
}

const PHONE = "971500000001";
const t0 = new Date("2026-11-23T05:00:00Z"); // 09:00 Dubai
const tap = (id) => ({ kind: "reply", id });
const text = (s) => ({ kind: "text", text: s });

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test("new user gets welcome + first question, on a 7-day trial", async () => {
  const db = memDb(), wa = recorder();
  await handleInbound({ db, wa }, { phone: PHONE, name: "Sara", msg: text("hi"), now: t0 });
  const u = db.users.get(PHONE);
  assert.equal(u.sub_status, "trial");
  assert.equal(new Date(u.trial_ends_at) - t0, TRIAL_DAYS * 864e5);
  assert.equal(wa.sent[0].type, "text");
  assert.equal(wa.sent[1].type, "list");
  assert.equal(u.state, "ask_avoid");
});

test("Arabic first message -> Arabic", async () => {
  const db = memDb(), wa = recorder();
  await handleInbound({ db, wa }, { phone: PHONE, msg: text("مرحبا"), now: t0 });
  assert.equal(db.users.get(PHONE).lang, "ar");
});

test("landing prefill texts: Arabic page -> Arabic bot, English page -> English bot, and the prefill is not saved as an answer", async () => {
  // Must match FIRST_MSG in src/Landing.tsx.
  for (const [first, lang] of [["ابدأ Reset", "ar"], ["Reset", "en"]]) {
    const db = memDb(), wa = recorder();
    await handleInbound({ db, wa }, { phone: PHONE, msg: text(first), now: t0 });
    const u = db.users.get(PHONE);
    assert.equal(u.lang, lang);
    assert.equal(u.state, "ask_avoid");
    assert.equal(db.entries.length, 0);
  }
});

test("?ref attribution: [name] in the first message is saved, not treated as an answer; missing column doesn't block joining", async () => {
  const { parseRef } = require("../api/_lib/flow");
  assert.equal(parseRef("Reset [Sara_1]"), "sara_1");
  assert.equal(parseRef("Reset"), null);
  assert.equal(parseRef("Reset [bad name!]"), null);
  // Must match refSuffix in src/Landing.tsx.
  for (const [first, lang] of [["ابدأ Reset [sara]", "ar"], ["Reset [sara]", "en"]]) {
    const db = memDb(), wa = recorder();
    await handleInbound({ db, wa }, { phone: PHONE, msg: text(first), now: t0 });
    const u = db.users.get(PHONE);
    assert.equal(u.ref, "sara");
    assert.equal(u.lang, lang);
    assert.equal(u.state, "ask_avoid");
    assert.equal(db.entries.length, 0);
  }
  const db = memDb(), wa = recorder();
  const update = db.updateUser;
  db.updateUser = async (phone, patch) => { if ("ref" in patch) throw new Error("column ref does not exist"); return update(phone, patch); };
  const warn = console.warn; console.warn = () => {};
  await handleInbound({ db, wa }, { phone: PHONE, msg: text("Reset [sara]"), now: t0 });
  console.warn = warn;
  assert.equal(db.users.get(PHONE).state, "ask_avoid");
  assert.equal(wa.sent[1].type, "list");
});

test("formal Arabic commands work: إيقاف التذكير, العربية", async () => {
  const db = memDb(), wa = recorder();
  await handleInbound({ db, wa }, { phone: PHONE, msg: text("hi"), now: t0 });
  await handleInbound({ db, wa }, { phone: PHONE, msg: text("العربية"), now: t0 });
  assert.equal(db.users.get(PHONE).lang, "ar");
  await handleInbound({ db, wa }, { phone: PHONE, msg: text("إيقاف التذكير"), now: t0 });
  assert.equal(db.users.get(PHONE).nudge_hour, null);
});

test("three taps save a whatsapp entry and schedule the 5-minute check", async () => {
  const db = memDb(), wa = recorder();
  const d = { db, wa };
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: t0 });
  await handleInbound(d, { phone: PHONE, msg: tap("opt:A message"), now: t0 });
  await handleInbound(d, { phone: PHONE, msg: tap("opt:Anxious"), now: t0 });
  await handleInbound(d, { phone: PHONE, msg: tap("opt:1 breath, write line 1"), now: t0 });
  assert.equal(db.entries.length, 1);
  assert.deepEqual(
    { mind: db.entries[0].mind, avoiding: db.entries[0].avoiding, move: db.entries[0].move, source: db.entries[0].source },
    { mind: "Anxious", avoiding: "A message", move: "1 breath, write line 1", source: "whatsapp" }
  );
  assert.ok(db.users.get(PHONE).followup_due_at);

  const later = new Date(t0.getTime() + 5 * 60e3);
  const out = await tick(d, later);
  assert.equal(out.followups, 1);
  const btn = wa.sent.find((m) => m.type === "buttons" && m.args[1][0].id.startsWith("fu:"));
  assert.ok(btn, "follow-up buttons sent");
  await handleInbound(d, { phone: PHONE, msg: tap(btn.args[1][0].id), now: later });
  assert.equal(db.entries[0].follow_up, "confirmed");
});

test("after the trial: paywall with links carrying the profile id, at most once an hour", async () => {
  process.env.PAY_LINK_MONTHLY = "https://buy.stripe.com/m";
  const db = memDb(), wa = recorder();
  const d = { db, wa };
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: t0 });
  const after = new Date(t0.getTime() + 8 * 864e5);
  const n = wa.sent.length;
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: after });
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: after });
  assert.equal(wa.sent.length, n + 1);
  assert.ok(wa.sent[n].args[0].includes("client_reference_id=" + db.users.get(PHONE).profile_id));
});

test("Stripe checkout unlocks, subscription deleted locks", async () => {
  const db = memDb(), wa = recorder();
  const d = { db, wa };
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: t0 });
  const pid = db.users.get(PHONE).profile_id;
  assert.equal(await applyStripeEvent(d, { type: "checkout.session.completed", data: { object: { client_reference_id: pid, customer: "cus_1", subscription: "sub_1" } } }), "activated");
  assert.equal(db.users.get(PHONE).sub_status, "active");
  assert.equal(await applyStripeEvent(d, { type: "customer.subscription.deleted", data: { object: { id: "sub_1", status: "canceled" } } }), "canceled");
});

test("delete my data: confirm erases everything; re-joining gets no second trial", async () => {
  const db = memDb(), wa = recorder();
  const d = { db, wa };
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: t0 });
  await handleInbound(d, { phone: PHONE, msg: tap("opt:Work"), now: t0 });
  await handleInbound(d, { phone: PHONE, msg: tap("opt:A call"), now: t0 });
  await handleInbound(d, { phone: PHONE, msg: tap("opt:Make the call"), now: t0 });
  await handleInbound(d, { phone: PHONE, msg: text("delete my data"), now: t0 });
  assert.equal(wa.sent[wa.sent.length - 1].type, "buttons");
  await handleInbound(d, { phone: PHONE, msg: tap("del:yes"), now: t0 });
  assert.equal(db.users.size, 0);
  assert.equal(db.entries.length, 0);

  await handleInbound(d, { phone: PHONE, msg: text("hi again"), now: t0 });
  const u = db.users.get(PHONE);
  assert.ok(new Date(u.trial_ends_at) <= t0, "no second free trial");
});

test("morning nudge only inside the 24h window (no template configured)", async () => {
  delete process.env.WHATSAPP_NUDGE_TEMPLATE;
  const db = memDb(), wa = recorder();
  const d = { db, wa };
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: new Date("2026-11-22T10:00:00Z") });
  assert.equal((await tick(d, t0)).nudges, 1); // 09:00 Dubai next day, inside 24h
  assert.equal((await tick(d, t0)).nudges, 0); // once a day
  assert.equal((await tick(d, new Date("2026-11-25T05:00:00Z"))).nudges, 0); // window closed
});

test("outside 24h: nudge + trial templates carry button payloads; their taps work", async () => {
  process.env.WHATSAPP_NUDGE_TEMPLATE = "reset_daily_reminder";
  process.env.WHATSAPP_TRIAL_TEMPLATE = "reset_trial_ending";
  process.env.PAY_LINK_MONTHLY = "https://buy.stripe.com/m";
  process.env.PAY_LINK_YEARLY = "https://buy.stripe.com/y";
  const db = memDb(), wa = recorder();
  const d = { db, wa };
  const start = new Date("2026-11-20T06:00:00Z"); // trial ends 27 Nov 10:00 Dubai
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: start });

  const nudgeAt = new Date("2026-11-23T05:00:00Z"); // 09:00 Dubai, 3 days of silence
  assert.equal((await tick(d, nudgeAt)).nudges, 1);
  const nudge = wa.sent[wa.sent.length - 1];
  assert.equal(nudge.type, "template");
  assert.deepEqual(nudge.args.slice(0, 3), ["reset_daily_reminder", "en", { buttons: ["start"] }]);

  // Tap on the template button arrives as a Meta "button" message.
  const tapStart = normalize({ type: "button", button: { payload: "start", text: "Reset now" } });
  await handleInbound(d, { phone: PHONE, msg: tapStart, now: nudgeAt });
  assert.equal(db.users.get(PHONE).state, "ask_avoid");

  const dayBefore = new Date("2026-11-26T12:00:00Z"); // 22h before the end, window closed
  assert.equal((await tick(d, dayBefore)).trialReminders, 1);
  const tr = wa.sent.find((m) => m.type === "template" && m.args[0] === "reset_trial_ending");
  assert.deepEqual(tr.args[2], { body: ["27 Nov"], buttons: ["plans"] });
  assert.equal((await tick(d, dayBefore)).trialReminders, 0, "only once");

  await handleInbound(d, { phone: PHONE, msg: tap("plans"), now: dayBefore });
  const reply = wa.sent[wa.sent.length - 1];
  assert.ok(reply.args[0].includes("https://buy.stripe.com/y?client_reference_id="), "plans reply has both links");
});

test("trial reminder is not marked sent when it couldn't be delivered", async () => {
  delete process.env.WHATSAPP_TRIAL_TEMPLATE;
  const db = memDb(), wa = recorder();
  const d = { db, wa };
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: new Date("2026-11-20T06:00:00Z") });
  const dayBefore = new Date("2026-11-26T12:00:00Z");
  assert.equal((await tick(d, dayBefore)).trialReminders, 0);
  assert.ok(!db.users.get(PHONE).trial_reminded);
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: dayBefore }); // they write -> window opens
  assert.equal((await tick(d, dayBefore)).trialReminders, 1);
});

test("dubaiDay formats the template date in both languages", async () => {
  assert.equal(dubaiDay("2026-11-30T21:00:00Z", "en"), "1 Dec"); // already 1 Dec in Dubai
  assert.equal(dubaiDay("2026-11-27T06:00:00Z", "ar"), "27 نوفمبر");
});

test("rawBody reads the stream before req.body; signatures check out", async () => {
  const body = JSON.stringify({ a: 1 });
  const req = Readable.from([Buffer.from(body)]);
  Object.defineProperty(req, "body", { get() { throw new Error("body getter touched"); } });
  assert.equal(await rawBody(req), body);

  const sig = "sha256=" + crypto.createHmac("sha256", "s").update(body).digest("hex");
  assert.ok(metaSignatureOk(body, sig, "s"));
  assert.ok(!metaSignatureOk(body, "sha256=bad", "s"));
  const ts = Math.floor(Date.now() / 1000);
  const v1 = crypto.createHmac("sha256", "w").update(`${ts}.${body}`).digest("hex");
  assert.ok(stripeSignatureOk(body, `t=${ts},v1=${v1}`, "w"));
});

const { runStatus, renderHtml } = require("../api/_lib/status");

test("status: nothing set -> not ready, first fix names the Vercel step, no network", async () => {
  const r = await runStatus({}, { fetch: () => { throw new Error("no network"); }, rest: () => { throw new Error("no db"); } }, false);
  assert.equal(r.ready_for_real_users, false);
  assert.match(r.next_step, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.ok(renderHtml(r).includes("Not ready yet"));
});

test("status: fully set up -> ready, funnel counts, never leaks secrets or phone numbers", async () => {
  const now = new Date("2026-11-30T10:00:00Z");
  const env = {
    SUPABASE_SERVICE_ROLE_KEY: "srk-ZZLEAK", CRON_SECRET: "c", WHATSAPP_TOKEN: "tok-ZZLEAK", WHATSAPP_PHONE_NUMBER_ID: "123",
    WHATSAPP_VERIFY_TOKEN: "v", WHATSAPP_APP_SECRET: "a", REACT_APP_WHATSAPP_NUMBER: "971500000009",
    PAY_LINK_MONTHLY: "https://buy.stripe.com/abc", PAY_LINK_YEARLY: "https://buy.stripe.com/def",
    STRIPE_WEBHOOK_SECRET: "whsec_x", STRIPE_PORTAL_URL: "https://billing.stripe.com/p/login/x",
    WHATSAPP_NUDGE_TEMPLATE: "reset_daily_reminder", WHATSAPP_TRIAL_TEMPLATE: "reset_trial_ending", WHATSAPP_BUSINESS_ACCOUNT_ID: "999",
  };
  const users = [
    { phone: "971500000001", ref: "sara", sub_status: "trial", lang: "ar", created_at: "2026-11-28T00:00:00Z", last_inbound_at: "2026-11-29T00:00:00Z", trial_ends_at: "2026-12-05T00:00:00Z" },
    { phone: "971500000002", ref: "sara", sub_status: "active", lang: "en", created_at: "2026-11-20T00:00:00Z", last_inbound_at: "2026-11-30T09:00:00Z" },
    { phone: "971500000003", sub_status: "trial", lang: "en", created_at: "2026-11-10T00:00:00Z", trial_ends_at: "2026-11-17T00:00:00Z" },
  ];
  const rest = async (path) => {
    if (path.startsWith("wa_users")) return users;
    if (path.startsWith("entries")) return [{ follow_up: "confirmed" }, { follow_up: "slipped" }, { follow_up: null }];
    return [];
  };
  const tpl = ["reset_daily_reminder", "reset_trial_ending"].flatMap((name) => ["en", "ar"].map((language) => ({ name, language, status: "APPROVED", category: "UTILITY" })));
  const fetchFn = async (url) => ({
    ok: true,
    json: async () =>
      url.includes("message_templates") ? { data: tpl }
      : url.includes("subscribed_apps") ? { data: [{ id: "app" }] }
      : { display_phone_number: "+971 50 000 0009", verified_name: "Reset", quality_rating: "GREEN", name_status: "APPROVED" },
  });
  const r = await runStatus(env, { fetch: fetchFn, rest, now }, true);
  assert.equal(r.ready_for_real_users, true, JSON.stringify(r.checks.filter((c) => !c.ok)));
  assert.equal(r.funnel.whatsapp_users, 3);
  assert.equal(r.funnel.in_trial, 1);
  assert.equal(r.funnel.trial_ended_unpaid, 1);
  assert.equal(r.funnel.paying, 1);
  assert.equal(r.funnel.mrr_aed_if_all_monthly, 29);
  assert.equal(r.funnel.moved_after_reset, 1);
  assert.equal(r.funnel.by_ref, "sara: 2 joined, 1 paying · (direct): 1 joined, 0 paying");
  const out = JSON.stringify(r) + renderHtml(r);
  for (const leak of ["ZZLEAK", "971500000001", "whsec_x"]) assert.ok(!out.includes(leak), `leaked ${leak}`);
});

test("status: catches the common setup mistakes", async () => {
  const now = new Date("2026-11-30T10:00:00Z");
  const env = {
    SUPABASE_SERVICE_ROLE_KEY: "k", WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "1", REACT_APP_WHATSAPP_NUMBER: "+971 50",
    PAY_LINK_MONTHLY: "https://buy.stripe.com/test_abc", STRIPE_WEBHOOK_SECRET: "sk_live_wrong",
  };
  const rest = async (path) => {
    if (path.startsWith("wa_users")) return [{ sub_status: "trial", created_at: now.toISOString(), followup_due_at: "2026-11-30T09:00:00Z" }];
    if (path.startsWith("wa_trial_used")) throw new Error("relation does not exist");
    return [];
  };
  const fetchFn = async () => ({ ok: false, status: 401, json: async () => ({ error: { message: "Session has expired" } }) });
  const r = await runStatus(env, { fetch: fetchFn, rest, now }, true);
  const bad = (n) => r.checks.find((c) => c.name === n && !c.ok);
  assert.ok(bad("Stripe in live mode"));
  assert.ok(bad("Stripe webhook secret format"));
  assert.ok(bad("WhatsApp number format"));
  assert.ok(bad("Every-minute tick is running"));
  assert.ok(bad("Supabase table wa_trial_used"));
  assert.match(bad("Meta token + phone number").fix, /expired/);
});

test("paywall + trial-ending show what they'd keep (resets, moves kept); no line when 0 resets", async () => {
  process.env.PAY_LINK_MONTHLY = "https://buy.stripe.com/m";
  const db = memDb(), wa = recorder();
  const d = { db, wa };
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: t0 });
  for (const id of ["opt:Work", "opt:A message", "opt:Send it"]) await handleInbound(d, { phone: PHONE, msg: tap(id), now: t0 });
  const e = db.entries[0];
  await handleInbound(d, { phone: PHONE, msg: tap(`fu:confirmed:${e.id}`), now: t0 });
  // Trial-ending, inside the 24h window
  const dayBefore = new Date(t0.getTime() + 6.5 * 864e5);
  db.users.get(PHONE).last_inbound_at = new Date(dayBefore.getTime() - 3600e3).toISOString();
  db.users.get(PHONE).nudge_hour = null;
  let n = wa.sent.length;
  await tick(d, dayBefore);
  assert.ok(wa.sent[n].args[0].includes("1 reset, 1 move kept"), wa.sent[n].args[0]);
  // Paywall after the trial
  n = wa.sent.length;
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: new Date(t0.getTime() + 8 * 864e5) });
  assert.ok(wa.sent[n].args[0].includes("1 reset, 1 move kept"));
  // A user with no resets gets no recap line
  const db2 = memDb(), wa2 = recorder();
  await handleInbound({ db: db2, wa: wa2 }, { phone: PHONE, msg: text("hi"), now: t0 });
  db2.users.get(PHONE).state = "idle";
  n = wa2.sent.length;
  await handleInbound({ db: db2, wa: wa2 }, { phone: PHONE, msg: text("hi"), now: new Date(t0.getTime() + 8 * 864e5) });
  assert.ok(!wa2.sent[n].args[0].includes("free days:"));
  assert.ok(wa2.sent[n].args[0].includes("29 AED"));
});

test("STOP turns off reminders (Meta opt-out), in EN and AR; it is not treated as 'cancel subscription'", async () => {
  delete process.env.STRIPE_PORTAL_URL;
  for (const word of ["STOP", "Stop", "توقف"]) {
    const db = memDb(), wa = recorder();
    await handleInbound({ db, wa }, { phone: PHONE, msg: text("hi"), now: t0 });
    const n = wa.sent.length;
    await handleInbound({ db, wa }, { phone: PHONE, msg: text(word), now: t0 });
    assert.equal(db.users.get(PHONE).nudge_hour, null);
    assert.equal(wa.sent.length, n + 1);
    assert.ok(!/cancel, reply with your email|للإلغاء، أرسل/.test(wa.sent[n].args[0]));
    // and the morning nudge no longer goes out
    const out = await tick({ db, wa }, new Date(t0.getTime() + 864e5));
    assert.equal(out.nudges, 0);
  }
});

// One full reset at `when` (Dubai = UTC+4), answering the 5-minute check with "Still done".
async function fullReset(deps, when) {
  const { db } = deps;
  for (const id of ["opt:Work", "opt:Starting", "opt:Open it"]) {
    // first message of a reset can be any text; then three taps
    if (id === "opt:Work") await handleInbound(deps, { phone: PHONE, msg: tap("start"), now: when });
    await handleInbound(deps, { phone: PHONE, msg: tap(id), now: when });
  }
  const u = db.users.get(PHONE);
  await handleInbound(deps, { phone: PHONE, msg: tap(`fu:confirmed:${u.followup_entry_id}`), now: new Date(when.getTime() + 6 * 6e4) });
}

test("smart moments: after 3 resets around 4 PM the reminder moves from 9 AM to 4 PM, once; fires at 4 PM", async () => {
  const db = memDb(), wa = recorder();
  const day = (n, utcH) => new Date(Date.UTC(2026, 10, 23 + n, utcH, 10));
  await handleInbound({ db, wa }, { phone: PHONE, msg: text("hi"), now: day(0, 12) }); // 16:10 Dubai
  db.users.get(PHONE).nudge_chosen = false; // as after the migration (default false)
  db.users.get(PHONE).state = "idle";
  await fullReset({ db, wa }, day(0, 12));
  await fullReset({ db, wa }, day(1, 12));
  assert.equal(db.users.get(PHONE).nudge_hour, 9, "2 resets is not a habit yet");
  await fullReset({ db, wa }, day(2, 12));
  assert.equal(db.users.get(PHONE).nudge_hour, 16);
  const learnedMsgs = wa.sent.filter((m) => m.type === "text" && /usually reset around 4 PM/.test(m.args[0]));
  assert.equal(learnedMsgs.length, 1);
  await fullReset({ db, wa }, day(3, 12));
  assert.equal(wa.sent.filter((m) => m.type === "text" && /usually reset around/.test(m.args[0])).length, 1, "told only once");
  // next day: no reminder at 9 AM, one at 4 PM (template, they're outside 24h)
  process.env.WHATSAPP_NUDGE_TEMPLATE = "reset_daily_reminder";
  assert.equal((await tick({ db, wa }, new Date(Date.UTC(2026, 10, 28, 5, 0)))).nudges, 0);
  assert.equal((await tick({ db, wa }, new Date(Date.UTC(2026, 10, 28, 12, 0)))).nudges, 1);
  delete process.env.WHATSAPP_NUDGE_TEMPLATE;
});

test("smart moments: an hour the user picked is never overridden; 'time' / 'الوقت' opens the picker", async () => {
  const db = memDb(), wa = recorder();
  await handleInbound({ db, wa }, { phone: PHONE, msg: text("hi"), now: t0 });
  db.users.get(PHONE).nudge_chosen = false;
  await handleInbound({ db, wa }, { phone: PHONE, msg: text("Time"), now: t0 });
  const picker = wa.sent[wa.sent.length - 1];
  assert.equal(picker.type, "list");
  assert.ok(picker.args[2].some((r) => r.id === "hr:19") && picker.args[2].some((r) => r.id === "hr:off"));
  assert.ok(picker.args[2].every((r) => r.title.length <= 24));
  await handleInbound({ db, wa }, { phone: PHONE, msg: tap("hr:19"), now: t0 });
  assert.equal(db.users.get(PHONE).nudge_hour, 19);
  assert.equal(db.users.get(PHONE).nudge_chosen, true);
  assert.ok(/7 PM/.test(wa.sent[wa.sent.length - 1].args[0]));
  db.users.get(PHONE).state = "idle";
  for (let n = 0; n < 3; n++) await fullReset({ db, wa }, new Date(t0.getTime() + n * 864e5 + 7 * 36e5));
  assert.equal(db.users.get(PHONE).nudge_hour, 19);
  // Arabic word + off
  await handleInbound({ db, wa }, { phone: PHONE, msg: text("الوقت"), now: t0 });
  assert.equal(wa.sent[wa.sent.length - 1].type, "list");
  await handleInbound({ db, wa }, { phone: PHONE, msg: tap("hr:off"), now: t0 });
  assert.equal(db.users.get(PHONE).nudge_hour, null);
});

test("smart moments: before the migration (nudge_chosen missing) nothing moves; no nudge if they already came today", async () => {
  const db = memDb(), wa = recorder();
  await handleInbound({ db, wa }, { phone: PHONE, msg: text("hi"), now: t0 });
  db.users.get(PHONE).state = "idle";
  for (let n = 0; n < 3; n++) await fullReset({ db, wa }, new Date(t0.getTime() + n * 864e5 + 7 * 36e5));
  assert.equal(db.users.get(PHONE).nudge_hour, 9);
  // they messaged at 08:30 Dubai today -> the 9 AM nudge is skipped
  const day = new Date(Date.UTC(2026, 10, 28, 4, 30));
  await handleInbound({ db, wa }, { phone: PHONE, msg: text("help"), now: day });
  process.env.WHATSAPP_NUDGE_TEMPLATE = "reset_daily_reminder";
  assert.equal((await tick({ db, wa }, new Date(Date.UTC(2026, 10, 28, 5, 0)))).nudges, 0);
  assert.equal((await tick({ db, wa }, new Date(Date.UTC(2026, 10, 29, 5, 0)))).nudges, 1);
  delete process.env.WHATSAPP_NUDGE_TEMPLATE;
});

test("usualHour needs a clear habit and Arabic hour labels read naturally", async () => {
  const { T } = require("../api/_lib/copy");
  const at = (utcH, d = 1) => ({ created_at: new Date(Date.UTC(2026, 10, d, utcH, 5)).toISOString() });
  assert.equal(usualHour([at(12), at(12)]), null);
  assert.equal(usualHour([at(1), at(5, 2), at(9, 3)]), null);
  assert.equal(usualHour([at(12), at(12, 2), at(3, 3)]), 16);
  assert.equal(T.ar.hour(16), "الساعة 4 عصرًا");
  assert.equal(T.ar.hour(8), "الساعة 8 صباحًا");
  assert.equal(T.en.hour(13), "1 PM");
  assert.ok(!/morning|صباح/.test(T.en.nudge + T.ar.nudge));
});

test("calm: 'calm' / 'هدوء' / Calm-first tap sends a calm picture + breathing + calm page link, then Reset now; nudge offers it", async () => {
  for (const [word, lang, page] of [["calm", "en", "/?calm"], ["هدوء", "ar", "/?calm&lang=ar"]]) {
    const db = memDb(), wa = recorder();
    await handleInbound({ db, wa }, { phone: PHONE, msg: text(lang === "ar" ? "مرحبا" : "hi"), now: t0 });
    const n = wa.sent.length;
    await handleInbound({ db, wa }, { phone: PHONE, msg: text(word), now: t0 });
    assert.equal(wa.sent[n].type, "image");
    assert.ok(/\/calm-[1-3]\.png$/.test(wa.sent[n].args[0]), wa.sent[n].args[0]);
    assert.ok(wa.sent[n].args[1].includes(page));
    assert.equal(wa.sent[n + 1].type, "buttons");
    assert.equal(wa.sent[n + 1].args[1][0].id, "start");
    assert.equal(db.entries.length, 0, "calm word is not saved as an answer");
  }
  // Tap from the nudge
  const db = memDb(), wa = recorder();
  await handleInbound({ db, wa }, { phone: PHONE, msg: text("hi"), now: t0 });
  await handleInbound({ db, wa }, { phone: PHONE, msg: tap("calm"), now: t0 });
  assert.ok(wa.sent.some((m) => m.type === "image"));
  // No image sender / image fails -> words still go out as text
  const db2 = memDb(), wa2 = recorder();
  wa2.image = async () => { throw new Error("bad url"); };
  await handleInbound({ db: db2, wa: wa2 }, { phone: PHONE, msg: text("hi"), now: t0 });
  const m = wa2.sent.length;
  await handleInbound({ db: db2, wa: wa2 }, { phone: PHONE, msg: text("calm"), now: t0 });
  assert.equal(wa2.sent[m].type, "text");
  assert.ok(wa2.sent[m].args[0].includes("Breathe in"));
  // After the trial, calm is behind the paywall like the reset
  const before = wa.sent.length;
  await handleInbound({ db, wa }, { phone: PHONE, msg: text("calm"), now: new Date(t0.getTime() + 9 * 864e5) });
  assert.ok(wa.sent.slice(before).every((x) => x.type !== "image"));
});

const hook = (msgs) => ({ entry: [{ changes: [{ value: { contacts: [], messages: msgs } }] }] });

test("webhook: the same Meta message delivered twice is handled once", async () => {
  const db = memDb(), wa = recorder();
  const m = { id: "wamid.dup1", from: PHONE, type: "text", text: { body: "hi" } };
  await processBody(hook([m]), { db, wa });
  const n = wa.sent.length;
  await processBody(hook([m]), { db, wa });
  assert.equal(wa.sent.length, n);
  assert.equal(firstTime("wamid.other"), true);
  assert.equal(firstTime("wamid.other"), false);
});

test("webhook: if the flow breaks, the person gets a 'try again' reply in their language, not silence", async () => {
  const wa = recorder();
  const broken = new Proxy({}, { get: () => async () => { throw new Error("relation wa_users does not exist"); } });
  const err = console.error; console.error = () => {};
  await processBody(hook([{ id: "wamid.e1", from: PHONE, type: "text", text: { body: "hi" } }]), { db: broken, wa });
  await processBody(hook([{ id: "wamid.e2", from: PHONE, type: "text", text: { body: "مرحبا" } }]), { db: broken, wa });
  console.error = err;
  assert.deepEqual(wa.sent.map((x) => x.args[0]), [SNAG.en, SNAG.ar]);
});

test("validation questions: day-5 'if Reset disappeared' after a kept move, once; answer saved; not before day 5 or before migration", async () => {
  const db = memDb(), wa = recorder();
  const d = { db, wa };
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: t0 });
  db.users.get(PHONE).created_at = t0.toISOString();
  db.users.get(PHONE).pmf = null; // migrated
  const pmfAsks = () => wa.sent.filter((m) => m.type === "buttons" && m.args[1][0].id.startsWith("pmf:"));
  await fullReset(d, new Date(t0.getTime() + 1 * 864e5));
  await fullReset(d, new Date(t0.getTime() + 2 * 864e5));
  assert.equal(pmfAsks().length, 0, "not before day 5");
  await fullReset(d, new Date(t0.getTime() + 5 * 864e5 + 3 * 3600e3));
  assert.equal(pmfAsks().length, 1, "asked on day 5 after a kept move");
  assert.deepEqual(pmfAsks()[0].args[1].map((b) => b.id), ["pmf:very", "pmf:somewhat", "pmf:not"]);
  assert.ok(pmfAsks()[0].args[1].every((b) => b.title.length <= 20));
  assert.equal(db.users.get(PHONE).pmf, "asked");
  await fullReset(d, new Date(t0.getTime() + 6 * 864e5 + 3 * 3600e3));
  assert.equal(pmfAsks().length, 1, "asked only once");
  await handleInbound(d, { phone: PHONE, msg: tap("pmf:very"), now: new Date(t0.getTime() + 6 * 864e5 + 4 * 3600e3) });
  assert.equal(db.users.get(PHONE).pmf, "very");
  assert.equal(db.users.get(PHONE).state, "idle", "the answer doesn't start a reset");

  // Not migrated (pmf undefined): never asked, reset still works.
  const db2 = memDb(), wa2 = recorder();
  await handleInbound({ db: db2, wa: wa2 }, { phone: PHONE, msg: text("hi"), now: t0 });
  db2.users.get(PHONE).created_at = t0.toISOString();
  for (const day of [1, 2, 5, 6]) await fullReset({ db: db2, wa: wa2 }, new Date(t0.getTime() + day * 864e5));
  assert.equal(wa2.sent.filter((m) => m.type === "buttons" && m.args[1][0].id.startsWith("pmf:")).length, 0);
  assert.equal(db2.entries.length, 4);
});

test("validation questions: paywall asks 'why not' once (Arabic too); tap after trial is saved, not paywalled", async () => {
  process.env.PAY_LINK_MONTHLY = "https://buy.stripe.com/m";
  const db = memDb(), wa = recorder();
  const d = { db, wa };
  await handleInbound(d, { phone: PHONE, msg: text("مرحبا"), now: t0 });
  db.users.get(PHONE).nopay = null;
  const after = new Date(t0.getTime() + 8 * 864e5);
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: after });
  const asks = () => wa.sent.filter((m) => m.type === "buttons" && m.args[1][0].id.startsWith("np:"));
  assert.equal(asks().length, 1);
  assert.match(asks()[0].args[0], /السبب/);
  assert.ok(asks()[0].args[1].every((b) => b.title.length <= 20));
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: new Date(after.getTime() + 2 * 3600e3) });
  assert.equal(asks().length, 1, "asked only once even when the paywall repeats");
  const n = wa.sent.length;
  await handleInbound(d, { phone: PHONE, msg: tap("np:price"), now: new Date(after.getTime() + 2 * 3600e3 + 60e3) });
  assert.equal(db.users.get(PHONE).nopay, "price");
  assert.equal(wa.sent.length, n + 1);
  assert.match(wa.sent[n].args[0], /شكرًا/);
});

test("status: validation answers tallied; missing columns don't block go-live", async () => {
  const users = [{ pmf: "very" }, { pmf: "asked" }, { pmf: "not", nopay: "price" }, { nopay: "asked" }];
  const r = await runStatus({ SUPABASE_SERVICE_ROLE_KEY: "k" }, { fetch: async () => ({ ok: true, json: async () => ({}) }), rest: async (p) => (p.startsWith("wa_users") ? users : []), now: t0 }, true);
  assert.equal(r.funnel.if_reset_disappeared, "very 1 · somewhat 0 · not 1 (asked 3)");
  assert.equal(r.funnel.why_not_paying, "price 1 · unused 0 · not_useful 0 (asked 2)");
  const r2 = await runStatus({ SUPABASE_SERVICE_ROLE_KEY: "k" }, { fetch: async () => ({ ok: true, json: async () => ({}) }), rest: async (p) => { if (p.includes("pmf")) throw new Error("column pmf does not exist"); return []; }, now: t0 }, true);
  const c = r2.checks.find((x) => x.name.startsWith("wa_users.pmf"));
  assert.equal(c.ok, false);
  assert.ok(!/20261201/.test(r2.next_step) || r2.checks.filter((x) => !x.ok).length === 1, "a missing optional column is never the headline next step");
});

test("pro moves: avoid → feeling → the pro move for that pair; go has the coaching cue; check names the move; slip offers a smaller one", async () => {
  const { M, movesFor } = require("../api/_lib/copy");
  const db = memDb(), wa = recorder(), d = { db, wa };
  const last = () => wa.sent[wa.sent.length - 1];
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: t0 });
  assert.deepEqual(last().args[2].slice(0, 7).map((r) => r.title), M.tasks.en);
  await handleInbound(d, { phone: PHONE, msg: tap("opt:A call"), now: t0 });
  assert.equal(last().args[0], "How does it feel?");
  assert.deepEqual(last().args[2].slice(0, 6).map((r) => r.title), M.feelings.en);
  await handleInbound(d, { phone: PHONE, msg: tap("opt:Anxious"), now: t0 });
  const rows = last().args[2].map((r) => r.title);
  assert.equal(rows[0], "1 breath, then dial", "pro move for an anxious call comes first");
  assert.equal(rows.length, 8, "pro move + 6 task moves + type my own");
  await handleInbound(d, { phone: PHONE, msg: tap("opt:1 breath, then dial"), now: t0 });
  assert.ok(last().args[0].startsWith("Athletes call this arousal control"), last().args[0]);
  assert.ok(last().args[0].includes("Go: 1 breath, then dial. Timer: 2 minutes."));
  assert.ok(last().args[0].includes("I'll check in when the 2 minutes are up."));
  assert.equal(new Date(db.users.get(PHONE).followup_due_at) - t0, 2 * 60e3, "check-in when the move's timer ends");
  await tick(d, new Date(t0.getTime() + 2 * 60e3));
  const fu = last();
  assert.equal(fu.args[0], 'Time\'s up (2 min). "1 breath, then dial": done?');
  await handleInbound(d, { phone: PHONE, msg: tap(fu.args[1][1].id), now: new Date(t0.getTime() + 6 * 60e3) });
  assert.ok(wa.sent.some((m) => m.type === "text" && m.args[0].includes("Smaller: Open the contact.")));

  // timer follows the move: "10-min sprint" = 10 minutes; calendar moves say so; Arabic counts right
  const { timingFor, T } = require("../api/_lib/copy");
  assert.deepEqual(timingFor("10-min sprint"), { min: 10, plan: false });
  assert.deepEqual(timingFor("Recover 5, then 10 min"), { min: 15, plan: false });
  assert.equal(timingFor("Block 25 min today").plan, true);
  assert.ok(T.en.go("Block 25 min today", "c", timingFor("Block 25 min today")).includes("Put it in your calendar or set an alarm now: 2 minutes."));
  assert.ok(T.ar.go("انطلاقة 10 دقائق", "c", timingFor("انطلاقة 10 دقائق")).includes("المؤقت: 10 دقائق"));
  assert.ok(T.ar.go("أنجز أصغر جزء", "c", timingFor("أنجز أصغر جزء")).includes("سأعود إليك بعد دقيقتين"));
  const db3 = memDb(), wa3 = recorder(), d3 = { db: db3, wa: wa3 };
  for (const m of [text("hi"), tap("opt:A hard task"), tap("opt:Bored"), tap("opt:10-min sprint")]) await handleInbound(d3, { phone: PHONE, msg: m, now: t0 });
  assert.equal(new Date(db3.users.get(PHONE).followup_due_at) - t0, 10 * 60e3);
  assert.equal((await tick(d3, new Date(t0.getTime() + 5 * 60e3))).followups, 0, "no check-in before the 10 minutes are up");
  assert.equal((await tick(d3, new Date(t0.getTime() + 10 * 60e3))).followups, 1);
  assert.ok(wa3.sent[wa3.sent.length - 1].args[0].startsWith("Time's up (10 min)."));
  // every move has a timer of 2–15 minutes
  for (const lang of ["en", "ar"]) M.moves.flatMap((m) => m[lang]).concat(M.pro.flat().map((p) => p[lang])).forEach((m) => {
    const { min } = timingFor(m);
    assert.ok(min >= 2 && min <= 15, m);
  });

  // done → a rep + momentum
  const db2 = memDb(), wa2 = recorder(), d2 = { db: db2, wa: wa2 };
  for (const m of [text("hi"), tap("opt:A hard task"), tap("opt:Overwhelmed"), tap("opt:Do the smallest piece")]) await handleInbound(d2, { phone: PHONE, msg: m, now: t0 });
  assert.ok(wa2.sent[wa2.sent.length - 1].args[0].startsWith("Pros call this chunking"));
  await tick(d2, new Date(t0.getTime() + 5 * 60e3));
  await handleInbound(d2, { phone: PHONE, msg: tap(wa2.sent[wa2.sent.length - 1].args[1][0].id), now: t0 });
  assert.ok(wa2.sent.some((m) => m.type === "text" && m.args[0].startsWith("That's a rep: 1 kept.")));

  // Arabic chain, typed answers fall back sensibly, payment task has Pay it now
  assert.equal(movesFor("ar", { avoiding: "قرار", mind: "متردّد" })[0], "اكتب 3 خيارات واختر 1");
  assert.deepEqual(movesFor("en", { avoiding: "my tax form", mind: "meh" }), M.moves[5].en);
  assert.ok(movesFor("en", { avoiding: "Payment or admin", mind: "Tired" }).includes("Pay it now"));

  // shape + WhatsApp limits: every option <= 24 chars, a list never exceeds 10 rows (2 learned + 7 + type)
  const fs = require("fs"), path = require("path");
  assert.equal(M.pro.length, M.tasks.en.length);
  M.pro.forEach((row) => assert.equal(row.length, M.feelings.en.length));
  for (const lang of ["en", "ar"]) {
    const all = [...M.tasks[lang], ...M.feelings[lang], ...M.pro.flat().map((p) => p[lang]), ...M.moves.flatMap((m) => m[lang])];
    all.forEach((x) => assert.ok([...x].length <= 24, `too long for WhatsApp: ${x}`));
    M.tasks[lang].forEach((task) => M.feelings[lang].forEach((f) => assert.ok(movesFor(lang, { avoiding: task, mind: f }).length <= 7)));
  }
  // the website uses the same file
  assert.equal(fs.readFileSync(path.join(__dirname, "../src/moves.json"), "utf8"), fs.readFileSync(path.join(__dirname, "../api/_lib/moves.json"), "utf8"));
});

(async () => {
  let failed = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      console.log("✓", name);
    } catch (e) {
      failed++;
      console.log("✗", name, "\n ", e.message);
    }
  }
  console.log(failed ? `${failed} failed` : `all ${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
