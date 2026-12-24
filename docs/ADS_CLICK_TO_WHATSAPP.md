# Click-to-WhatsApp ad test: copy, setup, what to read

The one test from the strategy review: does a paid ad bring **strangers** who do 3+ resets and pay?
Two ads, one difference (the hook). Budget 1,000 AED total, 500 per ad, run until both have spent.

**Only start after:** go_live_all.sql pasted, `/api/status?key=…` green, your own phone test passed (hi → reset → Done → "plans" shows both pay links), and the card-at-trial decision made.

## Why Click-to-WhatsApp (not a link to the website)
- Tapping the ad opens a WhatsApp chat with the Reset number. No website step to lose people on.
- Meta: when someone messages you from a Click-to-WhatsApp ad, all messages for 72 hours are free (templates included), if you reply within 24 hours. The bot replies in seconds.
- The webhook now saves which ad each person came from (see "Reading the result").

## Setup in Meta Ads Manager (about 20 minutes)
1. Ads Manager → Create → objective **Engagement** → conversion location **Messaging apps** → **WhatsApp**. Pick the Reset business number.
2. Audience: United Arab Emirates, age 25–45, all genders, no interests (let Meta find people; interests add noise at 500 AED). Placements: Advantage+ (default).
3. Budget: 500 AED lifetime per ad set, 10–14 days. One ad set per hook so each gets its own 500.
4. Ad format: single image or a 6–10 s silent video (your own footage fits your content plan). No stock "productive person" photos; they read as any app.
5. **Message template → Pre-filled message** (what the person sends with one tap). This decides the bot's language and the ref:
   - Work ad, English: `Reset [ad-work]`
   - Work ad, Arabic: `ابدأ Reset [ad-work-ar]`
   - Life-admin ad, English: `Reset [ad-admin]`
   - Life-admin ad, Arabic: `ابدأ Reset [ad-admin-ar]`
   If someone deletes that text, the bot still saves the ad as `ad-` + the last 12 digits of the ad id (Ads Manager shows the ad id).
6. Leave the "greeting" off: the bot sends its own first question. Two greetings in a row looks broken.
7. Run English and Arabic as separate ads inside the same ad set (same hook), so the hook stays the only difference between ad sets.

Meta's ad review rejects claims about health outcomes and "before/after" promises; the copy below avoids both.

## Ad copy

### Hook A: Work
**Primary text (EN)**
> The email you keep not sending. The report you keep reopening.
> Tell Reset what you're avoiding, get one small move, start it now. Reset checks back when your timer ends.
> 3 taps on WhatsApp. 7 days free. No app.

**Headline (EN):** Send it in the next 10 minutes
**Button:** Send message

**Primary text (AR, formal)**
> البريد الذي تؤجّل إرساله، والتقرير الذي تفتحه ثم تغلقه.
> أخبر Reset بما تتجنبه، واحصل على خطوة صغيرة واحدة، وابدأ بها الآن. ويعود إليك Reset عند انتهاء المؤقّت.
> ثلاث ضغطات عبر واتساب. سبعة أيام مجانًا. دون تطبيق.

**Headline (AR):** أرسله خلال الدقائق العشر القادمة

### Hook B: Life admin
**Primary text (EN)**
> The renewal. The bill. The form you keep moving to tomorrow.
> Tell Reset what you're avoiding, get one small move, start it now. Reset checks back when your timer ends.
> 3 taps on WhatsApp. 7 days free. No app.

**Headline (EN):** Clear it before it costs you
**Button:** Send message

**Primary text (AR, formal)**
> التجديد، والفاتورة، والنموذج الذي تؤجّله إلى الغد.
> أخبر Reset بما تتجنبه، واحصل على خطوة صغيرة واحدة، وابدأ بها الآن. ويعود إليك Reset عند انتهاء المؤقّت.
> ثلاث ضغطات عبر واتساب. سبعة أيام مجانًا. دون تطبيق.

**Headline (AR):** أنجزه قبل أن يكلّفك

Rules kept on purpose: no "AI", no claims you can't show yet (user counts, results), one promise per ad, same body text in both hooks so only the first line and headline differ.

## Reading the result
- `/api/status?key=…` → **by ref**: `ad-work: N joined, M paying`, `ad-admin: …`. Joined = started a chat. Paying = active subscription.
- Per-ad resets in Supabase SQL editor:
  ```sql
  select u.ref, count(distinct u.phone) as people,
         count(e.*) as resets,
         count(distinct u.phone) filter (where (select count(*) from entries e2 where e2.profile_id = u.profile_id) >= 3) as did_3_plus,
         count(distinct u.phone) filter (where u.sub_status = 'active') as paying
  from wa_users u left join entries e on e.profile_id = u.profile_id
  where u.ref like 'ad-%'
  group by u.ref order by people desc;
  ```
- Ads Manager gives cost per conversation started. Cost per payer = ad spend ÷ paying.

## Decision rules (from the strategy review, strangers only)
| Measure | Bar | If it fails |
|---|---|---|
| Strangers who start (both ads) | 100+ | Fix the hook or the creative, not the product |
| Finish the first reset | 60%+ | Fix the first 3 taps |
| 3+ resets in the first week | 25%+ | Value is weak: work on follow-up and proof |
| "Very disappointed" at day 14 | 40%+ | Try the other hook's group |
| Paid | 5+ (no card) or 30%+ of trials (card) | Price or proof problem |
| Ad cost per payer | under ~84 AED | Ads can't scale it: grow through free channels |

Stop an ad early only if it has spent 250 AED with zero starts.
