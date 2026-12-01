# Merge notes

The final report written at the end of each piece of work, kept here for whoever merges the
branch. Newest first. [FEATURES.md](../FEATURES.md) is the feature record; this file adds what
to check, what was left out and what to watch when merging.

---

## Member import from other gym software (branch `import-from-other-software`)

Written 2026-12-01. Commits `2897be0` (feature), `30ff865` (review fixes) and the follow-ups that
record the hashes. Built on `main` (Phases 1 and 2 already merged). **Merged into `main` by
me on request** (a merge commit, no pull request), and pushed.

**Why import, not scraping.** Logging in to a gym's old software with their password and
reading its pages would break every time that product changes its screens, would mean
holding the gym's password for another company's system, and usually goes against that
product's terms. Every gym software can export its member list (an Excel or CSV download).
FitFlow now takes that file as it is, so moving 1,000 members is: export there, upload here,
check the column guesses, import.

**What came in**

- Upload the export as it is: Excel `.xlsx` (read in the browser with its built-in unzip, no
  library) or CSV. A title line above the headings is skipped; the first sheet is used.
- FitFlow guesses each column from its heading (Member Name, Mobile No., D.O.B, Package
  Name, Expiry Date…); the gym checks the guesses and can change any of them.
- Current memberships come over: each plan name in the file is matched to a FitFlow plan
  (same name picked by default). Dates are kept, and one date is enough (the plan's length
  gives the other). No invoice, since the old software billed it; ended ones are stored as
  expired. Members with a running membership can check in from day one, and renewal
  reminders work as usual.
- Any number of rows: the browser checks every row first, then sends the good ones in parts
  (at most 500 rows and about 800 KB each) with progress. Rows with problems are listed and
  download as a CSV with a Problem column, to fix in Excel and import the same way.
- **Behaviour change:** members already in FitFlow (same mobile) are now skipped instead of
  failing the whole file, so a stopped import can be run again. Bringing memberships over
  needs `memberships.write`.
- The member page shows a membership's notes ("Brought over from the previous software").

**Review.** My own check before the first commit found 2 issues, both fixed: a part of 500
long rows could go over the 1 MB request limit (parts are now also cut at about 800 KB), and
any file type was read as CSV (now only `.xlsx` and CSV, with a message for old `.xls`).

The ponytail review of the branch then found 6, all fixed with tests:

1. A plan name with no matching FitFlow plan silently became "don't bring the membership".
   A gym that hadn't created its plans yet could import everyone without memberships, and a
   second import skips them as existing members. Every plan name now needs a choice first.
