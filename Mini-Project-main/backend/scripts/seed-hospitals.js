// One-time Overpass dump for the Mathura region into the `hospitals` table.
// Run manually (never in the request path, never on a schedule that costs):
//   node scripts/seed-hospitals.js --dry-run   # fetch only, print count, no writes
//   node scripts/seed-hospitals.js             # fetch once, upsert rows
// Needs SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in the environment (Render
// dashboard for the live project). Re-run weekly to refresh; the app itself
// never writes this table. Do NOT run against live Supabase from here without
// Rishabh's word — the script only writes when those env vars are present.
import { fetchOverpassElements } from '../utils/healthcare.js'
import { getSupabaseClient } from '../utils/appointments-store.js'

const MATHURA_LAT = 27.4924
const MATHURA_LNG = 77.6737
const MATHURA_RADIUS_KM = 50
const MAX_ATTEMPTS = 3
const BACKOFF_MS = [10000, 30000]

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const mapOverpassElementToHospitalRow = (element) => {
  const lat = element?.lat ?? element?.center?.lat
  const lon = element?.lon ?? element?.center?.lon
  if (typeof lat !== 'number' || typeof lon !== 'number') return null

  const tags = element?.tags || {}
  const address = tags['addr:full'] || [
    tags['addr:housenumber'],
    tags['addr:street'],
    tags['addr:suburb'],
    tags['addr:city'],
    tags['addr:state'],
  ].filter(Boolean).join(', ') || 'Address not available'

  return {
    osm_type: element.type || 'node',
    osm_id: element.id,
    name: tags.name || tags.operator || 'Hospital',
    lat,
    lon,
    tags,
    address,
    fetched_at: new Date().toISOString(),
  }
}

const fetchWithBackoff = async () => {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const elements = await fetchOverpassElements(MATHURA_LAT, MATHURA_LNG, MATHURA_RADIUS_KM)
    if (elements.length > 0) return elements
    if (attempt < MAX_ATTEMPTS) {
      console.log(`Overpass returned nothing (attempt ${attempt}/${MAX_ATTEMPTS}); retrying in ${BACKOFF_MS[attempt - 1] / 1000}s…`)
      await sleep(BACKOFF_MS[attempt - 1])
    }
  }
  return []
}

const main = async () => {
  const dryRun = process.argv.includes('--dry-run')
  const elements = await fetchWithBackoff()
  const rows = elements.map(mapOverpassElementToHospitalRow).filter(Boolean)
  const unique = [...new Map(rows.map((row) => [`${row.osm_type}-${row.osm_id}`, row])).values()]

  console.log(`Overpass elements: ${elements.length}, usable hospital rows: ${unique.length}`)
  unique.slice(0, 3).forEach((row) => console.log(`- ${row.name} (${row.lat}, ${row.lon})`))

  if (unique.length === 0) {
    console.error('No hospital rows fetched — Overpass is likely at capacity. Retry later; nothing was written.')
    process.exitCode = 1
    return
  }

  if (dryRun) {
    console.log('Dry run: no database writes.')
    return
  }

  const supabaseClient = getSupabaseClient()
  if (!supabaseClient) {
    console.error('SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing. Nothing was written.')
    process.exitCode = 1
    return
  }

  const { error } = await supabaseClient
    .from('hospitals')
    .upsert(unique, { onConflict: 'osm_type,osm_id' })
  if (error) {
    console.error('Hospitals upsert failed:', error.message)
    process.exitCode = 1
    return
  }

  console.log(`Seeded ${unique.length} hospitals.`)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}

export { mapOverpassElementToHospitalRow }
