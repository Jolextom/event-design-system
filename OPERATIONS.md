# Operations: payments, emails and event-day tools

Short reference for running an event on this platform. Environment variables go in
Vercel (Project → Settings → Environment Variables); a new value only takes effect after a redeploy.

## Environment variables

| Variable | Needed for |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | everything |
| `PAYSTACK_SECRET_KEY` | payments (`sk_test_…` while testing, `sk_live_…` for real money). The public key isn't used. |
| `RESEND_API_KEY` | all email |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | OPTIONAL but recommended. The address guests write to with a complaint or question. It becomes the Reply-To of platform emails and appears as "Questions or a problem? Reply to this email or write to …" in the email footers and on the receipt page. Emails go out from `noreply@…`, so without this, replies go nowhere. Anyone can see it: use an inbox you are happy to publish. Set in Vercel and redeploy. |
| `PLATFORM_FROM_ADDRESS` | OPTIONAL. The address the platform sends from when an event has no domain of its own. Defaults to `noreply@jolextom.com`. The domain must be verified in Resend. Change it here (Vercel > Settings > Environment Variables, then redeploy), no code change. |
| `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_APP_URL` | links inside emails (set both to your site, e.g. `https://maincharacterfest.vercel.app`) |
| `CHECKIN_REMINDER_SECRET` | OPTIONAL. Only for the pre-event "send everyone their QR again" page. Not needed: every ticket email already carries the QR. |
| `RECONCILE_SECRET` | OPTIONAL. Only for the backup page that completes orders paid at Paystack but never finished (needed only if the webhook ever misses one). |

## Paystack webhook (do this before taking real payments)

Paystack tells us a payment succeeded by calling a URL. Without it, a payment is only
completed if the customer returns to our receipt page; someone who pays and closes the tab
gets charged but isn't registered.

Paystack dashboard → Settings → API Keys & Webhooks:
- **Test Webhook URL**: `https://<your-site>/api/paystack/webhook`
- **Live Webhook URL**: the same URL
- Test and live mode have separate settings; set both. Signatures are checked with `PAYSTACK_SECRET_KEY`.

### Safety net if a payment was missed
Finds orders still "pending", asks Paystack if each was really paid, and (only with `confirm=yes`) completes the paid ones.

```
Look only:   https://<your-site>/api/admin/reconcile-orders?tag=<event-tag>&secret=<RECONCILE_SECRET>
Complete:    https://<your-site>/api/admin/reconcile-orders?tag=<event-tag>&secret=<RECONCILE_SECRET>&confirm=yes
```

## Check-in codes (QR) by email

Every ticket email carries that person's own QR code and check-in code, which the check-in
desk scans. Before the event you can also send everyone a reminder with the same pass
(`CHECKIN_REMINDER_SECRET`). Always start with a test send to yourself:

```
Test to yourself:  /api/admin/send-checkin-reminder?tag=<event-tag>&secret=<SECRET>&testEmail=you@example.com
Real, to everyone: /api/admin/send-checkin-reminder?tag=<event-tag>&secret=<SECRET>&confirm=yes
```
It skips anyone already sent one and sends at most 50 per run (add `&limit=` to change it).

## Who emails come from

- An event with its own email identity (see `email` in `src/app/[tag]/theme.ts`, e.g. Main Character Fest)
  sends as that brand through the platform's sending domain.
- Any other event uses the owner's verified sender (Dashboard → Senders) if there is one, else the platform default.
- "The platform's sending domain" is `PLATFORM_FROM_ADDRESS` (default `noreply@jolextom.com`; it was `partiesandeventz.com` until that
  domain expired in Nov 2026). Before using a domain: Resend > Domains > Add Domain, add the SPF + DKIM DNS records it shows at your
  DNS host, wait for "Verified". Until it is verified Resend refuses every email sent from it.

## Email limits

Invite and ticket emails to one person: at most one every 2 minutes and 4 per 24 hours
(`src/lib/guests.ts`). The "resend" endpoint only accepts the event's organiser (logged in)
or someone holding the order reference.

## Service fee and paying the organiser directly

Dashboard → **Templates** → Main Character Fest → *Real event*:
- **Add the ₦500 service fee** (on by default). Customers pay the ticket price + Paystack's own fee + ₦500, shown as ONE
  "Service fee" line at checkout (₦15,000 → ₦15,850; ₦22,500 group → ₦23,500). The modal previews these numbers and what you keep.
