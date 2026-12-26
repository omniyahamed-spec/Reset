# Reset on WhatsApp — setup

The code is on main (PR #11, merged 24 Nov). These steps connect your accounts. Do them in order.
After each step, open the status page (step 6) — it tells you what's done and the exact next fix.
Until step 4 is done, the site shows "Opening soon" instead of the WhatsApp button.

Tests (no accounts needed): `node tests/whatsapp.test.js`

## 1. Supabase (2 minutes)
SQL Editor → New query → paste all of `supabase/go_live_all.sql` → Run. One paste covers every table and column the bot needs, whatever you ran before; it's safe to run again and changes no user data.

It should finish by listing "whatsapp rows are server only" for `entries` and `profiles`: without that, the website's public key can read what WhatsApp users avoid, so **do this before any real user joins**. After your own phone test, the status page re-checks it from the outside ("WhatsApp answers are private").

(The single steps are in `supabase/migrations/`; you don't need them if you ran the file above.)

Then run this (replace CRON_SECRET_HERE with the same value you put in Vercel, step 4):

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule(
  'reset-whatsapp-tick',
  '* * * * *',
  $$ select net.http_get(url := 'https://reset-cjii.vercel.app/api/tick?key=CRON_SECRET_HERE') $$
);
```

## 2. Meta (WhatsApp) — from zero
Written for: business portfolio "Reset 100" exists, no Facebook account, no developer app yet.

### 2a. Before anything: which phone number (decide this first — it is hard to undo)
Reset's code talks to Meta's Cloud API directly. A number connected that way **cannot also be on WhatsApp on a phone**.
- **Your personal number (normal WhatsApp app):** Meta will make you delete that WhatsApp account first. You lose its chats, groups and backups on that number, and you can no longer use WhatsApp on it from your phone. Not recommended.
- **"Coexistence" (keep using the app + the API on one number):** only works with the **WhatsApp Business app** (not personal WhatsApp), the number must have been active there 7+ days, and onboarding goes through a Meta tech partner / BSP (paid, and their API is not the one Reset's code calls). Not worth it at 0 users.
- **Recommended: a new number only for Reset** — a cheap prepaid SIM or eSIM (du / Etisalat / Virgin) that has never been on WhatsApp, or has its WhatsApp deleted. It only needs to receive one SMS or voice call for the code. Keep the SIM active (top it up) — it is your bot's identity.
- **You don't need to decide today to test:** Meta gives every new app a free test number. You can do the full phone test (step 5) with it; it can only message up to 5 numbers you add. Add your real number later (2e).

### 2b. Facebook account + developer account (10 min)
1. Meta's developer registration requires being logged into a **Facebook account**. Create one with your real name (facebook.com → Create new account). It can stay empty and private.
2. Business portfolio: business.facebook.com → make sure your new Facebook account is an **admin** of "Reset 100" (if you created the portfolio with another login, add this account under Business settings → People).
3. developers.facebook.com → Get started → accept terms → verify your phone and email → occupation: Developer.

### 2c. Create the app (5 min)
1. developers.facebook.com → My Apps → **Create app**.
2. Use case: **Connect with customers through WhatsApp**. App name: `Reset`. Business portfolio: **Reset 100**.
3. Open the app → WhatsApp → **API Setup**. Meta creates a test number and a WhatsApp Business Account for you.
4. Under **To**, add your own number and confirm the code WhatsApp sends you.

### 2d. Copy the keys into Vercel (step 4 table)
- API Setup → **Phone number ID** → `WHATSAPP_PHONE_NUMBER_ID`
- API Setup → **WhatsApp Business Account ID** → `WHATSAPP_BUSINESS_ACCOUNT_ID`
- API Setup → **Generate access token** → `WHATSAPP_TOKEN` (lasts 24h — fine for the first test only; make the permanent one below the same day)
- App settings → Basic → **App secret** (Show) → `WHATSAPP_APP_SECRET`
- App settings → Basic → **Privacy Policy URL** `https://reset-cjii.vercel.app/?privacy`, **Terms of Service URL** `https://reset-cjii.vercel.app/?terms`, category, app icon → Save.

**Permanent token** (otherwise the bot goes silent after 24h):
business.facebook.com → Settings → Users → **System users** → Add → name `reset-bot`, role **Admin** → Assign assets: the app `Reset` (full control) and the WhatsApp account (full control) → **Generate token** → app `Reset`, expiry **Never**, permissions `whatsapp_business_messaging` + `whatsapp_business_management` → copy it into `WHATSAPP_TOKEN` (replace the 24h one) → Vercel → Redeploy the newest deployment.

### 2e. Webhook (after the Vercel variables are saved and redeployed)
App → WhatsApp → **Configuration** → Webhook → Edit:
- Callback URL: `https://reset-cjii.vercel.app/api/whatsapp`
- Verify token: any phrase you choose = the same phrase in `WHATSAPP_VERIFY_TOKEN`
- Verify and save → **Manage** → subscribe to **messages**.
If "Verify" fails: the Vercel variable isn't saved yet or you didn't redeploy.

Now do step 5 (send "hi" to the **test number** from your phone). When that works, continue.

### 2f. Your real Reset number (when you have the SIM)
1. App → WhatsApp → API Setup → **Add phone number** → display name **Reset** (it should clearly match your business; if Meta rejects it, use `Reset 100`), category, then verify by SMS/voice.
2. Copy the new number's **Phone number ID** into `WHATSAPP_PHONE_NUMBER_ID`, and the number (digits only, `9715…`) into `REACT_APP_WHATSAPP_NUMBER` → Redeploy.
3. WhatsApp Manager (business.facebook.com → WhatsApp accounts) → **Payment method**: add a card. Replies within 24h of the user's message are free; the card is only charged for the approved templates (reminders / trial-ending) sent after 24h of silence.
4. Submit the three templates from [WHATSAPP_TEMPLATES.md](WHATSAPP_TEMPLATES.md) (category **Utility**), each in English and Arabic.
5. Send "hi" from your personal phone to the new number. `/api/status?key=…` should no longer warn "Meta's test number".

Without business verification Meta still lets you start conversations with a limited number of people per day; that is far above what Reset needs for the first 20 users. Do verification later (Business settings → Security centre) — it needs a trade licence or similar document.

## 3. Stripe
- Product "Reset" with two prices: 29 AED / month, 249 AED / year.
- Payment Links → one per price → `PAY_LINK_MONTHLY`, `PAY_LINK_YEARLY`. After payment: "Show confirmation page" → "You're in. Go back to WhatsApp."
- Settings → Billing → Customer portal → activate → copy the login link → `STRIPE_PORTAL_URL`
- Developers → Webhooks → add endpoint `https://reset-cjii.vercel.app/api/stripe-webhook`, events: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted` → signing secret → `STRIPE_WEBHOOK_SECRET`

## 4. Vercel
Project reset-cjii → Settings → Environment Variables (Production), then Redeploy:

| Name | Where from |
|---|---|
| WHATSAPP_TOKEN | Meta, step 2 |
| WHATSAPP_PHONE_NUMBER_ID | Meta, step 2 |
| WHATSAPP_VERIFY_TOKEN | your phrase |
| WHATSAPP_APP_SECRET | Meta, step 2 |
| SUPABASE_SERVICE_ROLE_KEY | Supabase → Settings → API → service_role (secret) |
| PAY_LINK_MONTHLY / PAY_LINK_YEARLY | Stripe, step 3 |
| STRIPE_PORTAL_URL | Stripe, step 3 |
| STRIPE_WEBHOOK_SECRET | Stripe, step 3 |
| CRON_SECRET | a long random string (same as in the step 1 SQL) |
| REACT_APP_WHATSAPP_NUMBER | the WhatsApp number, digits only, e.g. 9715XXXXXXXX |
| REACT_APP_CONTACT_EMAIL | optional: email shown on the Privacy and Terms pages |
| WHATSAPP_BUSINESS_ACCOUNT_ID | optional: Meta → WhatsApp → API Setup → WhatsApp Business Account ID; lets the status page check templates and the webhook subscription |

After Meta approves the message templates (exact text in docs/WHATSAPP_TEMPLATES.md — submit them on day 1, approval can take hours to days):
`WHATSAPP_NUDGE_TEMPLATE=reset_daily_reminder`, `WHATSAPP_TRIAL_TEMPLATE=reset_trial_ending`, `WHATSAPP_RECEIPT_TEMPLATE=reset_weekly_summary` (optional: the Friday receipt).
Without them Reset still works; it just can't reach people who've been quiet for 24h+.

## 5. Test
Send "hi" to the number from your phone. You should get the welcome and the first question.

### 5b. Money test (5 minutes, do it once before sending Reset to anyone)
Nobody can be your first payer until this has worked once. You don't need to wait 7 days: "plans" works during the trial.
1. In your Reset chat send **plans** (Arabic: **اشتراك**). You get both Payment Links; each ends in `client_reference_id=wa_…`. If you see "(link coming soon)", `PAY_LINK_MONTHLY` / `PAY_LINK_YEARLY` aren't set in Vercel.
2. Tap the 29 AED / month link and pay with your own card (live mode, a real 29 AED).
3. Within a minute the bot says **"You're in. Reset is yours."** No message? Stripe → Developers → Webhooks → your endpoint → the latest `checkout.session.completed`: 400 = wrong `STRIPE_WEBHOOK_SECRET` (must start `whsec_`), 404 = wrong URL; "unknown-user" in the response = the link lost `client_reference_id`.
4. `/api/status?key=…` now shows **Paying: 1**.
5. Undo: Stripe → Payments → the 29 AED → Refund; then Customers → you → cancel the subscription now. The bot says "Your Reset subscription has ended." (Stripe keeps its processing fee on refunds, about AED 1–2.)
6. Send **plans** again: you get the links again, so a lapsed user can come back.

## 6. Check everything in one place
Open `https://reset-cjii.vercel.app/api/status?key=CRON_SECRET_HERE` (your CRON_SECRET).
- Green/red list of every step, with the exact fix for anything red, and "Next:" at the top.
- Catches the usual mistakes: expired 24h Meta token, test-mode Stripe links, `sk_…` pasted instead of `whsec_…`, landing number ≠ Meta number, Meta's test number (max 5 recipients), pg_cron not running, missing tables, templates not approved or re-categorised Marketing.
- Below it: the WhatsApp funnel (users, joined/active last 7 days, in trial, trial ended unpaid, paying, resets and "still done" in the last 7 days). Paste it (or `&format=json`) to the co-founder run so decisions use real numbers.
- "Live site = latest merge": red when Vercel missed a merge, so you aren't testing old code. Fix: Vercel → reset-cjii → Deployments → Create Deployment → `main`. "Redeploy" on an old deployment rebuilds the old code; use it only after changing environment variables, and only on the newest deployment.
- Before CRON_SECRET is set, it only lists missing settings. It never shows secrets or phone numbers.

## Landing page links (for outreach)
- English: `https://reset-cjii.vercel.app/` · Arabic: `https://reset-cjii.vercel.app/?lang=ar` (Arabic phones get Arabic automatically).
- The Arabic page opens WhatsApp with "ابدأ Reset", so the bot answers in Arabic from the first message.
- Printable QR poster: `/?qr` (English) or `/?qr&lang=ar` — print or screenshot for events and flyers.
- Link previews (WhatsApp, LinkedIn) use `public/og.png` and the title in `public/index.html`.
- **Who brought whom: add `?ref=<name>` to every link you send.** Use one ref per person or channel you recruit through: `https://reset-cjii.vercel.app/?ref=sara`, `/?lang=ar&ref=mona`, `/?ref=linkedin`, `/?qr&ref=gym-poster` (the poster QR keeps the ref). Letters, digits, `-` and `_`, max 24. The WhatsApp first message becomes `Reset [sara]`; the bot saves `sara` on that user and doesn't treat it as an answer. `/api/status` shows `by ref: sara: 3 joined, 1 paying · (direct): …`. In SQL: `select ref, count(*), count(*) filter (where sub_status='active') as paying from wa_users group by ref;`
- **Click-to-WhatsApp ads:** the bot saves the ad as the ref (`[ad-work]` from the ad's pre-filled message, or `ad-<last 12 digits of the ad id>` if the person deleted it). Copy, setup and decision rules: [ADS_CLICK_TO_WHATSAPP.md](ADS_CLICK_TO_WHATSAPP.md).
- Google Analytics events: `start_whatsapp` (lang, top/bottom button, ref), `share_click`, `switch_lang`. GA → Reports → Engagement → Events.
