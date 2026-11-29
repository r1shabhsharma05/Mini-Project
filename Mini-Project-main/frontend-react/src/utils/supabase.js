import { createClient } from '@supabase/supabase-js'

// Env only — no hardcoded fallback. The anon key is publishable by design,
// but RLS is the real protection, and a key committed to git history must be
// rotated (Supabase Dashboard → Settings → API) before relying on it.
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  throw new Error(
    'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Set them in frontend-react/.env locally, or in the Vercel dashboard (Production) for deploys.',
  )
}

export const supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
