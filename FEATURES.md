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

Commit `03f18c1` on `phase-1-front-desk` (pushed, not yet merged into `main`).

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

Commit `f3c24ba` on `phase-1-front-desk` (pushed, not yet merged into `main`).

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

Commit `3780669` on `phase-1-front-desk` (pushed, not yet merged into `main`).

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

## 🔨 In progress

Nothing yet. Next up: attendance (see below).

## ⏭ Upcoming

### Rest of Phase 1: Front desk

- **Attendance:** manual and QR check-in; block entry on an expired membership or dues; live
  "in gym" count.
- **Enquiries / leads:** capture, follow-ups, pipeline, trial passes, convert to member.
- **Reminders:**
  - WhatsApp (Meta Cloud API or a BSP) and MSG91 SMS for renewals, dues and birthdays;
    notification log and per-gym message limits.
  - MSG91 for login OTPs.
  - Redis + BullMQ, and the nightly job that stores EXPIRED on memberships.
- **Dashboard and reports:** collections, dues, memberships expiring soon, renewals,
  attendance; Excel export.
- **Excel import of members:** every row checked by the member schema, with errors reported
  per row.
- **Before production:** Redis-backed rate limiting, error monitoring, backups, and the
  checklist in docs/SECURITY.md.

### Phase 2: Mobile and training

- **Expo app with two experiences:**
  - Members: membership status, pay and renew, QR check-in, notifications.
  - Trainers: clients, sessions.
- **Training content:** exercise library; workout and diet plan builders.
- **Progress tracking:** measurements, weight, BMI, body fat, photos, charts.
- **Classes:** timetable, capacity, booking and waitlist.
- **Personal training:** PT packages and sessions.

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
