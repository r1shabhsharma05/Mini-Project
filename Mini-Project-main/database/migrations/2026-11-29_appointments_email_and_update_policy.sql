-- Phase B task 7: finish the JSON → Supabase migration for appointments.
-- Apply once in Supabase SQL editor (project yrwjqzbpdigjzzxmmqnm).
-- 1. The appointments table had no email column, so the Supabase path
--    silently dropped the booking contact email the JSON rows carry.
-- 2. The frontend syncs a booking with a direct upsert (Dashboard
--    persistAppointmentToSupabase), which needs an UPDATE policy as well as
--    the existing INSERT one; without it the upsert fails on repeat bookings.

ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS email TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'appointments'
      AND policyname = 'Users can update their own appointments'
  ) THEN
    CREATE POLICY "Users can update their own appointments" ON public.appointments
      FOR UPDATE USING (auth.uid()::text = user_id)
      WITH CHECK (auth.uid()::text = user_id);
  END IF;
END $$;
