# FitFlow mobile (member + trainer app)

One Expo (React Native) app; the screens depend on who signs in:

- **Members:** membership status, dues and PT packages; a check-in QR code (signed, changes
  every minute, the desk scanner reads it); their workout and diet plan; class booking with
  waitlist; progress (measurements, BMI, weight change).
- **Trainers:** their clients (assigned and PT), each client's health notes, plans and
  progress; log a PT session; give a plan from a template; add measurements; today's classes
  and who is booked.

Owners and front-desk staff use the web panel; the app tells them so.

Expo SDK 58 (React Native 0.88, React 19.3), Expo Router, TanStack Query. Read
[AGENTS.md](AGENTS.md) before changing Expo code: APIs change between SDK releases.

## Run it

```bash
cp apps/mobile/.env.example apps/mobile/.env   # EXPO_PUBLIC_API_URL: the API as the phone sees it
pnpm dev                                        # API + web (the app needs the API)
pnpm --filter @fitflow/mobile start             # Expo dev server: press a (Android) or scan the QR
```

Sign in with gym ID `demo` and the mobile number of a member or trainer. In development the
login code is printed in the API console. The demo seed has members but no trainer: add one
on the web panel (Staff).

The app uses native modules (secure storage, SVG) that are in Expo Go; a development build
(`npx expo run:android`) works too.

## Checks

- `pnpm --filter @fitflow/mobile typecheck` and `lint` (also run by `pnpm typecheck` / `pnpm lint`).
- `pnpm --filter @fitflow/mobile bundle`: builds the Android JavaScript bundle with Metro, no
  device needed (CI runs it). It does not compile native code.

## How it talks to the API

- Tokens come from `POST /v1/auth/otp/verify` and are kept in `expo-secure-store`.
- `src/lib/api.ts` adds the access token, and on a 401 refreshes once (one refresh shared by
  parallel requests, because refresh tokens rotate and a reused one ends every session). Only
  a 400/401 from refresh signs the person out; network errors keep the session.
- Members use `/v1/me/*` only (their own data); trainers use the staff endpoints their role allows.

`@types/react` is pinned to the web app's version for the whole workspace (root `pnpm.overrides`):
Next.js picks up whichever copy pnpm hoists, and two versions break the web typecheck. It is
excluded from Expo's version check (`expo.install.exclude` in package.json). Move both apps to
the newer types together.

Not yet: paying or renewing in the app (needs Razorpay), push notifications, progress photos.
