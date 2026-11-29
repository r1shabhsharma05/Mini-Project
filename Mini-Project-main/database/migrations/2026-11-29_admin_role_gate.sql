-- Phase A (29 Nov 2026): admin is decided by profiles.role only.
-- The old hardcoded admin credential is gone from AuthModal, and is_admin()
-- no longer trusts user_metadata or a hardcoded email. The admin RLS
-- policies ("Admins can view/update all profiles", added 2026-04-13) are
-- re-gated by this is_admin() redefinition — no new policies needed.
-- Apply in Supabase SQL Editor BEFORE deploying the frontend that reads
-- profiles.role: until this runs, profiles.role may be NULL and every
-- login reads as 'user' (fail closed, doctors included).

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'user';

-- Backfill only rows the trigger left without a role. Metadata is
-- client-settable, so only 'doctor' is copied; 'admin' is never granted
-- here — promotion is a separate manual step (database/promote-admin-manual.sql).
UPDATE public.profiles p
SET role = CASE
  WHEN u.raw_user_meta_data->>'role' = 'doctor' THEN 'doctor'
  ELSE 'user'
END
FROM auth.users u
WHERE u.id = p.id AND p.role IS NULL;

-- Normalize anything older triggers wrote outside the allowed set
-- ('patient', or 'admin' copied from client-set metadata). Admin is
-- re-granted only by the manual promotion step afterwards.
UPDATE public.profiles
SET role = 'user'
WHERE role NOT IN ('user', 'doctor', 'admin');

ALTER TABLE public.profiles
  ALTER COLUMN role SET DEFAULT 'user',
  ALTER COLUMN role SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_role_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_role_check CHECK (role IN ('user', 'doctor', 'admin'));
  END IF;
END $$;

-- Keep the live trigger in step with database/schema.sql: new profiles get
-- their role from metadata, clamped so 'admin' can never come from a signup.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, name, username, member_id, role)
  VALUES (
    new.id,
    new.raw_user_meta_data->>'full_name',
    lower(split_part(new.email, '@', 1)) || '_' || right(replace(new.id::text, '-', ''), 6),
    format(
      '%s@%s',
      public.member_id_base(COALESCE(new.raw_user_meta_data->>'first_name', new.raw_user_meta_data->>'full_name'), new.email),
      nextval('public.profile_member_id_seq')
    ),
    CASE WHEN new.raw_user_meta_data->>'role' = 'doctor' THEN 'doctor' ELSE 'user' END
  );
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Admin check reads the server-side profiles.role only. The previous
-- versions trusted user_metadata (client-settable at signup) and, in the
-- 2026-04-13 fix migration, a hardcoded admin email.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
