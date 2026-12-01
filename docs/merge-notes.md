# Merge notes

The final report written at the end of each piece of work, kept here for whoever merges the
branch. Newest first. [FEATURES.md](../FEATURES.md) is the feature record; this file adds what
to check, what was left out and what to watch when merging.

---

## Phase 1: front desk (branch `phase-1-front-desk`)

Written 2026-12-01. Last commits `9700c93` (slice 3) and `79b16b4` (hash record).
Merge this branch into `main` **before** `phase-2-mobile-training`, which is built on top of it.

**What came in this last part of Phase 1**

- **Attendance:** check-in by member code or mobile (USB barcode/QR scanners type the code).
  Refused without a running membership, with the reason; dues shown to the desk; a second
  scan within 10 minutes isn't counted twice; daily list.
- **Enquiries:** source, status, follow-up date, "follow-up due" list, one-click convert to member.
- **Reminders:** an hourly job marks ended memberships expired, then queues renewal, dues and
  birthday messages once a day per member, 9 am–9 pm gym time. Login codes and reminders go
  through one sender.
- **Dashboard (owner/manager):** active members, check-ins, money collected today and this
  month, dues, members ending soon without a renewal, payments export for Excel.
- **Member import** from CSV (up to 500 rows, all or nothing, errors per row).

**Review:** a separate ponytail review found 9 issues, all fixed with tests: CSV lost Hindi
names in Excel; imports over ~250 rows failed on the body limit; production could start with a
provider that only logged login codes; the reminder job wouldn't scale with many gyms; the same
person could become two members (convert or repeated import row); an enquiry could be marked
"Joined" without a member; the enquiries list stopped at 100 silently; convert skipped
validation and audit; 29 February birthdays were never wished in non-leap years.

**Checks:** typecheck, lint, unit tests and build 19/19; API e2e 65/65; live run through the web
proxy (check-in, convert, import incl. 500 rows, dashboard, CSV keeps its UTF-8 BOM, front-desk 403).

**Left out (in PLAN.md / FEATURES.md):** real SMS/WhatsApp (needs MSG91/WhatsApp accounts; the
API refuses to start in production until then), Redis job queue and rate limits (needed before
more than one API server), signed QR check-in, live "in gym" count, trial passes, follow-up
history, reading `.xlsx` directly, Razorpay payment links, PDF receipts.

**When you merge / pull**

- Run `pnpm install` and `pnpm db:deploy`.
- `OTP_PROVIDER` in `.env` is now `SMS_PROVIDER`; add `NODE_ENV=development` to an old `.env`.
- The local demo gym holds about 500 "Live Bulk" test members from the live check.
- Not checked: CI status of the pushes (no `gh` CLI here), and a click-through in a real browser.