- **Organiser's Paystack subaccount code** (optional, looks like `ACCT_xxxxxxxxxx`). With it, Paystack pays the organiser
  the exact ticket price straight to their bank and you keep the fee. Without it, everything lands in your own Paystack account.

To get a code: Paystack dashboard → Subaccounts → create one with the organiser's bank details (if it asks for a percentage
charge, enter 0; the exact split is set per payment by our code). **Test mode and live mode have separate subaccounts**:
use a TEST code with the test key and a LIVE code with the live key.

After a test payment, open the transaction in Paystack's dashboard and check the split shows the organiser receiving the
ticket price and your account receiving the fee.

### Changing them later: the Payments tab

Event dashboard → **Ticket Types** → **Payments** tab. Edit the organiser's payout code and the service fee (flat ₦, optional %,
rounding, label, whether customers also pay Paystack's fee) at any time, with a table showing what the customer pays and what you
keep on each ticket. Changes apply to NEW payments only; every order stores the exact amount it was charged.
Use this to swap a TEST subaccount code for the LIVE one when you go live. It warns you if you set a payout code but no fee
(Paystack's fee would then come out of your own account on every sale).

## Deleting an event

Dashboard → each event has a **Delete** button (owner only). It removes the event and everything attached to it
(tickets, guests, orders, form questions and answers, email records, staff, segments), in the order the database
requires, then confirms the event is really gone. Events with guests or orders need their exact name typed.

- **Deleting does not refund anyone.** The modal warns when completed (possibly real) orders exist; refund in Paystack first.
- If something unexpected still points at the event, you get a message naming what couldn't be removed; nothing further is
  deleted and you can press Delete again once it is fixed.
- Runs on the server with the service-role key (`SUPABASE_SERVICE_ROLE_KEY` must be set), after checking your login token
  and that you created the event. Code: `src/lib/eventDelete.ts`, `src/app/events/dashboard/actions.ts`.

## Who may do what (organiser-only actions)

Sending a broadcast, sending an event campaign, adding or removing check-in staff, and deleting an event all
check on the server that the caller is logged in **and created that event** (`src/lib/authz.ts`). Hiding a button is
not protection, because anyone can call these endpoints directly. The guest confirmation email is internal-only
(`src/lib/welcomeEmail.ts`) and is sent by checkout/payment/invite code that has already checked who is asking.
Co-organisers are not supported yet: only the event's creator can do these things.

## Receipt and invite links, and what the database exposes

The receipt page (after paying) and the invite page (link in an email) used to read the orders and guests tables
straight from the visitor's browser with the public key. They now ask the server for ONE reference
(`getReceiptAction` / `getInviteAction` in `src/app/[tag]/actions.ts`, logic in `src/lib/publicViews.ts`), and get back
only what the page draws: no payment internals, phone numbers, answers or other guests. A few wrong references in a row
block that visitor for 10 minutes. The reference itself (e.g. `EF-…-F92AA249A0`) works like a ticket link: anyone who has it
sees that order's names, emails and check-in QR codes, so don't post receipt links publicly.

**Do this once:** the code no longer needs public read access to `orders_table`, `attendees`, `answers`, so check what the
database currently allows. In the Supabase SQL editor:

```sql
select tablename, policyname, cmd, roles, qual
from pg_policies
where tablename in ('attendees','orders_table','answers','email_deliveries','staff')
order by 1, 2;
```

Any row with `roles` containing `anon` (or `public`) and `cmd` of `SELECT` or `ALL` means anyone holding the public key can list
that table. Send that output to be tightened (organiser dashboards, staff check-in and the watch/join pages still read these
tables with a login, so the policies need rewriting rather than just removing).

## Paying in a popup

"Pay" now opens Paystack's checkout in a popup on the event page instead of leaving the site. The server still creates
the transaction (price, service fee, organiser split); the page only receives its `access_code` and shows Paystack's checkout
for it (`@paystack/inline-js` `resumeTransaction`, wrapper in `src/lib/paystackPopup.ts`). When the payment succeeds the customer
goes to the receipt page, which verifies it with Paystack exactly as before (the webhook is still the safety net).

- Closing the popup shows "Payment wasn't completed" with **Resume payment**, which reopens the same payment (no duplicate order).
- If the popup can't open (blocked, offline, no response within 10 seconds) the page falls back to the old full-page Paystack redirect.
- Test it with a Paystack TEST card in test mode before going live; popups cannot be exercised without reaching Paystack.

## Event-specific wording (tab title, link preview, brand name)

`src/app/[tag]/theme.ts` holds per-event settings, matched on the start of the event's tag. For Main Character Fest it sets:
- `meta`: the browser tab title, search/share description and site name (`src/app/[tag]/layout.tsx` turns this into the page's
  title, description and Open Graph/Twitter tags; the cover image comes from the event's own `image`). Tags containing `-test`
  are titled "[Test] …" and marked noindex.
- `brandName`: shown instead of "EventFlow" on the event page header and the receipt / join pages.
Events without these keep the platform defaults. To brand another event, add the same fields to its theme entry.
Link previews are cached by WhatsApp/X/Facebook, so after changing the wording re-scrape the link (e.g. Facebook Sharing
Debugger) or wait for their cache to expire.

## Changing your password

Dashboard → **Password** (or `/settings/password`). It asks for the current password first (so someone at an unlocked laptop
can't change it), enforces a new password of at least 10 characters that isn't obviously guessable, and by default signs out
every OTHER device, which is the quickest way to kick someone out if you think the old password leaked. This device stays signed in.
Rules: `src/lib/passwordRules.ts`.

Supabase settings that go with it (Dashboard → Authentication):
- **Sign In / Providers → "Allow new users to sign up": turn OFF** so strangers can't create accounts on your platform.
- **Password security**: raise the minimum length to 10 and turn on leaked-password protection if your plan offers it.
- There is no "Forgot password" link on the sign-in page yet. If you lock yourself out, use Authentication → Users → your user →
  "Send password recovery", or set a new password there.

## Main Character Fest: no invites, and a code of conduct on the form

Set in `src/app/[tag]/theme.ts` for this event only (other events are unchanged):
- `allowInvites: false`: group buyers can't "Invite" the others. The form shows every guest's own fields, and the server
  (`src/lib/checkout.ts`) refuses invited guests and half-filled groups, so nothing can bypass the form. The "manage your group"
  box in the confirmation email is not sent for this event.
- `conduct`: a short code of conduct (Expected behaviour + Dress code) at the end of the registration form. The Register / Pay
  button stays off until the "I have read and agree" box is ticked. To edit the wording, change the text in that entry.
- The agreement is a tick on the form; it is not stored per guest in the database.

## WhatsApp group for registered guests

An app can't add someone to a WhatsApp group; people must tap the invite link themselves. So the link (`community` in
`src/app/[tag]/theme.ts`) is shown to registered guests in two places: a green "Join the … WhatsApp group" button on the receipt
page (only once the order is complete) and in the confirmation email. Test copies of the event (tag contains `-test`) never
show it, so test registrations don't land in the real group.

- To change the link (for example if it leaks): make a new invite link in WhatsApp (Group info > Invite via link > Reset link),
  replace `url` in the theme, and deploy. Use the clean link without `?s=cl&p=a&iam=2`.
- Anyone who has the link can join, even if they didn't register. In WhatsApp, turn on **Group settings > Approve new
  participants** if you want to check people before they come in.

## Client feedback round (registration questions, promo, dress code)

- **Questions** (Templates > Main Character Fest): "Which character", "Which movie or franchise" and "Squad or group name" are optional;
  the squad question was removed; **Region** and **Gender** (Male/Female) come right after "School or organisation name" and are
  required. These apply to events created from the template from now on. An event that already exists keeps its own questions: change
  them in the event's dashboard (Registration > open a question > Required toggle > Save, or add/delete questions there).
- **Promo is "while stock lasts"**: the Group of 3 has no end date; the "Group-of-3 tickets available" number you type when creating
  the event IS the promo stock. When it runs out the ticket shows greyed out as "Sold out" and the server refuses it too.
  To restock, raise that ticket's quantity in Ticketing. Registration still closes on its own date.
- **Dress code** wording (form and code-of-conduct doc): "Come dressed as your favourite movie character: costumes are encouraged,
  not compulsory. Modest dress is still required for everyone."
- Known limit: stock is checked when someone starts paying and counted when the payment completes, so with the last few promo
  tickets, two people paying at the same moment can both succeed and slightly oversell.

## Event end time is optional

The end time is no longer required: not in Templates (the box says "optional"), not when creating an event, and it can be removed
later in Studio > Basic Info > Date & Time > **Remove end time** > Save. With no end time the event page shows only the start time
("10:00 AM", not "10:00 AM – 6:00 PM"). Internally the end time is stored empty and `end_date` equals the start, so nothing that reads
it has to cope with a missing value. Calendar links in emails only use the start time (they assume a default length).

## "How many are left" meter and the link preview

- **On the event page** the Group of 3 shows a live "only N left" line (`stockMeter` in `src/app/[tag]/theme.ts`, rules in
  `src/lib/stockMeter.ts`). It only ever says how many are LEFT: never the total and never how many are gone. It gets hotter as the number
  drops: "Only 33 groups left" -> "Going fast: only 20 groups left" (half gone) -> "Almost gone: only 9 groups left" (fewer than 10, or
  under 15%) -> "Last one", with a flame that starts quiet, then pulses, then a glowing pill. The numbers are real (capacity minus completed
  purchases) and refresh every 20 seconds while the page is open. No capacity set, or sold out: no line (a sold-out ticket is greyed out).
  The capacity you set on the ticket is the number it counts down from.
- **Link previews (WhatsApp, Facebook, X) are cached by those apps**, for hours to days, and none publishes an exact time. So the preview
  never shows a live number. It says "Group of 3 is 50% off while stock lasts." while a group ticket still has stock, and leaves that
  line out once they are sold out; our server works this out on every request, but an app only picks it up when it next re-reads the link.
  To force a fresh preview: Facebook's Sharing Debugger re-scrapes a link; for WhatsApp share the link with `?v=2` on the end (a new
  address gets a fresh preview).

## Event images (fixes "Bucket not found")

Cover photos uploaded from an event's **Basic Info** page are saved in a Supabase Storage bucket called `event-images`. If that bucket
doesn't exist the upload fails with "Bucket not found". Create it once, in the Supabase **SQL editor** (this is the same SQL as the end of
`supabase/schema.sql`):

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-images', 'event-images', true, 10485760, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update
  set public = true, file_size_limit = 10485760, allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif'];

