# Healthcare Hub — Changelog

Step-level detail lives here, not in the README (29 Nov 2026 rule: the README
is a real README, never a build-step log).

## 29 Nov 2026 — Phase A: P0 security (hardcoded admin + anon key + plaintext password)

No push / deploy was made with this change. Apply order matters (below).

### 1. Hardcoded admin credential removed — DONE (code)
- `frontend-react/src/components/AuthModal.jsx`: deleted the hardcoded
  admin email/password check and the auto-create-admin-on-first-login
  branch. Login is now one path for every role: `signInWithPassword`,
  then the tab (User / Doctor / Admin) is checked against `profiles.role`
  via `frontend-react/src/utils/profileRole.js` (`fetchProfileRole`).
  Admin is never decided by `user_metadata` (client-settable at signup).
- `frontend-react/src/App.jsx`: the panel shown (Admin / Doctor /
  Dashboard) is decided by the fetched `profiles.role`, not metadata.
  The app shows the loading screen until the role fetch resolves, so no
  panel flashes before the gate is known. Role lookup fails closed to
  `'user'`.
- `frontend-react/src/utils/profileRole.js` (new): `normalizeProfileRole`
  clamps any value outside `user` / `doctor` / `admin` to `'user'`;
  `fetchProfileRole` returns `'user'` for a missing row or query error.
- `database/migrations/2026-11-29_admin_role_gate.sql` (new, run first):
  adds `profiles.role` (`TEXT DEFAULT 'user'`, `CHECK role IN
  ('user','doctor','admin')`, backfills NULL roles from metadata with
  only `'doctor'` copied, normalizes anything else — including
  `'patient'` from the 2026-04-22 trigger and `'admin'` copied from
  metadata — to `'user'`), redefines `handle_new_user` with the same
  clamp, and redefines `is_admin()` to read `profiles.role` only.
  The existing admin RLS policies ("Admins can view/update all
  profiles", added 2026-04-13) are re-gated by this redefinition; no new
  policies were needed. AdminPanel reads doctor profiles through those
  policies plus the `admin_update_doctor_verification` RPC, which also
  calls `is_admin()`.
- `database/schema.sql`: `profiles` now declares the `role` column and
  the clamped `handle_new_user` trigger, matching the migration.
- `database/migrations/2026-04-13_fix_admin_permissions_by_email.sql`:
  retired to a stub. Its original body wrote a shared admin email into
  `auth.users` metadata and hardcoded that email into `is_admin()`; it
  must not be restored.
- `database/promote-admin-manual.sql` (new, NOT in `migrations/`):
  the exact SQL to promote Rishabh's own account
  (`rishabhsharma14426@gmail.com`) to admin, plus a verify query.
  Run once in Supabase Dashboard → SQL Editor. The old shared admin
  account loses admin when the gate migration runs; nothing recreates it.
- Deploy order: (1) run `2026-11-29_admin_role_gate.sql`, (2) run
  `promote-admin-manual.sql`, (3) deploy the frontend. Until step 1
  runs, the new frontend reads every login as `'user'` (fail closed —
  doctors included — so do not deploy before the migration).
- Live verification still needed (parent/browser): sign in as Rishabh,
  Admin Panel opens; sign in as a plain user on the Admin tab, access
  is refused with "This account is not an admin account."

### 2. Hardcoded Supabase anon-key fallback removed — DONE (code)
- `frontend-react/src/utils/supabase.js`: reads `VITE_SUPABASE_URL` /
  `VITE_SUPABASE_ANON_KEY` from env only and throws a clear error when
  either is missing. No fallback value anywhere.
- Dashboard steps still needed (parent/browser, before deploy):
  (a) set `VITE_SUPABASE_ANON_KEY` in the Vercel dashboard
  (Production) — the app currently has no key set there and will fail
  fast after this deploy until it is set; (b) rotate the key in
  Supabase Dashboard → Settings → API — the old key was committed in
  public git history. The anon key is publishable by design; RLS is the
  real protection, but rotation is still required because it was
  committed.

### 3. `profiles.login_password` dropped — DONE (code)
- `database/schema.sql`: column removed. `database/migrations/
  2026-11-29_drop_login_password.sql` (new): `DROP COLUMN IF EXISTS`.
- Same-defect cleanup in `frontend-react/src/components/Dashboard.jsx`:
  the column is no longer selected/written; the Google-sign-in
  auto-generate-and-store-a-password block is deleted (it also changed
  the user's auth password silently); passwords are no longer written
  to `user_metadata` or to `localStorage` (`profileDraft:*`); the
  password field is now a blank change-password field
  (`type="password"`, `autocomplete="new-password"`, cleared after
  save). Changing the password still works via `auth.updateUser`.
- Live column NOT confirmed: the saved Supabase Management API token
  returns 403 for this project (scoped to another org/project), so the
  live `profiles` definition could not be read. Verify the live column
  first (Supabase Dashboard → Table Editor → profiles) before running
  the drop; the migration is safe to run either way (`IF EXISTS`).

### Known leftover found, NOT fixed in this phase (out of scope)
- `database/migrations/2026-04-22_doctor_search_and_id_sync.sql`
  created policy "Doctors can view patient documents" on `documents`
  with `USING (true)` — any authenticated user can read all patient
  documents. Needs a proper role-scoped policy; flagged for a follow-up,
  not silently fixed here.

## 29 Nov 2026 — Phase A: P1 Gemini check
- No Gemini key exists in the Secure Vault (vault holds website logins
  only; no Gemini/Google-AI entry) and no Gemini connector is
  configured. No key was invented. The backend branch is unchanged:
  `GEMINI_API_KEY` set → Gemini (`GEMINI_MODEL`, default
  `gemini-3.8-flash` — changed from `gemini-2.0-flash` after Google retired
  it; live 404 on 29 Nov 2026 named `gemini-3.8-flash` as the replacement); absent → honest 503. Locally verified: with no
  key, `POST /api/chat` returns 503 with the "not set up yet" message.
- To turn AI chat on: Rishabh adds his Gemini key via Vault, then set
  `GEMINI_API_KEY` in the Render dashboard (service
  `healthcare-hub-backend`) — see README Deployment section.

## 29 Nov 2026 — Admin view, booking date, chat stream fixes
- Admins can now switch between the Admin Approval Panel and the patient dashboard (role-gate unchanged); booking date input commits on blur/submit with strict DD-MM-YYYY / YYYY-MM-DD parsing and a local-timezone default (was UTC); `/api/chat/stream` no longer ends empty on a streaming failure — it falls back to the one-shot Gemini call and returns a real 502 instead of an empty 200.
