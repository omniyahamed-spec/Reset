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
  await handleInbound(d, { phone: PHONE, msg: tap("opt:A message or email"), now: t0 });
  await handleInbound(d, { phone: PHONE, msg: tap("opt:Anxious"), now: t0 });
  await handleInbound(d, { phone: PHONE, msg: tap("opt:Write line 1"), now: t0 });
  assert.equal(db.entries.length, 1);
  assert.deepEqual(
    { mind: db.entries[0].mind, avoiding: db.entries[0].avoiding, move: db.entries[0].move, source: db.entries[0].source },
    { mind: "Anxious", avoiding: "A message or email", move: "Write line 1", source: "whatsapp" }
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

test("'plans' / 'اشتراك' sends the pay links any time: during the trial, after it, and not as a task", async () => {
  process.env.PAY_LINK_MONTHLY = "https://buy.stripe.com/m";
  process.env.PAY_LINK_YEARLY = "https://buy.stripe.com/y";
  const db = memDb(), wa = recorder();
  const d = { db, wa };
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: t0 });
  const pid = db.users.get(PHONE).profile_id;
  let n = wa.sent.length;
  await handleInbound(d, { phone: PHONE, msg: text("Plans"), now: t0 });
  assert.equal(wa.sent.length, n + 1);
  assert.ok(wa.sent[n].args[0].includes("trial is still on"));
  assert.ok(wa.sent[n].args[0].includes("https://buy.stripe.com/m?client_reference_id=" + pid));
  assert.ok(wa.sent[n].args[0].includes("https://buy.stripe.com/y?client_reference_id=" + pid));
  await handleInbound(d, { phone: PHONE, msg: text("عربي"), now: t0 });
  n = wa.sent.length;
  await handleInbound(d, { phone: PHONE, msg: text("اشتراك"), now: t0 });
  assert.ok(wa.sent[n].args[0].includes("تجربتك المجانية ما زالت سارية"));
  // After the trial it's the paywall.
  n = wa.sent.length;
  await handleInbound(d, { phone: PHONE, msg: text("subscribe"), now: new Date(t0.getTime() + 8 * 864e5) });
  assert.ok(wa.sent[n].args[0].includes("انتهت أيامك المجانية"));
  // Paid: no links, just confirmation.
  await applyStripeEvent(d, { type: "checkout.session.completed", data: { object: { client_reference_id: pid, customer: "cus_1", subscription: "sub_1" } } });
  n = wa.sent.length;
  await handleInbound(d, { phone: PHONE, msg: text("plans"), now: t0 });
  assert.ok(!wa.sent[n].args[0].includes("buy.stripe.com"));
  // Help lists it in both languages.
  n = wa.sent.length;
  await handleInbound(d, { phone: PHONE, msg: text("help"), now: t0 });
  assert.ok(wa.sent[n].args[0].includes("اشتراك"));
});

test("a retried checkout.session.completed doesn't send 'You're in' twice", async () => {
  const db = memDb(), wa = recorder();
  const d = { db, wa };
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: t0 });
  const pid = db.users.get(PHONE).profile_id;
  const ev = { type: "checkout.session.completed", data: { object: { client_reference_id: pid, customer: "cus_1", subscription: "sub_1" } } };
  const n = wa.sent.length;
  assert.equal(await applyStripeEvent(d, ev), "activated");
  assert.equal(await applyStripeEvent(d, ev), "unchanged");
  assert.equal(wa.sent.length, n + 1);
  // A new subscription later (re-subscribe) still activates.
  await applyStripeEvent(d, { type: "customer.subscription.deleted", data: { object: { id: "sub_1", status: "canceled" } } });
  assert.equal(await applyStripeEvent(d, { ...ev, data: { object: { ...ev.data.object, subscription: "sub_2" } } }), "activated");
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

test("status: WhatsApp rows must be server-only; skipped with no users", async () => {
  const env = { SUPABASE_SERVICE_ROLE_KEY: "srk", REACT_APP_SUPABASE_URL: "https://x.supabase.co/", REACT_APP_SUPABASE_ANON_KEY: "anon" };
  const name = "WhatsApp answers are private";
  const run = async (reply, users = [{ phone: "971500000001", sub_status: "trial" }]) => {
    const calls = [];
    const fetchFn = async (url, opts) => { calls.push({ url, opts }); return reply(url); };
    const r = await runStatus(env, { fetch: fetchFn, rest: async (p) => (p.startsWith("wa_users") ? users : []) }, true);
    return { c: r.checks.find((x) => x.name === name), calls };
  };
  const ok = (rows) => ({ ok: true, status: 200, json: async () => rows });
  const open = await run((u) => ok(u.includes("/profiles?") ? [{ id: "wa_1" }] : [])); // names alone are a leak too
  assert.equal(open.c.ok, false);
  assert.match(open.c.fix, /20261215_wa_private/);
  assert.ok(open.calls.every((x) => x.opts.headers.apikey === "anon" && x.opts.headers.Authorization === "Bearer anon")); // never the server key
  assert.ok(open.calls[0].url.startsWith("https://x.supabase.co/rest/v1/entries?"));
  assert.equal((await run(() => ok([]))).c.ok, true);
  assert.equal((await run(() => ({ ok: false, status: 401 }))).c.ok, true);
  assert.equal((await run(() => ({ ok: false, status: 500 }))).c.ok, false); // unknown is not "private"
  assert.equal((await run(() => ok([]), [])).c, undefined);
});

