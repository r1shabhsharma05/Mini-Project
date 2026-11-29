// Roles come from profiles.role (server-side). user_metadata is client-settable
// at signup, so it must never decide admin access.
export const PROFILE_ROLES = ['user', 'doctor', 'admin']

export function normalizeProfileRole(value) {
  return PROFILE_ROLES.includes(value) ? value : 'user'
}

// Fail closed: a missing row, an unknown value, or a query error reads as a plain user.
export async function fetchProfileRole(userId, client) {
  if (!userId || !client) return 'user'
  const { data, error } = await client
    .from('profiles')
    .select('role')
    .eq('id', userId)
    .maybeSingle()
  if (error) return 'user'
  return normalizeProfileRole(data?.role)
}
