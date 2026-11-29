// One-time migration of the ephemeral JSON rows into Supabase.
//   node scripts/migrate-json-to-supabase.js --dry-run   # plan only, no writes
//   node scripts/migrate-json-to-supabase.js --apply     # upsert into live tables
// --apply needs SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in the environment.
// Idempotent: upserts on the row id, so re-running it only overwrites the
// same rows. Do NOT run --apply against live Supabase from here without
// Rishabh's word. After a successful --apply, keep backend/data/*.json as a
// local backup; the server already prefers Supabase whenever the env is set.
import {
  getSupabaseClient,
  mapAppointmentToRow,
  readAppointments,
} from '../utils/appointments-store.js'
import { mapFavoriteToRow, readFavorites } from '../utils/favorites-store.js'

const main = async () => {
  const apply = process.argv.includes('--apply')
  const appointments = await readAppointments()
  const favorites = await readFavorites()
  const appointmentRows = appointments.map(mapAppointmentToRow)
  const favoriteRows = favorites.map(mapFavoriteToRow)

  console.log(`Appointments in JSON: ${appointmentRows.length}`)
  console.log(`Favorites in JSON: ${favoriteRows.length}`)
  if (appointmentRows.length > 0) {
    console.log('Sample appointment row keys:', Object.keys(appointmentRows[0]).join(', '))
  }

  if (!apply) {
    console.log('Dry run: no database writes. Re-run with --apply to migrate.')
    return
  }

  const supabaseClient = getSupabaseClient()
  if (!supabaseClient) {
    console.error('SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing. Nothing was written.')
    process.exitCode = 1
    return
  }

  if (appointmentRows.length > 0) {
    const { error } = await supabaseClient.from('appointments').upsert(appointmentRows, { onConflict: 'id' })
    if (error) {
      console.error('Appointments upsert failed:', error.message)
      process.exitCode = 1
      return
    }
    console.log(`Migrated ${appointmentRows.length} appointments.`)
  }

  if (favoriteRows.length > 0) {
    const { error } = await supabaseClient.from('hospital_favorites').upsert(favoriteRows, { onConflict: 'id' })
    if (error) {
      console.error('Favorites upsert failed:', error.message)
      process.exitCode = 1
      return
    }
    console.log(`Migrated ${favoriteRows.length} favorites.`)
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