test("status: says when the live site is older than the latest merge; unknown is never a failure", async () => {
  const now = new Date("2026-12-17T06:34:00Z");
  const env = { VERCEL_ENV: "production", VERCEL_GIT_COMMIT_SHA: "0490873aaaa", VERCEL_GIT_REPO_OWNER: "o", VERCEL_GIT_REPO_SLUG: "reset" };
  const head = (sha, date) => ({ ok: true, json: async () => ({ sha, commit: { committer: { date } } }) });
  const run = async (reply, e = env) => {
    const r = await runStatus(e, { fetch: async () => reply(), rest: async () => [], now }, true);
    return { r, c: r.checks.find((x) => x.name === "Live site = latest merge") };
  };
  const old = await run(() => head("707ee36bbbb", "2026-12-17T05:34:43Z"));
  assert.equal(old.c.ok, false);
  assert.equal(old.r.ready_for_real_users, false);
  assert.match(old.c.fix, /runs 0490873, but the latest merge is 707ee36/);
  assert.equal((await run(() => head("707ee36bbbb", "2026-12-17T06:30:00Z"))).c.ok, true); // still building
  assert.equal((await run(() => head("0490873aaaa", "2026-12-01T13:05:40Z"))).c.ok, true);
  assert.equal((await run(() => ({ ok: false, status: 403 }))).c, undefined); // rate limit / private repo
  assert.equal((await run(() => { throw new Error("offline"); })).c, undefined);
  assert.equal((await run(() => head("x", "2026-12-01T13:05:40Z"), { ...env, VERCEL_ENV: "preview" })).c, undefined);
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
    assert.ok(/\/calm-[1-5]\.jpg$/.test(wa.sent[n].args[0]), wa.sent[n].args[0]);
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

test("Click-to-WhatsApp ad: the ad id becomes the ref; [ref] in the pre-filled text wins; ad text is not saved as the task", async () => {
  const { adRef } = require("../api/_lib/flow");
  assert.equal(adRef("120212345678901234"), "ad-345678901234");
  assert.equal(adRef(""), null);
  assert.equal(adRef(undefined), null);
  const ad = (body, id) => ({ id, from: PHONE, type: "text", text: { body }, referral: { source_type: "ad", source_id: "120212345678901234", headline: "x" } });
  // Meta's default pre-filled text: ref from the ad, normal first question, nothing logged.
  let db = memDb(), wa = recorder();
  await processBody(hook([ad("Hello! Can I get more info on this?", "wamid.ad1")]), { db, wa });
  let u = db.users.get(PHONE);
  assert.equal(u.ref, "ad-345678901234");
  assert.equal(u.state, "ask_avoid");
  assert.equal(db.entries.length, 0);
  // Her own pre-filled text with a tag: the tag wins (readable name per hook).
  db = memDb(); wa = recorder();
  await processBody(hook([ad("Reset [ad-work]", "wamid.ad2")]), { db, wa });
  assert.equal(db.users.get(PHONE).ref, "ad-work");
  // Arabic pre-filled text -> Arabic bot.
  db = memDb(); wa = recorder();
  await processBody(hook([ad("ابدأ Reset", "wamid.ad3")]), { db, wa });
  assert.equal(db.users.get(PHONE).lang, "ar");
  // Not an ad (e.g. a post) -> no ref.
  db = memDb(); wa = recorder();
  await processBody(hook([{ id: "wamid.ad4", from: PHONE, type: "text", text: { body: "hi" }, referral: { source_type: "post", source_id: "999" } }]), { db, wa });
  assert.ok(!db.users.get(PHONE).ref);
  // Existing users clicking an ad keep their original ref.
  await processBody(hook([ad("hi", "wamid.ad5")]), { db, wa });
  assert.ok(!db.users.get(PHONE).ref);
});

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

test("area moves: area → feeling → that area's own top 4, pro move first; cue, own timer, check names the move; slip offers a smaller one", async () => {
  const { M, movesFor, timingFor, T } = require("../api/_lib/copy");
  const db = memDb(), wa = recorder(), d = { db, wa };
  const last = () => wa.sent[wa.sent.length - 1];
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: t0 });
  const first = last().args[2].map((r) => r.title);
  assert.deepEqual(first.slice(0, 9), M.tasks.en);
  assert.ok(first.length <= 10, "fits a WhatsApp list");
  await handleInbound(d, { phone: PHONE, msg: tap("opt:Money"), now: t0 });
  assert.equal(last().args[0], "How does it feel?");
  await handleInbound(d, { phone: PHONE, msg: tap("opt:Anxious"), now: t0 });
  const rows = last().args[2].map((r) => r.title);
  assert.deepEqual(rows.slice(0, 4), ["Look at the number", "List what's due + dates", "Pay one bill now", "Set up one auto-pay"], "money's own 4, pro move (face it) first for anxious");
  assert.equal(rows.length, 5, "4 moves + type my own");
  await handleInbound(d, { phone: PHONE, msg: tap("opt:Look at the number"), now: t0 });
  assert.ok(last().args[0].startsWith("Athletes call this arousal control"));
  assert.ok(last().args[0].includes("Go: Look at the number. Timer: 2 minutes."));
  await tick(d, new Date(t0.getTime() + 2 * 60e3));
  assert.equal(last().args[0], 'Time\'s up (2 min). "Look at the number": done?');
  assert.deepEqual(last().args[1].map((b) => b.title), ["Done", "Make it smaller", "Something else"]);
  await handleInbound(d, { phone: PHONE, msg: tap(last().args[1][1].id), now: new Date(t0.getTime() + 3 * 60e3) });
  assert.ok(wa.sent.some((m) => m.type === "text" && m.args[0].startsWith("Normal. Even pros miss reps. Smaller:")));
  assert.ok(last().args[0].includes("Go: Open your banking app. Timer: 2 minutes."), "the smaller move starts on its own timer");

  // the feeling changes which of the area's 4 is the pro move
  assert.equal(movesFor("en", { avoiding: "Money", mind: "Overwhelmed" })[0], "List what's due + dates");
  assert.equal(movesFor("en", { avoiding: "Money", mind: "Tired" })[0], "Set up one auto-pay");
  assert.equal(movesFor("en", { avoiding: "A call", mind: "Anxious" })[0], 'Text "Can I call at 5?"');
  assert.equal(movesFor("ar", { avoiding: "قرار", mind: "متردّد" })[0], "اكتب 3 خيارات واختر 1");
  assert.deepEqual(movesFor("en", { avoiding: "the thing with Omar", mind: "hmm" }), M.moves[1].en, "unplaceable typed text → work-task moves");
  assert.equal(movesFor("en", { avoiding: "my tax form", mind: "meh" })[0], M.moves[0].en[M.proIdx[0][3]], "typed → Money × Bored pro move");

  // own timer: a 10-minute move checks in at 10, not before; calendar moves say so; Arabic counts right
  const db3 = memDb(), wa3 = recorder(), d3 = { db: db3, wa: wa3 };
  for (const m of [text("hi"), tap("opt:A work task"), tap("opt:Bored"), tap("opt:10-min sprint")]) await handleInbound(d3, { phone: PHONE, msg: m, now: t0 });
  assert.equal(new Date(db3.users.get(PHONE).followup_due_at) - t0, 10 * 60e3);
  assert.equal((await tick(d3, new Date(t0.getTime() + 5 * 60e3))).followups, 0);
  assert.equal((await tick(d3, new Date(t0.getTime() + 10 * 60e3))).followups, 1);
  assert.ok(wa3.sent[wa3.sent.length - 1].args[0].startsWith("Time's up (10 min)."));
  assert.equal(timingFor("Put deadline in calendar").plan, true);
  assert.ok(T.en.go("Book a time today", "c", timingFor("Book a time today")).includes("Put it in your calendar or set an alarm now: 2 minutes."));
  assert.ok(T.ar.go("ترتيب سريع 10 دقائق", "c", timingFor("ترتيب سريع 10 دقائق")).includes("المؤقت: 10 دقائق"));
  assert.ok(T.ar.go("انظر إلى الرقم فقط", "c", timingFor("انظر إلى الرقم فقط")).includes("سأعود إليك بعد دقيقتين"));

  // done → a rep + momentum
  const db2 = memDb(), wa2 = recorder(), d2 = { db: db2, wa: wa2 };
  for (const m of [text("hi"), tap("opt:A work task"), tap("opt:Overwhelmed"), tap("opt:Write the next step")]) await handleInbound(d2, { phone: PHONE, msg: m, now: t0 });
  assert.ok(wa2.sent[wa2.sent.length - 2].args[0].startsWith("Pros call this chunking"), "go (with Done ✓), then the script");
  assert.equal(wa2.sent[wa2.sent.length - 1].args[0], "Next step: ___. Done by: ___.");
  await tick(d2, new Date(t0.getTime() + 2 * 60e3));
  await handleInbound(d2, { phone: PHONE, msg: tap(wa2.sent[wa2.sent.length - 1].args[1][0].id), now: t0 });
  assert.ok(wa2.sent.some((m) => m.type === "text" && m.args[0].startsWith("That's a rep: 1 kept.")));

  // shape: every area has 4 moves in both languages, a pro index per feeling, a tiny move;
  // every title fits WhatsApp (24); every move has a 2–15 min timer; website uses the same file
  const fs = require("fs"), path = require("path");
  assert.equal(M.moves.length, M.tasks.en.length);
  assert.equal(M.proIdx.length, M.tasks.en.length);
  assert.equal(M.tiny.length, M.tasks.en.length);
  M.proIdx.forEach((row) => { assert.equal(row.length, M.feelings.en.length); row.forEach((i) => assert.ok(i >= 0 && i < 4)); });
  for (const lang of ["en", "ar"]) {
    M.moves.forEach((m) => assert.equal(m[lang].length, 4));
    const all = [...M.tasks[lang], ...M.feelings[lang], ...M.moves.flatMap((m) => m[lang])];
    all.forEach((x) => assert.ok([...x].length <= 24, `too long for WhatsApp: ${x}`));
    M.moves.flatMap((m) => m[lang]).forEach((m) => { const { min } = timingFor(m); assert.ok(min >= 2 && min <= 15, m); assert.ok(M.timing[m], `timing missing: ${m}`); });
  }
  assert.equal(fs.readFileSync(path.join(__dirname, "../src/moves.json"), "utf8"), fs.readFileSync(path.join(__dirname, "../api/_lib/moves.json"), "utf8"));
});

