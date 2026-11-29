-- MANUAL STEP — run once in Supabase Dashboard → SQL Editor, then verify.
-- Do NOT auto-apply: only Rishabh's own account becomes admin. The old
-- shared admin credential is deleted and must not be recreated.
-- Requires 2026-11-29_admin_role_gate.sql to have run first (profiles.role).
UPDATE public.profiles
SET role = 'admin'
WHERE id = (SELECT id FROM auth.users WHERE lower(email) = 'rishabhsharma14426@gmail.com');

-- Verify: expect exactly 1 row, role = 'admin'. If 0 rows, the account has
-- no profiles row yet — sign in once first (trigger creates it), then re-run.
SELECT id, role FROM public.profiles
WHERE id = (SELECT id FROM auth.users WHERE lower(email) = 'rishabhsharma14426@gmail.com');
