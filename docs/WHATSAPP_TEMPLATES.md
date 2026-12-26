# WhatsApp message templates — submit these to Meta

Reset only needs templates for messages sent **more than 24 hours after the user's last message**.
Everything else (the 3-tap reset, the 5-minute check, plans, paywall) is free-form inside the 24h window.

Three templates (the third is optional). All are written to qualify as **Utility** (tied to something the user set up:
their daily reminder, their trial, a summary of their own account activity). No offers, no prices, no links, no "don't miss", no emojis —
those push Meta to re-categorise a template as Marketing (about 3x the price in the UAE).

Where: Meta Business Suite → WhatsApp Manager → Message templates → Create template.
Create each template **twice under the same name**: once in English (`en`), once in Arabic (`ar`).
The code picks the language from the user's setting.

---

## 1. `reset_daily_reminder`

- Category: **Utility**
- Type: Default (text), with one **Quick reply** button
- Variables: none
- Vercel env var after approval: `WHATSAPP_NUDGE_TEMPLATE=reset_daily_reminder`

**English (en)**

Body:
```
Your daily Reset reminder. When you're ready, tap below to take today's first small step.
```
Footer:
```
Reply "no reminders" to turn this off
```
Quick reply button: `Reset now`

**Arabic (ar)**

Body:
```
هذا تذكيرك اليومي من Reset. عندما تكون مستعدًا، اضغط على الزر أدناه لتبدأ أول خطوة صغيرة اليوم.
```
Footer:
```
أرسل "إيقاف التذكير" لإيقاف هذه الرسالة
```
Quick reply button: `ابدأ الآن`

How it works in code: sent at 09:00 Dubai only to users who have access and haven't written in 24h.
The button's payload is set to `start` at send time, so a tap opens the first question.

---

## 2. `reset_trial_ending`

- Category: **Utility**
- Type: Default (text), with one **Quick reply** button
- Variables: `{{1}}` = trial end date. Sample for review: `27 Nov` (Arabic sample: `27 نوفمبر`)
- Vercel env var after approval: `WHATSAPP_TRIAL_TEMPLATE=reset_trial_ending`

**English (en)**

Body:
```
Your Reset free trial ends on {{1}}. Tap below to see your plan options. Nothing is charged unless you choose a plan.
```
Quick reply button: `See plans`

**Arabic (ar)**

Body:
```
تنتهي تجربتك المجانية في Reset بتاريخ {{1}}. اضغط على الزر أدناه للاطلاع على خيارات الاشتراك. لن تُخصم منك أي رسوم ما لم تختر اشتراكًا.
```
Quick reply button: `عرض الخيارات`

How it works in code: sent once, in the last 24h of the trial, only if the user hasn't written in 24h
(otherwise a normal message with the link goes instead). The button payload is `plans`; the tap opens
a free 24h window and Reset replies with the monthly and yearly Stripe links. Links are kept out of the
template on purpose — a payment link in a template is the fastest way to get re-categorised as Marketing.

---

## 3. `reset_weekly_summary` (optional — the Friday receipt)

- Category: **Utility** (a summary of the user's own account activity)
- Type: Default (text), with one **Quick reply** button
- Variables: `{{1}}` = number of things finished this week (a plain number). Sample: `2`.
  `{{2}}` = how long they had waited in total. Sample: `about 3 weeks` (Arabic sample: `نحو 3 أسابيع`).
  If they didn't answer the "how long had it waited?" tap this week, the code sends `not recorded` / `غير مسجّلة`.
- Vercel env var after approval: `WHATSAPP_RECEIPT_TEMPLATE=reset_weekly_summary`

**English (en)**

Body:
```
Your weekly Reset summary.

Things you had been putting off and finished this week: {{1}}.
Total time they had been waiting: {{2}}.

Tap below when you're ready for the next one.
```
Footer:
```
Reply "no reminders" to turn this off
```
Quick reply button: `Reset now`

**Arabic (ar)**

Body:
```
ملخصك الأسبوعي في Reset.

عدد الأمور المؤجلة التي أنجزتها هذا الأسبوع: {{1}}.
مجموع مدة تأجيلها: {{2}}.

اضغط على الزر أدناه متى كنت مستعدًا للخطوة التالية.
```
Footer:
```
أرسل "إيقاف التذكير" لإيقاف هذه الرسالة
```
Quick reply button: `ابدأ الآن`

How it works in code: on **Fridays** (end of the UAE work week), at the user's reminder hour, it **replaces**
that day's reminder — one message, not two. Only for users who finished at least one thing in the last 7 days
and still have reminders on; nothing finished → the normal reminder. Inside the 24h window the same summary goes
as a free normal message (also when they already reset earlier that day); outside it, this template.
Not configured → the normal reminder, nothing breaks. The numbers are written as plain digits so the Arabic needs
no singular/dual/plural forms. The body neither starts nor ends with a variable (Meta rejects that).
Why: proof of value every week, not only at the paywall — the strategy review's #1 weakness was "value not measurable".
Cost if Meta calls it Marketing: 4–5 a month × ~AED 0.18 = under AED 1 per quiet user per month.

---

## If Meta re-categorises one as Marketing

It can happen, especially to the daily reminder (Meta reads "daily nudge" as engagement).
- It still works; it just costs ~AED 0.18 instead of ~0.06 per message.
- Worst case cost: 30 reminders/month × 0.18 = ~AED 5.5 per user/month out of 29 — and only for users
  who have gone quiet for 24h+. Users who reset every day never trigger a template.
- Marketing templates also need the user to have opted in; the welcome message now says
  "one short reminder a day, at 9 AM at first, then at the hour you usually get stuck — reply 'time' to choose, 'no reminders' to turn it off", which covers that. The template text is time-neutral, so it fits any hour.
- Do not appeal by adding fake transactional wording. If it stays Marketing, decide whether quiet users
  should get a reminder every day or only every 2–3 days (Omnia's call; it's a one-line change).

## Not needed yet
- Authentication templates (no logins over WhatsApp).
- A payment-confirmed template: Stripe redirects to "Go back to WhatsApp", and the user's next message
  is inside the window.