test("overdue reply: copy-ready script, finish early with Done ✓, 'Something else' → the real blocker gets its own move", async () => {
  const db = memDb(), wa = recorder(), d = { db, wa };
  const last = () => wa.sent[wa.sent.length - 1];
  for (const m of [text("hi"), tap("opt:A message or email"), tap("opt:Anxious"), tap("opt:Write line 1")]) await handleInbound(d, { phone: PHONE, msg: m, now: t0 });
  const go = wa.sent[wa.sent.length - 2];
  assert.equal(go.type, "buttons", "go message carries a Done button to finish early");
  assert.ok(go.args[0].includes("Copy the next message and fill in the blanks."));
  assert.equal(go.args[1][0].title, "Done ✓");
  assert.equal(last().type, "text");
  assert.equal(last().args[0], "Hi ___, I owe you an update on ___. You'll have it by ___.", "the script comes alone so it's easy to copy");
  // finish early at minute 1: kept, no check-in later, a second Done changes nothing
  await handleInbound(d, { phone: PHONE, msg: tap(go.args[1][0].id), now: new Date(t0.getTime() + 60e3) });
  assert.equal(db.entries[0].follow_up, "confirmed");
  assert.equal((await tick(d, new Date(t0.getTime() + 3 * 60e3))).followups, 0);
  const n = wa.sent.length;
  await handleInbound(d, { phone: PHONE, msg: tap(go.args[1][0].id), now: new Date(t0.getTime() + 4 * 60e3) });
  assert.equal(wa.sent.length, n, "no duplicate 'That's a rep'");

  // not done → Something else → worried about reaction → own it in one line (+ script, timer, check-in again)
  const db2 = memDb(), wa2 = recorder(), d2 = { db: db2, wa: wa2 };
  const last2 = () => wa2.sent[wa2.sent.length - 1];
  for (const m of [text("hi"), tap("opt:A message or email"), tap("opt:Anxious"), tap("opt:Write line 1")]) await handleInbound(d2, { phone: PHONE, msg: m, now: t0 });
  await tick(d2, new Date(t0.getTime() + 2 * 60e3));
  await handleInbound(d2, { phone: PHONE, msg: tap(last2().args[1][2].id), now: new Date(t0.getTime() + 3 * 60e3) });
  assert.equal(last2().type, "list");
  assert.ok(last2().args[0].startsWith("What's really stopping you?"));
  assert.deepEqual(last2().args[2].map((r) => r.title).slice(0, 3), ["Worried about reaction", "Don't know what to say", "No time right now"]);
  await handleInbound(d2, { phone: PHONE, msg: tap("bl:0"), now: new Date(t0.getTime() + 4 * 60e3) });
  assert.ok(wa2.sent[wa2.sent.length - 2].args[0].includes("Go: Own it in one line. Timer: 2 minutes."));
  assert.equal(last2().args[0], "I'm late on ___, that's on me. You'll have it by ___.");
  assert.equal(new Date(db2.users.get(PHONE).followup_due_at) - t0, 6 * 60e3, "check-in when the new move's timer ends");
  await tick(d2, new Date(t0.getTime() + 6 * 60e3));
  assert.ok(last2().args[0].includes('"Own it in one line": done?'));
  await handleInbound(d2, { phone: PHONE, msg: tap(last2().args[1][0].id), now: new Date(t0.getTime() + 7 * 60e3) });
  assert.equal(db2.entries[0].follow_up, "confirmed", "the same reset counts as kept once they act");
  assert.equal(db2.entries.length, 1);

  // Arabic: script + blockers in formal Arabic; "No time" is a calendar move
  const { M, timingFor } = require("../api/_lib/copy");
  assert.equal(M.scripts["اكتب السطر الأول"], "مرحبًا ___، أدين لك بتحديث بشأن ___. سيصلك قبل ___.");
  assert.equal(timingFor(M.blockers[2].move.en).plan, true);
  M.blockers.forEach((b) => ["en", "ar"].forEach((l) => { assert.ok([...b.label[l]].length <= 24); assert.ok([...b.move[l]].length <= 24); }));
});

