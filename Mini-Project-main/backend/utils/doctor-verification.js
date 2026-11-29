import { getSupabaseClient, normalizeDoctorName } from './appointments-store.js'

// Read-time gate for doctor verification (Phase B task 8). The Admin Panel
// already approves/rejects via the admin_update_doctor_verification RPC and
// the frontend already only *lists* verified doctors — but two holes remained:
// (1) RLS let nobody except admins read verified profiles, so the verified
// list came back empty for normal users (fixed by the companion migration),
// (2) booking accepted any doctor name, including a real pending/rejected
// profile, via a direct API call. This module closes (2); (1) is SQL-only.
const matchUnverifiedDoctor = (doctorRows, doctorName) => {
  const wanted = normalizeDoctorName(doctorName)
  if (!wanted) return null
  const match = (doctorRows || []).find(
    (row) => normalizeDoctorName(row?.name || '') === wanted,
  )
  if (!match) return null
  // No matching real profile (e.g. a derived hospital doctor) is not a block:
  // only a real profile that has not been approved is.
  return String(match.verification_status || '').toLowerCase() === 'verified' ? null : match
}

const assertDoctorBookable = async (doctorName) => {
  const supabaseClient = getSupabaseClient()
  if (!supabaseClient) {
    // WHY: without a service-role client we cannot check profiles, so the
    // gate cannot run. Fail open (booking proceeds) rather than blocking all
    // bookings when Supabase env is missing; the check runs whenever the key
    // is configured, which is the live Render setup.
    console.warn('Doctor verification check skipped: Supabase env missing.')
    return { blocked: false }
  }

  const { data, error } = await supabaseClient
    .from('profiles')
    .select('id,name,verification_status')
    .eq('role', 'doctor')

  if (error) {
    console.error('Doctor verification lookup failed:', error.message)
    return { blocked: false }
  }

  // shortcut: scans doctor profiles in JS; fine at this scale, upgrade to a
  // server-side ilike query if the doctor list grows past a few hundred.
  const unverified = matchUnverifiedDoctor(data || [], doctorName)
  if (!unverified) return { blocked: false }
  return { blocked: true, status: unverified.verification_status || 'pending' }
}

export { assertDoctorBookable, matchUnverifiedDoctor }
