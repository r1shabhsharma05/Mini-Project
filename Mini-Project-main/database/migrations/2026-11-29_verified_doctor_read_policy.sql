-- Phase B task 8: let any signed-in user read VERIFIED doctor profiles.
-- Apply once in Supabase SQL editor (project yrwjqzbpdigjzzxmmqnm).
-- Until now the only profiles SELECT policies were "own profile" + "admins
-- can view all", so the frontend's verified-only doctor query
-- (Dashboard fetchVerifiedDoctorsForHospital) returned nothing for normal
-- users: verified doctors were invisible to everyone except admins.
-- This policy is the read-time gate: pending / rejected / profile_incomplete
-- doctors stay hidden, verified ones become visible in search and booking.
-- NOTE: a row-level policy exposes every column of a verified row to any
-- authenticated user who queries it (including license_number). The frontend
-- selects only display columns; a tighter fix is a public-doctor view without
-- license_number — flagged as follow-up, not done here.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'profiles'
      AND policyname = 'Anyone can view verified doctors'
  ) THEN
    CREATE POLICY "Anyone can view verified doctors" ON public.profiles
      FOR SELECT USING (
        auth.role() = 'authenticated'
        AND COALESCE(role, 'user') = 'doctor'
        AND verification_status = 'verified'
      );
  END IF;
END $$;