test("type-or-tap: typed words find the area and the feeling (EN + formal AR), earliest keyword wins", async () => {
  const { areaOf, feelingOf } = require("../api/_lib/match");
  const M = require("../api/_lib/moves.json");
  const area = (s) => areaOf(M.tasks, s);
  const feel = (s) => feelingOf(M.feelings, s);
  const cases = [
    ["call the bank about my card", 3], ["email my boss the report", 2], ["pay the DEWA bill", 0], ["renew my Emirates ID", 6],
    ["should I take the job offer", 4], ["book the dentist", 5], ["text my mum back", 2], ["the quarterly report", 1],
    ["sleep earlier tonight", 8], ["visit my parents", 7], ["get back to Ahmed", 2],
    ["أتصل بالبنك", 3], ["الرد على بريد المدير", 2], ["دفع فاتورة الكهرباء", 0], ["تجديد الهوية", 6], ["زيارة طبيب الأسنان", 5],
    ["التقرير الشهري", 1], ["اتخاذ قرار الوظيفة", 4], ["زيارة والدتي", 7],
    ["hi", -1], ["Reset", -1], ["ابدأ Reset", -1], ["thanks", -1], ["شكرا", -1], ["taxi to the airport", -1], ["restaurant", -1],
    ["Money", 0], ["العائلة والناس", 7],
  ];
  for (const [s, i] of cases) assert.equal(area(s), i, s);
  const feels = [["stressed", 0], ["kind of scared", 1], ["not sure where to start", 2], ["meh", 3], ["exhausted", 4],
    ["it has to be perfect", 5], ["قلقة", 1], ["مُتعَبة جدًا", 4], ["لا أعرف من أين أبدأ", 2], ["ok", -1], ["Want it perfect", 5]];
  for (const [s, i] of feels) assert.equal(feel(s), i, s);
});

