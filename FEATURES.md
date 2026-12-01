# FEATURES.md

Which feature arrived in which phase, and in which commit. [PLAN.md](PLAN.md) is the plan;
this file is the record. Every slice updates it in the same commit (see CLAUDE.md).

Legend: ✅ Shipped (committed) · 🔨 In progress · ⏭ Upcoming · ⏸ Deferred (left out on purpose)

## ✅ Shipped

### Phase 0: Foundation

Commit `2a05370` on `main`.

- **Monorepo:** pnpm workspaces + Turborepo with `apps/api` (NestJS), `apps/web` (Next.js),
  `apps/mobile` (placeholder) and `packages/db`, `shared`, `ui`, `config`.
- **Local infrastructure:** docker-compose (Postgres, Redis, MinIO) and `pnpm db:embedded`
  (Postgres without Docker).
- **CI:** GitHub Actions running build, lint, typecheck, unit tests and e2e tests on Postgres 16.
- **Multi-gym isolation:** a Prisma extension adds `gymId` to every query, and PostgreSQL
  row-level security (FORCE) is the backstop. Queries with no gym set fail closed.
- **Auth:**
  - Staff: email + password.
  - Members: phone OTP; a member's first login creates their account.
  - JWT access tokens (15 min) and rotating refresh tokens with reuse detection.
- **Roles:** RBAC with a permission catalog and 5 system roles (Owner, Manager,
  Receptionist, Trainer, Member).
- **Audit log** of who changed what.
- **Members:** create, list, search, edit and soft-delete; member codes `M0001…`. This is the
  reference module for new features.
- **Web admin panel:** login, dashboard shell, members pages. A BFF proxy keeps tokens in
  httpOnly cookies.
- **Swagger** at `/docs`, and seed data for a demo gym.
- **Security fixes (from the Phase 0 review):**
  - Global rate limit: per user, or per IP for anonymous requests.
  - The web proxy forwards the real client IP; the API trusts it only from `TRUST_PROXY`
    addresses.
  - Account lock after 5 wrong passwords (15 minutes).
  - OTP attempts counted atomically, so parallel guesses can't exceed the limit.
  - OTP login limited to the Member and Trainer roles.
  - Removing a member ends their app login and sessions.
  - Swagger off in production.
  - JWT pinned to HS256; the example secret is refused in production.
  - Web proxy: 100 KB body cap and `..` path segments rejected.
  - Web security headers: no framing, nosniff, Referrer-Policy, HSTS in production.
  - Page numbers capped at 10,000; database errors logged without leaking details.
  - The seed refuses to run in production; docker ports bound to localhost.
- **Docs:** CLAUDE.md, PLAN.md, docs/SECURITY.md.

### Phase 1, slice 1: Settings, plans, memberships

