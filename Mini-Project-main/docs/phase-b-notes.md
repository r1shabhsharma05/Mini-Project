# Phase B — Healthcare Hub P2 data upgrades (code only, 2026-11-29)

Local clone only. No push, no deploy, no live DB writes were done in this
phase. All SQL below must be applied manually in the Supabase SQL editor
(project `yrwjqzbpdigjzzxmmqnm`) and all scripts run only on Rishabh's word.
Step detail lives here, not in README (README is a real README, never a
build-step log). README was NOT updated in this phase because its file is
part of the frozen Phase A set — one user-facing change needs a README line
when Phase A unfreezes: booking a pending/rejected doctor now returns 403
(see task 8).

## Status

- Task 6 — Overpass cache / pre-seed: DONE (code). Seed NOT run live (Overpass
  was at capacity / timing out all day — see evidence; seed script retries
  with backoff and exits cleanly with nothing written).
- Task 7 — JSON → Supabase: DONE (code). Migration script NOT run live
  (`--apply` needs Rishabh's word + env on the machine that runs it).
- Task 8 — Doctor verification flow: DONE (code). Needs the RLS migration
  applied to take effect (see below).
- Task 9 — Appointment reminders via email: DONE (code, hook only).
  No Brevo API key is available to this project — see "Needs from Rishabh".

## Task 6 — Overpass cache / pre-seed

Serve order (unchanged labels, 15s timeout kept):
DB cache (24h TTL) → live Overpass → seeded `hospitals` table → synthetic
fallback labelled "Sample data". Seeded rows are real OSM data, so they keep
source "OpenStreetMap".

New files:
- `backend/utils/overpass-cache.js` — `getCachedHospitals` /
  `putCachedHospitals` (24h TTL) / `getSeededHospitals` (bbox + exact
  distance). No Supabase env = cache miss, live path unchanged.
- `backend/scripts/seed-hospitals.js` — one-time Mathura dump
  (27.4924, 77.6737, 50 km). `npm run seed:hospitals -- --dry-run` fetches
  only; without the flag it upserts into `hospitals`. Retries 3× with
  10s/30s backoff (Overpass itself recommends exponential backoff).
- `database/migrations/2026-11-29_overpass_cache_and_hospitals.sql` —
  `overpass_cache` + `hospitals` tables, RLS enabled with NO policies
  (service-role key only; frontend never touches them).

Changed: `backend/utils/healthcare.js` — endpoint loop extracted to exported
`fetchOverpassElements` (shared by live path + seed script); endpoints are
now `[overpass-api.de, overpass.private.coffee, overpass.kumi.systems]`;
`fetchLiveHospitals` tries the seeded table before the synthetic fallback.

Endpoint evidence (curl from this VM, 2026-11-29 ~12:30 IST):
- overpass-api.de — interpreter 502 "at capacity, all query workers busy,
  queue full" (twice); /api/status 406.
- overpass.private.coffee — /api/status 200 once, empty once; interpreter
  timed out at 25s and 30s.
- overpass.kumi.systems — /api/status timed out once, then 200 in 1.46s;
  interpreter timed out at 20s.
- One live call DID succeed during backend testing (287 hospitals,
  source OpenStreetMap, 32.4s — two endpoints timed out first, the third
  answered), and the repeat call hit the 60s in-memory cache (0.087s).
  Conclusion: no endpoint is reliable right now; keep all three, which is
  exactly why the DB cache + seed table exist. The wiki's current second
  endpoint (private.coffee) is now second in the list; kumi stays third
  because it still answers /api/status.

Weekly refresh (manual, no paid jobs): re-run
`npm run seed:hospitals` from any machine with `SUPABASE_URL` +
`SUPABASE_SERVICE_ROLE_KEY` set, when Overpass is responsive. Or a free
Render cron calling the same script weekly — documented option, NOT created.

## Task 7 — JSON → Supabase

Finding: the stores were ALREADY Supabase-first with a file fallback
(`appointments-store.js` / `favorites-store.js`, service-role key from env
only) and the tables + RLS already exist in `database/schema.sql`. What was
actually broken:
- `mapAppointmentToRow` dropped `email` and all approval fields, so a
  booking saved to Supabase lost its contact email and pending/approved
  state (the JSON rows carry email; 3 rows, 0 favorites in the files).
- `approveAppointment` / `rejectAppointment` on the Supabase path set only
  `status`, not `approval_status` / `approved_at` / `approved_by`.
- No `email` column on `appointments`; no UPDATE policy, so the frontend's
  direct upsert (`persistAppointmentToSupabase`) fails on repeat bookings.

Fixed in code + `database/migrations/2026-11-29_appointments_email_and_update_policy.sql`
(email column + "Users can update their own appointments" policy).
`getSupabaseClient` and the row mappers are now exported for reuse;
`favorites-store.js` mapper extracted to `mapFavoriteToRow` (same behaviour).

New: `backend/scripts/migrate-json-to-supabase.js` —
`npm run migrate:json -- --dry-run` (plan only) /
`npm run migrate:json -- --apply` (idempotent upsert on row id).
Dry run verified locally: 3 appointments, 0 favorites, row keys now include
`email, approval_status, approved_at, approved_by`. Do NOT run `--apply`
live without Rishabh's word. After a successful `--apply`, keep
`backend/data/*.json` as a local backup.

Still needs: `SUPABASE_SERVICE_ROLE_KEY` on Render (backend env). Without
it the server keeps the file fallback and logs the warning — bookings still
work, they just don't survive a redeploy.

## Task 8 — Doctor verification flow

Finding: approve/reject was ALREADY wired (AdminPanel → RPC
`admin_update_doctor_verification`) and the frontend ALREADY only lists
verified doctors (`fetchVerifiedDoctorsForHospital` filters
`verification_status = 'verified'`). Two holes remained:
1. RLS had no policy letting non-admins read verified profiles (only "own
   profile" + "admins can view all"), so the verified-only query returned
   nothing for normal users — verified doctors were invisible to everyone
   except admins.
2. `POST /api/appointments` accepted any doctor name, including a real
   pending/rejected profile, via a direct API call.

Fixed:
- `database/migrations/2026-11-29_verified_doctor_read_policy.sql` — policy
  "Anyone can view verified doctors" (authenticated + role=doctor +
  verification_status=verified). Pending/rejected/profile_incomplete stay
  hidden. Apply it for the fix to take effect.
- `backend/utils/doctor-verification.js` — `assertDoctorBookable(name)`:
  blocks only when the name matches a real doctor profile that is NOT
  verified; derived/synthetic hospital doctors (no profile) still book.
  Wired into `POST /api/appointments` → 403
  "This doctor is <status> verification and cannot be booked yet."
  Without Supabase env the check logs a warning and fails open (booking
  proceeds) rather than blocking all bookings when the key is missing.

Known limitation: the frontend ALSO upserts the booking directly to
Supabase after the backend 201 (`persistAppointmentToSupabase`), but it only
runs after a successful backend call, so a 403 stops the UI flow. A direct
client write to the `appointments` table bypasses the check — closing that
needs a DB trigger, flagged as follow-up, not built here.
Note: a row-level policy exposes every column of a verified row to any
authenticated user who queries it (including `license_number`). The frontend
selects only display columns; a public-doctor view without `license_number`
would be the tighter fix — flagged as follow-up.

## Task 9 — Appointment reminders via email

Same pattern as LocalKart (`backend/controllers/authController.js`):
Brevo HTTP API (`POST https://api.brevo.com/v3/smtp/email`, `api-key`
header), NOT SMTP — Render's outbound SMTP times out, HTTPS works.
Free plan 300/day; sender address must be verified in Brevo first.

New: `backend/utils/reminders.js` — `sendAppointmentReminderEmail` /
`maybeSendBookingReminder`. Wired into `POST /api/appointments` after save,
fire-and-forget: a mail failure never fails the booking. Sends a booking
confirmation/reminder to the email captured on the booking form.
A timed "24h before" reminder needs a scheduler — NOT built (no paid jobs);
`sendAppointmentReminderEmail` is exported so a future cron endpoint can
reuse it.

Key status: the Secure Vault holds a brevo.com *login* (username/password
fields, metadata only — value never read), NOT an API key, so no Brevo key
is available to this project. With env unset the hook logs
"Appointment reminders are not configured. Missing: BREVO_API_KEY,
BREVO_FROM." and booking proceeds. Verified locally with a stubbed fetch:
correct URL, api-key header, sender, recipient, subject, body — no real
mail was sent.

## Needs from Rishabh / parent (exact next steps)

1. Apply 3 SQL migrations in Supabase SQL editor, in any order:
   `2026-11-29_overpass_cache_and_hospitals.sql`,
   `2026-11-29_appointments_email_and_update_policy.sql`,
   `2026-11-29_verified_doctor_read_policy.sql`.
2. Render backend env: set `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`
   (tasks 6–8 need them; without them the file fallback + fail-open
   behaviour continues) and `BREVO_API_KEY` + `BREVO_FROM` (task 9; sender
   must be verified in Brevo). Never put any of these in code or the
   frontend.
3. Run `node backend/scripts/seed-hospitals.js` once when Overpass is
   responsive (it was at capacity all day 2026-11-29), then weekly.
   Run `node backend/scripts/migrate-json-to-supabase.js --apply` once for
   the 3 existing JSON appointments (0 favorites to migrate).
4. README line for the 403 (booking a pending/rejected doctor) when the
   Phase A freeze lifts — `README.md` was deliberately not touched here.

## Local verification (2026-11-29, no live services)

- `node --check`: 9/9 backend files pass (server + 6 utils + 2 scripts).
- Unit checks (`/tmp/phase-b-checks.mjs`, throwaway): task 8 gate 5/5
  (verified passes, pending/rejected block, synthetic name passes, empty
  passes); task 7 mappers round-trip email + approval + favorite; task 6
  seed mapper (canned element → row, coord-less element skipped); task 9
  config error without env, stubbed-Brevo payload correct, no real mail.
- Migrate dry run: 3 appointments / 0 favorites, no writes.
- Seed dry run: 3 attempts, 0 elements — Overpass at capacity; exit 1,
  nothing written (honest failure, not a pass).
- Backend live run (PORT=5001, no env): `/api/health` ok; POST appointment
  201 (email + approvalStatus preserved, reminder skipped with warning);
  GET 1 row; DELETE 200; favorites POST 201 / GET 1 / DELETE 200.
  Test rows were deleted afterwards; `backend/data/*.json` unchanged.
- Hospitals with coords: 287 rows, all source OpenStreetMap, 32.4s first
  call (endpoint timeouts first), 0.087s repeat (in-memory cache hit).
  Without coords: 4 fallback rows, source "Mock data".
- Frontend `npm run build`: green in 8.82s (pre-existing chunk-size warning
  only; no frontend file was changed).

## Flags (pre-existing, NOT touched, for parent)

- `backend/utils/records-store.js` (dead code — nothing imports it) has a
  HARDCODED Supabase URL + anon key as env fallbacks. That is a key in
  code; rotation / removal needs Rishabh's word (out of Phase B scope).
- `Dashboard.jsx` direct Supabase upsert (`persistAppointmentToSupabase`)
  omits `email` — backend now preserves it, but the frontend sync path
  still drops it. `Dashboard.jsx` is a frozen Phase A file; left for parent.
- No push, no deploy, no live writes were done. HEAD is still `aa443a6`.