test("type-or-tap: a typed task skips the area list, echoes their words, and typed feelings get the right pro move + cue", async () => {
  const M = require("../api/_lib/moves.json");
  const { T, timingFor } = require("../api/_lib/copy");
  // brand-new user who opens with the task itself
  const db = memDb(), wa = recorder(), d = { db, wa };
  await handleInbound(d, { phone: PHONE, msg: text("I need to call the bank about my card"), now: t0 });
  let u = db.users.get(PHONE);
  assert.equal(u.state, "ask_feel");
  assert.equal(u.draft.avoiding, "I need to call the bank about my card");
  const feelList = wa.sent.filter((m) => m.type === "list").pop();
  assert.ok(feelList.args[0].includes("call the bank"), "echoes their words");
  assert.ok(feelList.args[2].some((r) => r.title === "Anxious"));
  await handleInbound(d, { phone: PHONE, msg: tap("type"), now: t0 });
  await handleInbound(d, { phone: PHONE, msg: text("honestly a bit nervous"), now: t0 });
  const moveList = wa.sent.filter((m) => m.type === "list").pop();
  const pro = M.moves[3].en[M.proIdx[3][1]];
  assert.equal(moveList.args[2][0].title, pro, "call × anxious pro move first");
  await handleInbound(d, { phone: PHONE, msg: tap(`opt:${pro}`), now: t0 });
  assert.equal(db.entries.length, 1);
  assert.equal(db.entries[0].avoiding, "I need to call the bank about my card");
  const go = wa.sent.filter((m) => m.type === "text" || m.type === "buttons").map((m) => JSON.stringify(m.args)).join(" ");
  assert.ok(go.includes(JSON.stringify(M.cues[1].en).slice(1, 20)), "anxious cue, not the default");
  assert.equal(new Date(db.users.get(PHONE).followup_due_at) - t0, timingFor(pro).min * 60e3);

  // returning user, idle, types in formal Arabic
  const db2 = memDb(), wa2 = recorder(), d2 = { db: db2, wa: wa2 };
  await handleInbound(d2, { phone: PHONE, msg: text("مرحبا"), now: t0 });
  assert.equal(db2.users.get(PHONE).state, "ask_avoid", "a greeting still gets the list");
  await db2.updateUser(PHONE, { state: "idle", draft: {} });
  await handleInbound(d2, { phone: PHONE, msg: text("تجديد الهوية"), now: t0 });
  u = db2.users.get(PHONE);
  assert.equal(u.state, "ask_feel");
  assert.ok(wa2.sent.pop().args[0].startsWith("«تجديد الهوية»"));

  // commands still win over keywords; prefill + ref still lands on the list
  const db3 = memDb(), wa3 = recorder(), d3 = { db: db3, wa: wa3 };
  await handleInbound(d3, { phone: PHONE, msg: text("Reset [sara]"), now: t0 });
  assert.equal(db3.users.get(PHONE).state, "ask_avoid");
  await db3.updateUser(PHONE, { state: "idle" });
  await handleInbound(d3, { phone: PHONE, msg: text("time"), now: t0 });
  assert.notEqual(db3.users.get(PHONE).state, "ask_feel");
});