Commit `03f18c1` on `phase-1-front-desk` (merged into `main`, PR #1).

- **Gym settings:**
  - Profile, legal name, GSTIN checked against the state code (also on partial updates),
    contact details, address, invoice prefix and opening hours.
  - Owner only (`settings.manage`).
- **Branches:** add, deactivate and reactivate.
- **Plans:** create and edit with duration, price, joining fee, GST rate and SAC code.
  Plans are retired, never deleted; sold memberships keep their price.
- **Memberships:**
  - Sell or renew. A renewal starts the day after the current membership ends.
  - Overlapping dates are refused, under a member row lock.
  - Joining fee charged only on a member's first membership.
  - Freeze (may be back-dated) and unfreeze. Unfreezing extends the end date and shifts
    renewals already sold. A back-dated freeze can't overlap an earlier freeze.
  - Cancel with a reason.
  - Status (Active, Upcoming, Frozen, Expired, Cancelled) is derived from dates in the gym's
    time zone.
- **Members list:** shows the membership that applies today, including members who paid
  several terms ahead.
- **Web:** Plans and Settings pages; a memberships card on the member page with a GST price
  preview.
- **UTF-8 database fix:** Postgres from `pnpm db:embedded` on Windows was WIN1252, so Hindi
  or Marathi names and ₹ failed to save. Docker `init.sql` and the embedded server now
  always create UTF-8. Old local `.pgdata` folders need to be recreated (see CLAUDE.md).

### Phase 1, slice 2: GST billing (first version)

Commit `f3c24ba` on `phase-1-front-desk` (merged into `main`, PR #1).

- **Invoices with every sale:** each membership sale issues a GST invoice in the same
  transaction, with CGST + SGST per line.
- **Bill of supply:** when the gym has no GSTIN, the invoice carries no tax.
- **Invoice numbers:**
  - Format `INV/26-27/0001`: gap-free per financial year (April–March), and no repeats under
    parallel sales.
  - GST caps numbers at 16 characters, so the invoice prefix is now limited to 4.
- **Frozen details:** seller and buyer details (including the member's address, which GST
  requires on invoices of ₹50,000 or more) are copied when the invoice is issued, so later
  edits don't change it.
- **Payments:**
  - Cash, UPI, card, bank transfer or other, with a reference.
  - Part payments allowed, at the sale or later.
  - A payment above the amount due, or dated in the future, is refused.
- **Invoice status:** Unpaid, Part paid, Paid or Cancelled. The dues list shows unpaid and
  part-paid invoices.
- **Cancel:** unpaid invoices only, by the owner or manager (`billing.refund`). The number
  stays used.
- **Cancelling a membership:** if its invoice is still unpaid, the invoice is cancelled too, so
  an owner or manager must do it. A part-paid invoice is kept with its payment.
- **Permissions:** invoice amounts on memberships are hidden from roles without `billing.read`
  (trainers).
- **Web:** Billing list (dues first), printable invoice page, payment form, and an invoice link
  with the amount due on each membership.
- **Fix:** a database deadlock between parallel sales (row locks are now `FOR NO KEY UPDATE`).
- ⏸ **Deferred:**
  - Razorpay payment links and webhook.
  - PDF receipts stored on S3 (use the printable page for now).
  - Refunds and credit notes.
  - Correcting a mistaken payment (fix it in the database for now).
  - IGST and places of supply other than the gym's state.

### Audit fixes (whole-repo audit after slice 2)

Commit `3780669` on `phase-1-front-desk` (merged into `main`, PR #1).

- **Sessions survive API hiccups:** the web server only logs a user out when the API rejects
  their refresh token. A deploy, network error or 429 now answers 502 and keeps the session.
- **Refresh and logout** no longer share the strict per-IP login limit (refresh tokens can't be guessed).
- **`NODE_ENV` is required:** production safety checks can no longer be skipped by a missing setting.
- **Housekeeping:** expired refresh tokens and login codes older than an hour are deleted.
- **Removed members** stay readable (read-only, marked removed), so their invoices still link.
- **Tests:** web BFF session helpers (first web tests); a database check that every table with a
  `gymId` is a tenant model with forced RLS.
- **Removed:** Redis and MinIO from docker-compose and their settings (re-added by the slices
  that use them); 8 unused exported types.

### Phase 1, slice 3: Attendance, enquiries, reminders, dashboard, import

Commit `9700c93` on `phase-1-front-desk` (merged into `main`, PR #1).

- **Attendance:**
  - Check-in by member code (any case) or mobile number. USB barcode/QR scanners work, since
    they type the code and press Enter.
  - Refused without a running membership, with the reason (none, expired on…, frozen).
  - The desk sees the member's dues. A second scan within 10 minutes is ignored.
  - Daily list with a date picker.
- **Enquiries:** name, mobile, source, interest, notes, status (New → Contacted → On trial →
  Joined / Lost) and follow-up date. "Follow-up due" view and search. Converting an enquiry
  creates the member in one transaction (and only once).
- **Reminders:**
  - An hourly job inside the API marks memberships EXPIRED.
  - It queues renewal (7 and 1 days before the end, if no renewal is sold), dues (3 and 10
    days after an unpaid invoice) and birthday messages. Each goes once per member, kind and
    day, only between 9 am and 9 pm gym time.
  - Messages go out through one `MessageSender` that also sends login codes. The setting is
    renamed from `OTP_PROVIDER` to `SMS_PROVIDER`.
- **Dashboard:** for owners and managers: active members, check-ins today, collections today
  and this month, dues, follow-ups due, reminders sent, and who is ending in the next 7 days
  without a renewal. Payments export as a CSV that opens in Excel (formula-safe, with ₹ and
  Hindi intact).
- **Member import:** from CSV (Excel "Save as CSV"), up to 500 rows. All or nothing, with
  errors shown per row. Rows that are already members are refused, so a file can't be
  imported twice.
- ⏸ **Deferred:**
  - Real MSG91 / WhatsApp sending (needs accounts and DLT templates; development logs messages).
  - Redis + BullMQ for jobs; per-gym message limits; editable templates.
  - Signed QR from the member app, a live "in gym" count (needs check-out), and a
    configurable block on dues.
  - Follow-up history, trial passes, lead-ad capture.
  - Reading `.xlsx` files directly; more report types.

### Phase 2, slice 1: Staff, training plans, progress, member-app API

Commit `b98ef94` on `phase-2-mobile-training`, branched off
`phase-1-front-desk` (merged into `main`, PR #2).

- **Staff logins:** owners and managers add managers (owner only), receptionists and trainers;
  switch a login off or on; reset a password. Both end the person's sessions. Trainers sign
  in to the app with their mobile (OTP); others use email + password.
- **Roles:** new permissions `training.read/write` and `classes.read/write`. Trainers now
  coach (training read + write, classes read); receptionists get classes. A migration grants
  them to the system roles of existing gyms.
- **Personal trainer per member,** chosen on the member form; trainers can list their clients.
- **Exercise library:** add, edit, retire; video link (http/https only); one click adds 36
  common exercises.
- **Workout and diet plans:** templates, and a plan per member started blank or from a
  template. A new plan replaces the member's current one and keeps the old one as history.
  Exercise names are copied into the plan.
- **Progress:** weight, height, body fat and five body measurements per day; BMI from the
  latest height; weight change since the first entry.
- **Member-app API** (`/v1/me/*`): home (membership, dues, trainer, last visit), current
  plans, progress, and a check-in QR code. The code is signed and changes every 2 minutes;
  the desk scanner reads it like a member code.
- ⏸ **Deferred:** progress photos (need file storage), charts beyond the weight change,
  members logging their own workouts, exercise images.

### Phase 2, slice 2: Classes and personal training

Commit `98e01d3` on `phase-2-mobile-training`.

- **Classes:** weekly timetable (days, start time, length, places, trainer). Staff book a
  member into a day's session; when it is full the booking joins the waitlist, and a cancel
  moves the longest-waiting member up. Bookings for one class are serialised by a row lock.
  Only members with a running gym membership on that day can book, from today up to 7 days
  ahead, and not after the class has started.
- **Member app API:** `/v1/me/classes` (the day's sessions with your booking), book, cancel
  (only your own bookings).
- **Personal-training packages:** a plan can be a PT package (a number of sessions). It is
  sold like a membership, with an invoice, and needs a trainer. It runs next to the gym
  membership and never decides entry, renewals or the "active members" count. Trainers log
  and undo sessions; the package can't be used past its sessions or dates.
  `/v1/me/home` lists the member's running PT packages.
- **Web:** Classes page (day view with rosters and booking, timetable editor); PT type on
  plans; trainer, sessions used, "Log a session today" and undo on the member page.
- ⏸ **Deferred:** class attendance marking, telling a waitlisted member they got a place,
  trainer commission, recurring PT schedules.

### Phase 2, slice 3: The member and trainer app (Expo)

Commit `40cd05e` on `phase-2-mobile-training`.

- **One Expo app** (SDK 58, Expo Router) in `apps/mobile`; members and trainers sign in with
  gym ID + mobile + code. Owners and front-desk staff are pointed to the web panel.
- **Members:** home (membership, days left, dues, trainer, PT packages, last visit),
  check-in QR (refreshes every minute), workout and diet plan, class booking with waitlist
  for the next 7 days, progress.
- **Trainers:** PT clients and assigned members; a client's health notes, PT sessions (log
  today's), plans (give one from a template), measurements (add); today's classes and who is
  coming.
- **Sessions:** tokens in the phone's secure storage; one shared refresh for parallel 401s
  (refresh tokens rotate); only a refused refresh signs out.
- **Checks:** typecheck, lint, `expo-doctor`, and an Android JS bundle (Metro) that CI now
  builds too. `@types/react` is pinned to one version for the whole workspace.
- ⏸ **Deferred:** paying/renewing in the app (Razorpay), push notifications, progress photos
  and charts, offline mode, store builds (EAS) and app icons/branding.

### Phase 2 review fixes (ponytail review of the whole branch)

Commit `59ac74f` on `phase-2-mobile-training`.

- Unfreezing a membership moved every later package of the member: a PT package's freeze
  pushed the gym renewal (the member was refused at the door). Now only a gym membership's
  freeze moves later gym memberships.
- Raising a class's capacity let new bookers skip the waitlist. The new places now go to the
  people already waiting, for every coming day; a cancel fills all free places too.
- The sell form kept a trainer picked for a PT plan after switching to a gym plan, and the
  sale failed with no message. The trainer is now only sent for PT plans.
- The trainer dropdown could show "None" for a member who has a trainer (option swapped
  under the form while the list loaded). It now renders once the list is there.
- PT invoices said "membership"; they now read "<plan>: N personal-training sessions".
- Tests for parallel class bookings (never overfill) and parallel PT session logs (never
  exceed the package).

### Member import from other gym software

Commit `2897be0` on `import-from-other-software`, branched off `main`.

- The member list is uploaded as the old software exports it: Excel `.xlsx` (read in the
  browser with its built-in unzip, no library) or CSV. A title line above the headings is
  skipped.
- FitFlow guesses each column from its heading (Member Name, Mobile No., D.O.B, Package
  Name, Expiry Date…); the gym checks the guesses and changes any of them.
- Current memberships come over: each plan name in the file is matched to a FitFlow plan
  (same name picked by default). The dates are kept, and one date is enough (the plan's
  length gives the other). No invoice, since the old software billed it; ended ones are
  stored as expired. Members with a running one can check in at once.
- Any number of rows: the browser checks every row with the shared schema, then sends the
  good ones 500 at a time with progress. Rows with problems download as a CSV with a
  Problem column, to fix in Excel and import the same way.
- Members already in FitFlow (same mobile) are now skipped instead of failing the file, so a
  stopped import can simply be run again. Bringing memberships over needs `memberships.write`.
- Dates in the formats exports use (25/12/2024, 25-12-24, 25.12.2024, 25-Dec-2024,
  Dec 25, 2024, 2024-12-25, Excel date numbers); "98765 43210 / 91234 56780" keeps the
  first number.
- ⏸ Old dues from the previous software: they need an opening-balance record outside the
  GST invoice series.
- ⏸ Payment and attendance history, old member codes and cards (check-in by mobile works),
  each member's trainer from the file, old binary `.xls` files (save as `.xlsx` or CSV).

### Member import review fixes (ponytail review of the branch)

Commit (hash recorded in a follow-up) on `import-from-other-software`, merged into `main`.

- A plan name with no matching FitFlow plan silently became "don't bring the membership",
  so members could come in without memberships, and a second import skips them. Every plan
  name now needs a choice (a plan or "Don't bring") before Import is enabled.
- Column guesses: "Membership No." was taken for the plan, "Cancellation Date" for the
  mobile and "Mailing Address" for the email. Headings ending in No/Number/ID/Code are now
  left out, and the mobile and email words are matched more tightly.
- Picking the same (fixed) file again did nothing: the file picker is cleared after reading.
- `.xlsx` files written by .NET's Open XML SDK (`<x:row>` tags) read as empty: tag
  prefixes are dropped.
- The row checks (one date + plan length, blank rows, repeated mobiles) and the request
  splitting moved to `apps/web/src/lib/member-import.ts`, with tests.
- Two-digit years: up to 10 years ahead are 20xx, older ones 19xx ("12/03/60" is 1960).

## 🔨 In progress

Nothing. Phase 2 is done in first versions; next is Phase 3 or the "Before production" list.

## ⏭ Upcoming

### Before production

- Redis-backed rate limiting and jobs, real SMS/WhatsApp provider, error monitoring, backups,
  and the checklist in docs/SECURITY.md.

### Phase 2: Mobile and training

- Left from Phase 2: in-app payment and renewal (needs Razorpay), push notifications,
  progress photos, class attendance, waitlist notifications, trainer commission.

### Phase 3: Operations depth

- **Biometric and RFID devices** (ZKTeco, eSSL) and access-control rules.
- **Staff HR:** attendance, shifts, payroll.
- **POS and inventory;** expenses and profit and loss.
- **Multi-branch reports.**
- **Campaigns, referral program, coupon engine.**

### Phase 4: SaaS layer

- **Super-admin console:** manage gyms, SaaS tiers and feature flags.
- **SaaS billing** for gyms (Razorpay Subscriptions).
- **Message-credit wallet** per gym.
- **Audited impersonation** and **usage analytics.**
- **Self-serve signup** with a free trial, and a landing site.