2. "Membership No." was guessed as the plan column ("Cancellation Date" as mobile, "Mailing
   Address" as email). Identifier headings are now left out; mobile and email match tighter.
3. Picking the same, fixed file again did nothing (browsers fire no change event). The file
   picker is now cleared after reading.
4. `.xlsx` files from .NET's Open XML SDK (`<x:row>` tags) read as empty. Tag prefixes are
   now dropped.
5. The row checks that decide membership dates had no test. They moved to
   `apps/web/src/lib/member-import.ts` with tests (one date + plan length, blank rows,
   repeated mobiles, request splitting by rows and size).
6. Two-digit birth years before 1950 became 20xx. Now only up to 10 years ahead are 20xx.

**Checks:** typecheck, lint and unit tests 19/19 tasks (shared 23, web 9: the `.xlsx` reader
including a prefixed file, and the row checks); API e2e 87/87 (new: skipping existing members, memberships brought
over and checked in, other gym's or PT plans refused, dates in the wrong order refused). A
real `.xlsx` made with Excel 16 (title line, dates as Excel dates, Hindi name, `&` and
quotes, a blank row, a second sheet) went through the reader, the column guesses and the
schema correctly, with Excel's row numbers kept.

**Left out (in FEATURES.md):** old dues (needs an opening-balance record outside the GST
invoice series; tell me how you want dues shown and I'll add it), payment and attendance
history, old member codes or cards (check-in by mobile works), each member's trainer from
the file, old binary `.xls` files (save as `.xlsx` or CSV first).

**When you merge / pull**

- No database change, nothing to migrate.
- `POST /v1/members/import` now returns `skipped` and accepts a `membership` per row.

**Not checked:** the page in a real browser (no click-through), and real exports from YDL or
other products: I have none of their files, so the column guesses are based on common
headings. The column step lets the gym correct any wrong guess; send me a sample export
(with fake data) and I'll tune the guesses.

---

## Phase 2: mobile and training (branch `phase-2-mobile-training`)

Written 2026-12-01. Commits `b98ef94` (slice 1), `98e01d3` (slice 2), `40cd05e` (slice 3),
`59ac74f` (review fixes) and the follow-up that records the hashes.
**Built on `phase-1-front-desk`, not on `main`.** Merge Phase 1 first. If you open the pull
request against `phase-1-front-desk`, GitHub moves it to `main` when that branch is merged
and deleted; or open it against `main` after Phase 1 is in.

**What came in**

- **Staff logins (web, Staff page):** add managers (owner only), receptionists and trainers;
  switch a login off or on; reset a password (both sign the person out). Trainers sign in to
  the app with their mobile; the others use email + password.
- **Training (web, Training page + member page):** exercise library (36 common exercises in
  one click), workout and diet templates, a plan per member (a new one replaces the old and
  keeps it as history), body measurements with BMI and weight change, a personal trainer per
  member.
- **Classes (web, Classes page):** weekly timetable; book members into a day's session; full
  sessions get a waitlist that moves up when someone cancels or places are added.
- **Personal training:** a plan can be a PT package (number of sessions + trainer). Sold like a
  membership with an invoice, runs next to the gym membership, never decides entry. Trainers
  log and undo sessions.
- **Member-app API** (`/v1/me/*`): home, plans, progress, classes (book/cancel own), and a
  signed check-in QR that changes every 2 minutes; the desk scanner reads it like a member code.
- **The app (`apps/mobile`, Expo SDK 58):** members see their membership, dues, PT, the QR,
  their plan, classes and progress; trainers see their clients, log PT sessions, give plans
  from templates, add measurements and see today's classes.
- **Permissions:** new `training.read/write` and `classes.read/write`. Trainers now coach
  (training + classes read); receptionists get classes. A migration adds these to the system
  roles of gyms that already exist.

**Review:** a separate ponytail review of the whole branch found 6 issues, all fixed, with tests:

1. Unfreezing a PT package pushed the member's next gym membership out by the frozen days,
   so they were refused at the door. Only a gym membership's freeze moves later gym
   memberships now.
2. Raising a class's capacity gave the new places to new bookers instead of the waitlist.
3. The sell form kept a trainer picked for a PT plan after switching to a gym plan, and the
   sale failed with no message.
4. The trainer dropdown could show "None" for a member who has a trainer.
5. No test proved that parallel bookings can't overfill a class or that parallel session logs
   can't exceed a package. Both are tested now.
6. PT invoices said "membership"; they now list the personal-training sessions.

**Checks:** build, typecheck, lint and unit tests 21/21 tasks (shared 22, db 5, web 4, API 9);
API e2e 86/86 in 9 suites (2 new: training, classes-pt); `expo-doctor` 20/20; the Android
JavaScript bundle builds (now also in CI). Live run through the web proxy: the Staff, Training
and Classes pages load; adding a trainer, starter exercises, a template (edit and delete
through the proxy), a class and a PT plan all work.

**Left out (in PLAN.md / FEATURES.md):** paying or renewing in the app (needs Razorpay), push
notifications, progress photos and charts, members logging their own workouts, class
attendance, telling a waitlisted member they got a place, trainer commission, app store builds
and app branding (the app still uses Expo's template icons).

**When you merge / pull**

- Run `pnpm install` and `pnpm db:deploy` (4 new migrations; one grants the new permissions
  to existing roles, so staff see the new pages after their next sign-in, within 15 minutes).
- The root `package.json` now pins `@types/react` for the whole workspace
  (`pnpm.overrides`). Without it the Expo app's newer React types broke the web typecheck.
  Upgrade web and mobile together.
- The app uses TypeScript 6 (Expo's choice); the rest of the repo stays on 5.9.
- To try the app: copy `apps/mobile/.env.example` to `apps/mobile/.env`, run `pnpm dev`, then
  `pnpm --filter @fitflow/mobile start`. The demo gym has no trainer: add one on the Staff page.
- CI now runs `pnpm --filter @fitflow/mobile bundle` (about a minute).
- My live check added test data to the local demo gym: a switched-off trainer "Live Trainer",
  a class "Live Zumba …", a PT plan "Live PT …" and the 36 starter exercises.
- Windows: `pnpm` wasn't on PATH in my shell; `corepack enable` (admin) or
  `corepack enable --install-directory <folder on PATH>` fixes it. Stop `pnpm dev` before
  `pnpm db:generate`, or Windows locks the Prisma engine file.

**Not checked:** the app on a real phone or emulator (only typecheck, lint, `expo-doctor` and
the JS bundle; native code was not compiled), a click-through of the new web pages in a real
browser, and CI on GitHub (no `gh` CLI here).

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