test("a greeting or the landing prefill mid-reset starts over, in both languages; it is never saved as what they avoid", async () => {
  for (const again of ["Reset", "Reset [sara]", "hi", "Hello!", "ابدأ Reset [sara]", "مرحبًا", "السلام عليكم"]) {
    for (const state of ["ask_avoid", "ask_feel", "ask_move", "ask_blocker"]) {
      const db = memDb(), wa = recorder(), d = { db, wa };
      await handleInbound(d, { phone: PHONE, msg: text("hi"), now: t0 });
      await db.updateUser(PHONE, { state, draft: { avoiding: "x", mind: "y" } });
      await handleInbound(d, { phone: PHONE, msg: text(again), now: t0 });
      const u = db.users.get(PHONE);
      assert.equal(u.state, "ask_avoid", `${again} in ${state}`);
      assert.deepEqual(u.draft, {}, `${again} in ${state}`);
      assert.equal(db.entries.length, 0);
    }
  }
  // Their own words still count as an answer, even if they start with a greeting word.
  const db = memDb(), wa = recorder(), d = { db, wa };
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: t0 });
  await handleInbound(d, { phone: PHONE, msg: text("Reset my bank password"), now: t0 });
  assert.equal(db.users.get(PHONE).state, "ask_feel");
  assert.equal(db.users.get(PHONE).draft.avoiding, "Reset my bank password");
});

test("asking for 'plans' right after the paywall always gets the links (only the automatic paywall is limited to once an hour)", async () => {
  const db = memDb(), wa = recorder(), d = { db, wa };
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: t0 });
  const late = new Date(t0.getTime() + 8 * 864e5);
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: late });
  for (const msg of [text("plans"), tap("plans"), text("اشتراك")]) {
    const before = wa.sent.length;
    await handleInbound(d, { phone: PHONE, msg, now: new Date(late.getTime() + 60e3) });
    const got = wa.sent.slice(before).filter((m) => m.type === "text" && m.args[0].includes("client_reference_id="));
    assert.equal(got.length, 1);
  }
  const before = wa.sent.length;
  await handleInbound(d, { phone: PHONE, msg: text("hello"), now: new Date(late.getTime() + 120e3) });
  assert.equal(wa.sent.length, before, "automatic paywall still at most once an hour");
});

test("tick: one number that can't be messaged doesn't stop anyone else's follow-up, trial reminder or daily reminder, and isn't retried every minute", async () => {
  process.env.WHATSAPP_NUDGE_TEMPLATE = "reset_daily_reminder";
  process.env.WHATSAPP_TRIAL_TEMPLATE = "reset_trial_ending";
  const err = console.error; console.error = () => {};
  try {
    const BAD = "971500000666", GOOD = "971500000777";
    const db = memDb(), rec = recorder();
    let badTries = 0;
    const guard = (f) => async (to, ...a) => { if (to === BAD) { badTries++; throw new Error("WhatsApp send 400"); } return f(to, ...a); };
    const wa = { sent: rec.sent };
    for (const k of ["text", "list", "buttons", "template", "image"]) wa[k] = guard(rec[k]);
    const now = new Date("2026-11-23T05:00:00Z"); // 09:00 Dubai
    for (const phone of [BAD, GOOD]) {
      const e = await db.insertEntry({ profile_id: `wa_${phone}`, move: "m" });
      await db.createUser({
        phone, profile_id: `wa_${phone}`, lang: "en", state: "idle", draft: {}, sub_status: "trial",
        trial_ends_at: new Date(now.getTime() + 12 * 36e5).toISOString(), trial_reminded: false,
        last_inbound_at: new Date(now.getTime() - 3 * 864e5).toISOString(), nudge_hour: 9,
        followup_due_at: now.toISOString(), followup_entry_id: String(e.id),
      });
    }
    const r = await tick({ db, wa }, now);
    assert.deepEqual([r.followups, r.trialReminders, r.nudges], [1, 1, 1]);
    assert.equal(r.failed, 3);
    assert.equal(rec.sent.filter((m) => m.to === GOOD).length, 3);
    for (let i = 1; i <= 5; i++) await tick({ db, wa }, new Date(now.getTime() + i * 60e3));
    assert.equal(badTries, 3, "no retry every minute");
    assert.equal(rec.sent.length, 3, "and no duplicates for the good number");
    // Retried later: an hour on, the trial reminder is tried again.
    await tick({ db, wa }, new Date(now.getTime() + 61 * 60e3));
    assert.equal(badTries, 4);
  } finally {
    console.error = err;
    delete process.env.WHATSAPP_NUDGE_TEMPLATE;
    delete process.env.WHATSAPP_TRIAL_TEMPLATE;
  }
});

test("supabase/go_live_all.sql holds the current text of every WhatsApp migration", async () => {
  const fs = require("fs"), path = require("path");
  const dir = path.join(__dirname, "../supabase");
  const all = fs.readFileSync(path.join(dir, "go_live_all.sql"), "utf8");
  const files = fs.readdirSync(path.join(dir, "migrations")).filter((f) => /_wa_|_whatsapp|_entries_/.test(f));
  assert.ok(files.length >= 7);
  for (const f of files) assert.ok(all.includes(fs.readFileSync(path.join(dir, "migrations", f), "utf8").trim()), `${f} is missing or changed: rebuild go_live_all.sql`);
});

