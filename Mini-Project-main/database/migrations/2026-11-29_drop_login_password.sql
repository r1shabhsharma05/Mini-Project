-- Phase A (29 Nov 2026): plaintext passwords must never be stored in profiles.
-- The frontend no longer reads or writes this column, and no longer stores
-- a password in user_metadata or localStorage either. Run AFTER verifying
-- the live column exists (Supabase Dashboard → Table Editor → profiles);
-- DROP COLUMN IF EXISTS makes it safe to run regardless.
ALTER TABLE public.profiles DROP COLUMN IF EXISTS login_password;
