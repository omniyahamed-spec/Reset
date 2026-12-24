// WhatsApp Cloud API webhook.
// GET  -> Meta's one-time verification (hub.challenge).
// POST -> incoming messages; each one runs the Reset conversation.
const { db } = require("./_lib/db");
const { wa } = require("./_lib/wa");
const { handleInbound } = require("./_lib/flow");
const { detectLang } = require("./_lib/copy");
const { rawBody, metaSignatureOk } = require("./_lib/http");

/** Meta message -> { kind, text, id, adId? } */
function normalize(m) {
  const msg = normalizeBody(m);
  // Click-to-WhatsApp ad: the first message carries referral.source_id (the ad's id), even
  // when the person edited the ad's pre-filled text. Used for per-ad starts/payers.
  const r = m.referral;
  if (r && r.source_type === "ad" && r.source_id) msg.adId = String(r.source_id);
  return msg;
}

function normalizeBody(m) {
  if (m.type === "text") return { kind: "text", text: m.text && m.text.body };
  if (m.type === "interactive") {
    const r = m.interactive.button_reply || m.interactive.list_reply || {};
    return { kind: "reply", id: r.id, text: r.title };
  }
  if (m.type === "button") return { kind: "reply", id: m.button && m.button.payload, text: m.button && m.button.text };
  if (m.type === "audio") return { kind: "voice" };
  return { kind: "other", text: "" };
}

module.exports = async (req, res) => {
  if (req.method === "GET") {
    const q = req.query || {};
    if (q["hub.mode"] === "subscribe" && q["hub.verify_token"] === process.env.WHATSAPP_VERIFY_TOKEN) {
      res.status(200).send(q["hub.challenge"]);
    } else {
      res.status(403).send("Forbidden");
    }
    return;
  }
  if (req.method !== "POST") return res.status(405).send("Method not allowed");

  const raw = await rawBody(req);
  if (!metaSignatureOk(raw, req.headers["x-hub-signature-256"], process.env.WHATSAPP_APP_SECRET)) {
    return res.status(401).send("Bad signature");
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return res.status(400).send("Bad JSON");
  }

  await processBody(body, { db, wa });
  // Always 200 so Meta doesn't retry the same message in a loop.
  res.status(200).send("ok");
};

// Meta delivers webhooks at least once: the same message can arrive twice (retries,
// slow replies). Without this, one tap could advance two steps or log two resets.
// Kept per warm server instance (no DB table needed); covers the common retry case.
const SEEN_MAX = 1000;
const seen = new Map();
function firstTime(id) {
  if (!id) return true;
  if (seen.has(id)) return false;
  seen.set(id, Date.now());
  if (seen.size > SEEN_MAX) seen.delete(seen.keys().next().value);
  return true;
}

// If anything breaks (database down, a table missing), the person still gets an answer
// instead of silence: silence on the first message reads as "this doesn't work".
const SNAG = {
  en: "Reset hit a snag on our side. Please send your message again in a minute.",
  ar: "واجه Reset عطلًا من جهتنا. أرسل رسالتك مرة أخرى بعد دقيقة من فضلك.",
};

async function processBody(body, deps, seenFn = firstTime) {
  const jobs = [];
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      const names = Object.fromEntries((v.contacts || []).map((c) => [c.wa_id, c.profile && c.profile.name]));
      for (const m of v.messages || []) {
        if (!seenFn(m.id)) continue;
        const msg = normalize(m);
        jobs.push(
          handleInbound(deps, { phone: m.from, name: names[m.from], msg }).catch(async (e) => {
            console.error("handleInbound failed", e.message);
            try {
              await deps.wa.text(m.from, SNAG[detectLang(msg.text)]);
            } catch (e2) {
              console.error("snag reply failed", e2.message);
            }
          })
        );
      }
    }
  }
  await Promise.all(jobs);
}

module.exports.normalize = normalize;
module.exports.processBody = processBody;
module.exports.firstTime = firstTime;
module.exports.SNAG = SNAG;