// entries.waited_days migrated: same in-memory db plus the one extra read.
function memDbWaited() {
  const db = memDb();
  db.waitedDays = async (pid, since) =>
    db.entries.filter((e) => e.profile_id === pid && e.waited_days != null && (!since || e.created_at >= since)).map((e) => e.waited_days);
  return db;
}
const resetAndKeep = async (d, now) => {
  await handleInbound(d, { phone: PHONE, msg: text("reset"), now });
  for (const id of ["opt:Work", "opt:A message", "opt:Send it"]) await handleInbound(d, { phone: PHONE, msg: tap(id), now });
  const e = d.db.entries[d.db.entries.length - 1];
  await handleInbound(d, { phone: PHONE, msg: tap(`fu:confirmed:${e.id}`), now });
  return e;
};

test("after a kept move: one optional 'how long had it waited?' tap; the answer adds up and a second tap changes nothing", async () => {
  const db = memDbWaited(), wa = recorder();
  const d = { db, wa };
  const e1 = await resetAndKeep(d, t0);
  const ask = wa.sent[wa.sent.length - 1];
  assert.equal(ask.type, "buttons");
  assert.match(ask.args[0], /how long had this been waiting/);
  assert.deepEqual(ask.args[1].map((b) => b.id), [`wt:d:${e1.id}`, `wt:w:${e1.id}`, `wt:m:${e1.id}`]);
  assert.ok(ask.args[1].every((b) => b.title.length <= 20));
  await handleInbound(d, { phone: PHONE, msg: tap(`wt:w:${e1.id}`), now: t0 });
  assert.equal(db.entries[0].waited_days, 14);
  assert.match(wa.sent[wa.sent.length - 1].args[0], /cleared so far: about 2 weeks/);
  const n = wa.sent.length;
  await handleInbound(d, { phone: PHONE, msg: tap(`wt:w:${e1.id}`), now: t0 });
  assert.equal(wa.sent.length, n, "double tap sends nothing");
  const e2 = await resetAndKeep(d, t0);
  await handleInbound(d, { phone: PHONE, msg: tap(`wt:m:${e2.id}`), now: t0 });
  assert.match(wa.sent[wa.sent.length - 1].args[0], /about 2 months/); // 14 + 60 = 74 days
});

test("'Not yet' gets no wait question; without the waited_days column nothing is asked and the flow is unchanged", async () => {
  const db = memDbWaited(), wa = recorder();
  const d = { db, wa };
  await handleInbound(d, { phone: PHONE, msg: text("reset"), now: t0 });
  for (const id of ["opt:Work", "opt:A message", "opt:Send it"]) await handleInbound(d, { phone: PHONE, msg: tap(id), now: t0 });
  await handleInbound(d, { phone: PHONE, msg: tap(`fu:slipped:${db.entries[0].id}`), now: t0 });
  assert.ok(!wa.sent.some((m) => /waiting/.test(m.args[0] || "")));
  const db2 = memDb(), wa2 = recorder();
  db2.waitedDays = async () => { throw new Error('column "waited_days" does not exist'); };
  await resetAndKeep({ db: db2, wa: wa2 }, t0);
  assert.ok(!wa2.sent.some((m) => /waiting/.test(m.args[0] || "")));
});

test("trial-end recap says how much waiting they cleared, in English and formal Arabic", async () => {
  process.env.PAY_LINK_MONTHLY = "https://buy.stripe.com/m";
  const db = memDbWaited(), wa = recorder();
  const d = { db, wa };
  const e = await resetAndKeep(d, t0);
  await handleInbound(d, { phone: PHONE, msg: tap(`wt:m:${e.id}`), now: t0 });
  const n = wa.sent.length;
  await handleInbound(d, { phone: PHONE, msg: text("hi"), now: new Date(t0.getTime() + 8 * 864e5) });
  assert.match(wa.sent[n].args[0], /1 reset, 1 move kept\.\nThings you cleared had been waiting about 2 months in total/);
  const { T } = require("../api/_lib/copy");
  assert.equal(T.ar.span(3), "نحو 3 أيام");
  assert.equal(T.ar.span(14), "نحو أسبوعين");
  assert.equal(T.ar.span(60), "نحو شهرين");
  assert.equal(T.ar.span(400), "نحو 13 شهرًا");
  assert.equal(T.ar.span(1), "نحو يوم");
  assert.equal(T.en.span(7), "about 7 days");
  assert.equal(T.en.span(42), "about 6 weeks");
});

// Weekly receipt: Friday 27 Nov 2026, 09:00 Dubai (the default reminder hour).
const FRI = new Date("2026-11-27T05:00:00Z");