drop policy if exists "event-images: organisers add to their own folder" on storage.objects;
create policy "event-images: organisers add to their own folder"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'event-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "event-images: organisers replace in their own folder" on storage.objects;
create policy "event-images: organisers replace in their own folder"
  on storage.objects for update to authenticated
  using (bucket_id = 'event-images' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'event-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "event-images: organisers delete from their own folder" on storage.objects;
create policy "event-images: organisers delete from their own folder"
  on storage.objects for delete to authenticated
  using (bucket_id = 'event-images' and (storage.foldername(name))[1] = auth.uid()::text);
```

Then try the upload again (no redeploy needed). Notes:
- The bucket is public, so the cover loads on the event page and in link previews; the policies stop anyone else from adding, replacing or
  deleting files, and there is no policy that lets people list what's in it.
- Without the SQL: Supabase > Storage > New bucket > name `event-images` > turn **Public bucket** on. You would still need the three
  policies above for uploads to be allowed.
- Images over 10 MB, or files that aren't images, are refused with a plain message before anything is uploaded.
- Your own change-password screen: dashboard > **Password**, or inside an event: **Settings** > Account security > Change password.

## Sharing the live guest list (so the client doesn't have to ask who has paid)

1. Open the event > **Event Day** (left menu) > **Add Collaborator**. Enter the person's name, leave **Registrant View** on
   "Full list, their referrals highlighted", and create it. It shows a **login link** (`/events/<event-tag>/collaborate`) and an
   **8-character access code** (new codes are long and random; send them separately, e.g. the link in one message and the code in another).
2. They open the link, enter the code, and see the guest list. No account, no password.
3. What they see (read-only): totals (Registered, Paid, Checked in, **Not paid yet**), the tickets split, every registered guest with their ticket
   and a Paid / Checked in badge, and a **Not paid yet** tab for people who started registering but whose payment hasn't gone through (a payment that
   completes moves them to Registered). Search, and **Download CSV**. The page refreshes itself every 30 seconds and shows "Live, updated Ns ago".
4. They do NOT see money amounts (that stays in Paystack: add them there as a team member for payments), phone numbers or question answers.
5. To stop sharing: Event Day > the person's row > **Revoke**. An open page notices at its next refresh and logs out.

Notes:
- "Registered" means a guest record exists, which only happens once a payment completes (or the ticket is free). People who paid but got no email still appear.
- A collaborator set to "Only their own referrals" gets none of the totals, the Not-paid tab or CSV: only the guests they referred.
- Wrong codes are limited: 10 misses from one visitor block further tries for 10 minutes (even with the right code). Older 6-digit codes still work; make a new
  collaborator to get a long code. The limit is per server instance, so treat the code like a password and revoke it if it leaks.

## Security rule: "use server" files are public

Any function exported from a file that starts with `"use server"` can be called by anyone on the internet with any arguments. So:
- Such a function must work out who is calling from their **login token** (`src/lib/authz.ts`), never from a `userId` / `identityId` the page sends,
  and must only touch that person's own rows. (`src/lib/senderDomains.ts` once trusted a `userId`: fixed, see below.)
- Functions that return secrets (e.g. a Resend API key) live in a normal module, not a `"use server"` file (`src/lib/senderResolve.ts`).
- `src/lib/useServerAudit.test.ts` fails if a new `"use server"` file appears or those rules are broken. Add the checks and a test first.

Fixed 7 Nov 2026 after a private report: the sender-domain functions (list, add, verify, delete, change Reply-To) had no login check, and the two
lookups that return a tenant's Resend API key were public. If you ever saved your own Resend API key in Settings > Senders, rotate it in Resend.
Check for tampering: Resend > Domains (anything missing or unknown?) and `select domain, from_email, reply_to, created_at from sender_identities;`.

## Testing that email works (without touching the live database)

Event > **Settings** > **Email check** > **Send test email**. It sends a sample confirmation email ("[TEST] …") to the address you are logged in
with, through the same sender setup real registrations use (for Main Character Fest: `Main Character Fest <noreply@…>` on `PLATFORM_FROM_ADDRESS`).
It writes nothing: no order, guest, payment or delivery record. It can only ever email your own login address, and is limited to 5 per 10 minutes.
If Resend refuses, the page says why in plain words (domain not verified, key missing or restricted, ...). Use it after changing the sending
domain, the Resend key, or the `PLATFORM_FROM_ADDRESS` setting.


## Where guests send complaints (set in the dashboard, no redeploy)

Emails are sent from `noreply@…` (nobody reads that), so each event has a **support email**: event > **Settings** > **Support email** > type the address > **Save**.
It applies immediately (it is read from the database when an email is sent or a receipt is shown), so there is **no Vercel redeploy**:
- it becomes the **Reply-To**, so pressing Reply in the guest's mail app reaches that inbox;
- it is shown in the footer of confirmation, invite and reminder emails ("Questions or a problem? Reply to this email or write to …") and on the receipt page;
- it is per event, and wins over a sender's default Reply-To. Leave it empty to use the default below.

**One-time setup:** the database needs one column. Run this once in the Supabase SQL editor (the Save button also shows it if it is missing):

```sql
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS support_email TEXT;
NOTIFY pgrst, 'reload schema';
```

Optional global default: `NEXT_PUBLIC_SUPPORT_EMAIL` in Vercel is used only for Main Character Fest and for platform emails when an event has no support email of its own.
Changing a Vercel setting needs a redeploy; the dashboard setting does not, so prefer the dashboard.
The address is visible to every guest: use an inbox you are happy to publish. It is not written in the code (the repository is public).

Which address? Any inbox works as a Reply-To, a Gmail address included. For a branded address like `support@jolextom.com` you need a mailbox that can RECEIVE mail
(Resend only sends): free options are Cloudflare Email Routing (forwards `support@` to your Gmail, if the domain's DNS is on Cloudflare) or Google Workspace / Zoho.
The code of conduct's "report a concern" contact should be someone who watches this inbox or a phone number.

## "N left" never went down (fixed)
The sold number used to be raised by a database function (`increment_quantity_sold`) that was never created in the live database, and the error was ignored, so sales went through while the counter stayed at 0. The app now **recounts from the records** after every paid order (`src/lib/stock.ts`): a group ticket counts completed orders (one group = 1), any other ticket counts registered guests (invited-only people don't count). It corrects itself on the next sale. To fix the number for sales made before this fix, run once in the Supabase SQL editor:

```sql
update passes p set quantity_sold = case
  when p.type = 'group' then (select count(*) from orders_table o where o.pass_id = p.id and o.status = 'completed')
  else (select count(*) from attendees a where a.pass_id = p.id and a.email_status is distinct from 'invited')
end;
```

## Filter the shared guest list by region
The collaborator page (the link + access code you share) now has a **Filter by region** row of buttons, one per region with its count ("Lagos Mainland (12)"). Pick one and the list, the footer count, **Copy N guests** (name – email lines, ready for WhatsApp) and **Download CSV** all follow it. **Copy link to this view** gives an address like `…/events/main-character-fest/collaborate?region=lagos%20mainland`: whoever opens it and enters the access code lands on that region.

- Which question is used is set per event in `src/app/[tag]/theme.ts` (`reportFilters`: a label + a word the question's wording contains). Main Character Fest uses `Region`. Only those answers reach the shared page: phone numbers, allergies and everything else stay private. Add another entry (e.g. Gender) to offer another filter.
- Region is a free-text question, so people type it differently. Spellings that differ only by capital letters or spaces are merged; "Mainland" vs "Lagos Mainland" can't be. If you want tidy groups, change the live Region question to a dropdown of your regions in the dashboard: guests who already registered keep what they typed.
The shared page also shows a big **"N guests"** line for whatever is picked, and **Copy counts only** copies just the numbers (`Lagos Mainland: 12`, `Abuja: 4`, total) without any names.

### Copy guests now copies "Name – phone number"
On the shared guest-list page, **Copy N guests** now copies `Name – phone number` per line (a guest with no number shows "no number"). The phone question is found by the word "phone" in its wording (`reportContact` in `src/app/[tag]/theme.ts`). Remove that line from the theme to stop sharing numbers. **Anyone who has the access code can see these numbers**, so share the code only with people who should have them.

## Private (invite-link-only) tickets, e.g. free tickets handed out in person
In the dashboard: Ticketing → Create Ticket (or the settings icon on an existing one) → tick **Private ticket**. A private ticket is not listed on the public event page. On its row in Ticketing click **Copy private link** and give that link (`/main-character-fest?ticket=<id>`) to the people who should have it. Opening it shows the normal registration form with only that ticket; the guests then appear in the registry and the shared guest list like everyone else.
- For people to get it free: tick **Free** too. Set **Total Capacity** to the number of tickets you gave out (e.g. 6): the link stops working for new people once they're all taken.
- The link is a hard-to-guess address, not a password: anyone you forward it to can use it until the tickets run out.

## Free-ticket codes (single-use)
For tickets you hand out (free tickets at an orientation, sponsors, speakers...). Dashboard → your event → Ticketing → **Codes** tab: pick the ticket, how many codes, an optional label, **Create codes**. You get codes like `K7P2-9QXM`. Give one to each person as the **Code** or as the **Link** (`/main-character-fest?code=K7P2-9QXM`, which applies it automatically).

- On the event page the person taps **Have a code?**, enters it, and the ticket becomes free for them. When their registration completes the code is **used up**: a forwarded code gives "That code has already been used." The Codes tab shows each code as Unused / Used and who used it. A registration that fails (for example the email is already registered) gives the code back.
- A code makes that ticket free whatever it normally costs, so it is still limited by the ticket's own capacity. A good setup for hand-outs: create a **Free, Private** ticket (Ticketing → Create Ticket) with capacity = how many you give out, then make that many codes for it. The private ticket never shows to the public; only a code reveals it.
- Wrong codes are rate-limited (8 misses per 10 minutes per visitor). The server decides everything again at checkout; nothing in the browser can make a ticket free.
- **One-time setup:** the first time you open the Codes tab it may show a box with SQL (the `ticket_codes` table). Run it once in the Supabase SQL editor (it only adds a table) and reload. It is also in `supabase/schema.sql`.

## When the promo ticket ends (sale end date passes, or it sells out)
Nothing needs to be done by hand. At the end time: the ticket shows "Ended" and is greyed out and can't be bought (the server refuses it too); the "Only N left" line goes; the page opens already on the ticket that is still available (not on the ended one); and the "Group of 3 is 50% off" sentence is dropped from the link preview and search description (chat apps keep an old preview for a while; share the link with `?v=2` to force a fresh one). To **extend** the promo instead, clear or move its end date: `update passes set sales_end_at = null where id = '<ticket id>';`.

## Countdown on a ticket that is about to end
A ticket with an end date (`passes.sales_end_at`, e.g. the Group of 3 promo) shows a live **"Ends in 5h 20m 12s"** on the event page during its last 3 days (earlier than that it shows the plain "Ends <date>"). At zero it switches to "Ended" by itself and the page moves to the ticket that is still available. Nothing to configure: it follows the ticket's end date.

## Organiser sign-in: no sign-up, no "forgot password" (owner manages accounts)
The sign-in page (`/auth`) only signs in. There is no "Create account" and no "Forgot password" button, so strangers can't make accounts and nobody can trigger reset emails. Five wrong passwords in a row pause the form for a minute (a small brake in the browser; Supabase's own server-side limits are the real protection). Attendees never sign in: registration and payment don't use this page or Supabase accounts.

- **Turn off public sign-ups in Supabase (one time, important):** Authentication → Sign In / Providers → switch **off** "Allow new users to sign up". The sign-up button being gone from the page is not enough on its own: the sign-up call can still be sent straight to Supabase until this is off.
- **Add an organiser:** Supabase → Authentication → Users → **Add user** (email + password, tick "Auto Confirm User"). They can change the password themselves in Settings → Change password.
- **Lost password:** run this in the Supabase SQL editor, sign in with the temporary password, then change it in Settings → Change password (never reuse the temporary one):
```sql
update auth.users
set encrypted_password = crypt('Temp-Password-Change-Me-2026', gen_salt('bf'))
where email = 'your@email.com';
```

## Wrong email addresses (typos) and tickets that never arrived

**Prevention (automatic).** Every guest's email, not just the first, must be a usable address on the page and on the
server (no spaces, has an `@`, ends in `.com` / `.ng` etc.). If it looks like a typo of a popular provider
(`gnail.com`, `gmial.com`, `gmail.con`, `yaho.com`) the form asks "Did you mean …?" and the person taps *Yes, use this*
or *No, mine is correct*. In the dashboard guest list, a saved address that looks wrong shows an amber **Check email** tag.

**Email check (in the platform, no SQL).** Dashboard → Registry. A bar under the header says "N guests may not have
received their ticket email" → *Review & fix*. Each row shows the reason (Bounced / Invalid address / Send failed /
Possible typo / No email on record), the address it was saved as, and an editable box pre-filled with our best guess.
Correct it → **Save & send ticket** (or **Resend ticket** if the address is right). The ticket goes out again and the row
disappears. "This one is fine, hide it" hides a false alarm on that browser. Checked-in guests are never listed.

**Switch on bounce detection (one time).** Bounces are only known if Resend reports them back. In Resend → Webhooks → Add
endpoint: `https://<your-site>/api/webhooks/resend`, events `email.delivered`, `email.bounced`, `email.complained`. Until that
is done the Email check can still find invalid addresses and typos, and the panel shows the exact link to paste.
It affects reporting only, never registration or payment.

**Fix one guest by hand.** Registry → click the guest → pencil next to the email → Save (leave *Resend* ticked). The Email
check uses the same code path; fixing a buyer's address also corrects their order's email.

**Optional: the same lists as SQL (read-only).** Only needed if you want to look outside the dashboard. Replace the tag if needed.

```sql
-- 1) Addresses that cannot work (space, no @, no dot/ending) or are a known provider typo
select a.first_name, a.last_name, a.email, a.email_status, p.title as ticket
from attendees a
join events e on e.id = a.event_id
left join passes p on p.id = a.pass_id
where e.tag = 'main-character-fest-2026-z5fk'
  and (
    a.email ~ '\s'
    or a.email !~ '^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$'
    or lower(split_part(a.email,'@',2)) in (
      'gnail.com','gmial.com','gmai.com','gmaill.com','gmail.co','gmail.con','gmail.comm','gamil.com','gmail.cm','gmal.com',
      'yaho.com','yahooo.com','yahoo.con','yahoo.co','hotmial.com','hotmal.com','hotmail.con','outlok.com','outlook.con','icloud.con'
    )
  )
order by a.created_at;

-- 2) Every email domain used, rarest first: typos stand out as a domain with 1-2 guests
select lower(split_part(a.email,'@',2)) as domain, count(*) as guests
from attendees a join events e on e.id = a.event_id
where e.tag = 'main-character-fest-2026-z5fk'
group by 1 order by guests asc, domain;

-- 3) Emails the provider says bounced (the surest sign a ticket never arrived)
select a.first_name, a.last_name, a.email, d.email_type, d.bounced_at, d.bounce_reason
from email_deliveries d
join attendees a on a.id = d.attendee_id
join events e on e.id = d.event_id
where e.tag = 'main-character-fest-2026-z5fk' and d.status = 'bounced'
order by d.bounced_at desc;
```

## Guest exports (what each one contains)

- **Dashboard → Registry → Export CSV**: everything on screen after your search/filter: ID, name, email, status, checked-in (+ time), ticket, ref,
  registered on, booked by (the buyer's email), every variable column and EVERY registration question (Phone, Gender, School, Region, allergies...).
  Quotes/commas/new lines inside an answer are escaped properly (one odd answer used to shift the columns after it).
- **Shared guest list → Download CSV** (what team leads/clients use): Name, Email, **Phone**, Ticket, Status, Registered, then the extra columns set in
  `src/app/[tag]/theme.ts` under `reportColumns` (Main Character Fest: **Gender, School / organisation, Attending as, First time**), then the filter
  columns (**Region**). To add or remove a column, edit that list (a column is the answer to the first question whose title contains the words).
  Allergies and consent are left out on purpose; anyone with the access code can download this file.
- Phone numbers are written as text, so a spreadsheet keeps the leading `0` / `+234` instead of showing `8012345678`.

## Check-in desk (event day)

- Staff open `/events/<event-tag>/checkin` and enter their 6-digit access code (Dashboard → Operations → staff). Each phone keeps its own sign-in.
- A check-in is **only shown as done once it is really saved**. No signal or a server error shows a red "NOT checked in: didn't save"
  message and the guest stays unchecked: tap **Check In** again once online.
- If another desk already checked the guest in, you get "Already Checked In at hh:mm by <desk>" instead of a second check-in.
  Re-scanning the same ticket also says "Already Checked In".
- Every phone refreshes the guest list every 30 seconds (and when it comes back online); "Guest list updated hh:mm" + **Refresh** are
  under the search bar. A failed refresh shows a red banner and keeps the last copy.
- The Schools tab and UNIPOD controls only appear when the event has school delegations / UNIPOD answers.
- Scanning: a ticket's QR holds the guest's code (`EF-...`). An exact code always wins; a damaged/partial scan is only accepted when it
  matches exactly one guest. Otherwise search by name, email, phone or code.

## 50%-off codes (alongside free codes)

Dashboard → Ticketing → **Codes**: pick the ticket, choose **Free ticket** or **50% off**, how many, and Create. Each code works once and shows a
Free / 50% off badge. The person enters it in "Have a code?" (or opens its link, `?code=...`): a 50% code shows the halved price
(Single ₦15,000 → ₦7,500, Group of 3 ₦45,000 → ₦22,500) plus the usual service fee, and they pay through Paystack as normal.

- **One-time database upgrade** (only needed before the FIRST 50% code; free codes work without it). If it's missing, the Codes tab shows this
  SQL for you to run once in the Supabase SQL editor, then create the codes again:
  ```sql
  alter table public.ticket_codes
    add column if not exists discount_percent integer check (discount_percent between 1 and 99);
  ```
- **The price is decided on the server** from the ticket's price and the code, stored on the order, and Paystack is checked against it. The page only displays it.
- **Started but not paid:** a 50% code is taken when checkout starts. If the person closes the payment window, the same person (same email) can try
  again at once, and anyone else can use the code again after 15 minutes. Once the payment completes the code is used for good.
- A code only works for the ticket it was made for. A group code covers the whole group ticket at 50%; a single-ticket code covers one person.
- Registration must be open: a closed event refuses every code (extend `registration_closes_at`, see above).
