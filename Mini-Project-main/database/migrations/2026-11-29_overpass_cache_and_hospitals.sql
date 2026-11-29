-- Phase B task 6: persistent Overpass cache + seeded hospitals table.
-- Apply once in Supabase SQL editor (project yrwjqzbpdigjzzxmmqnm).
-- RLS is enabled with NO public policies on purpose: only the service-role
-- key (backend, Render env) can read/write these tables. The frontend never
-- touches them; it only sees the backend's normalized response.

CREATE TABLE IF NOT EXISTS public.overpass_cache (
  cache_key TEXT PRIMARY KEY,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  radius_km INTEGER NOT NULL,
  payload JSONB NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS public.hospitals (
  osm_type TEXT NOT NULL,
  osm_id BIGINT NOT NULL,
  name TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lon DOUBLE PRECISION NOT NULL,
  tags JSONB NOT NULL DEFAULT '{}'::jsonb,
  address TEXT NOT NULL DEFAULT 'Address not available',
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT hospitals_osm_unique UNIQUE (osm_type, osm_id)
);

CREATE INDEX IF NOT EXISTS hospitals_lat_lon_idx ON public.hospitals (lat, lon);

ALTER TABLE public.overpass_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hospitals ENABLE ROW LEVEL SECURITY;
-- No policies: service-role key bypasses RLS; anon/authenticated get nothing.