test("Friday receipt inside 24h: replaces the reminder, counts this week's kept moves + waiting, once", async () => {
  const db = memDbWaited(), wa = recorder();
  const d = { db, wa };
  const old = await resetAndKeep(d, new Date("2026-11-19T06:00:00Z")); // 8 days before: not this week
  await handleInbound(d, { phone: PHONE, msg: tap(`wt:m:${old.id}`), now: new Date("2026-11-19T06:00:00Z") });
  await db.updateUser(PHONE, { sub_status: "active" }); // the trial from the 19th is over: a payer
  const thu = new Date("2026-11-26T10:00:00Z"); // Thursday 14:00 Dubai, 19h before
  const e = await resetAndKeep(d, thu);
  await handleInbound(d, { phone: PHONE, msg: tap(`wt:w:${e.id}`), now: thu });
  await resetAndKeep(d, thu); // second kept, no wait answer
  await db.updateUser(PHONE, { nudge_hour: 9 }); // smart moments moved it to 14:00; pin the Friday slot
  const n = wa.sent.length;
  assert.equal((await tick(d, FRI)).nudges, 1);
  assert.equal(wa.sent.length, n + 1, "one message, not receipt + reminder");
  const m = wa.sent[n];
  assert.equal(m.type, "buttons");
  assert.match(m.args[0], /finished this week: 2\.\nThey had been waiting about 2 weeks in total/);
  assert.deepEqual(m.args[1].map((b) => b.id), ["start", "calm"]);
  assert.equal((await tick(d, FRI)).nudges, 0, "once");
});

test("Friday receipt outside 24h uses reset_weekly_summary; no wait answers → 'not recorded'; nothing kept → normal reminder", async () => {
  process.env.WHATSAPP_NUDGE_TEMPLATE = "reset_daily_reminder";
  process.env.WHATSAPP_RECEIPT_TEMPLATE = "reset_weekly_summary";
  try {
    const db = memDb(), wa = recorder();
    const d = { db, wa };
    await resetAndKeep(d, new Date("2026-11-24T06:00:00Z")); // Tuesday; window closed by Friday
    await tick(d, FRI);
    const m = wa.sent[wa.sent.length - 1];
    assert.equal(m.type, "template");
    assert.deepEqual(m.args.slice(0, 3), ["reset_weekly_summary", "en", { body: ["1", "not recorded"], buttons: ["start"] }]);

    // Only a slipped move this week: the normal reminder template.
    const db2 = memDb(), wa2 = recorder();
    const d2 = { db: db2, wa: wa2 };
    await handleInbound(d2, { phone: PHONE, msg: text("reset"), now: new Date("2026-11-24T06:00:00Z") });
    for (const id of ["opt:Work", "opt:A message", "opt:Send it"]) await handleInbound(d2, { phone: PHONE, msg: tap(id), now: new Date("2026-11-24T06:00:00Z") });
    await handleInbound(d2, { phone: PHONE, msg: tap(`fu:slipped:${db2.entries[0].id}`), now: new Date("2026-11-24T06:00:00Z") });
    await tick(d2, FRI);
    assert.equal(wa2.sent[wa2.sent.length - 1].args[0], "reset_daily_reminder");

    // Receipt template not configured: the normal reminder, never a broken send.
    delete process.env.WHATSAPP_RECEIPT_TEMPLATE;
    const db3 = memDb(), wa3 = recorder();
    await resetAndKeep({ db: db3, wa: wa3 }, new Date("2026-11-24T06:00:00Z"));
    await tick({ db: db3, wa: wa3 }, FRI);
    assert.equal(wa3.sent[wa3.sent.length - 1].args[0], "reset_daily_reminder");
  } finally {
    delete process.env.WHATSAPP_NUDGE_TEMPLATE;
    delete process.env.WHATSAPP_RECEIPT_TEMPLATE;
  }
});

test("Friday receipt still goes if they already came by today; other days stay a normal reminder; Arabic is formal", async () => {
  const db = memDbWaited(), wa = recorder();
  const d = { db, wa };
  await resetAndKeep(d, new Date("2026-11-27T03:00:00Z")); // Friday 07:00 Dubai
  const n = wa.sent.length;
  await tick(d, FRI);
  assert.equal(wa.sent.length, n + 1);
  assert.match(wa.sent[n].args[0], /weekly Reset summary/);
  // Thursday: no receipt even with kept moves.
  const dbT = memDbWaited(), waT = recorder();
  await resetAndKeep({ db: dbT, wa: waT }, new Date("2026-11-25T10:00:00Z"));
  await tick({ db: dbT, wa: waT }, new Date("2026-11-26T05:00:00Z"));
  assert.match(waT.sent[waT.sent.length - 1].args[0], /Anything you're avoiding/);
  const { T } = require("../api/_lib/copy");
  assert.equal(T.ar.weekly(3, "نحو أسبوعين"), "ملخصك الأسبوعي في Reset.\n\nعدد الأمور المؤجلة التي أنجزتها هذا الأسبوع: 3.\nوكانت مؤجلة نحو أسبوعين في مجموعها.\n\nهل أنت مستعد للخطوة التالية؟");
  assert.ok(!/\n\nوكانت/.test(T.ar.weekly(1, null)) && !/waiting/.test(T.en.weekly(1, null)));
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
