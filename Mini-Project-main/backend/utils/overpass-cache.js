import { getSupabaseClient } from './appointments-store.js'

// Persistent Overpass cache in Supabase. The 60s in-memory cache in
// healthcare.js dies on every Render sleep/restart; this one survives it.
// No client (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY unset) means no cache
// — callers treat null as a miss and fall through to live Overpass.
const OVERPASS_CACHE_TABLE = process.env.SUPABASE_OVERPASS_CACHE_TABLE || 'overpass_cache'
const HOSPITALS_TABLE = process.env.SUPABASE_HOSPITALS_TABLE || 'hospitals'
const CACHE_TTL_MS = 24 * 60 * 60 * 1000

const buildCacheKey = (lat, lng, radiusKm) =>
  `${Number(lat).toFixed(3)},${Number(lng).toFixed(3)},${radiusKm}`

// Same haversine as healthcare.js getDistanceKm, kept local so this module
// does not import healthcare.js (which imports this module).
const getDistanceKm = (from, to) => {
  const earthRadiusKm = 6371
  const toRadians = (value) => (value * Math.PI) / 180
  const dLat = toRadians(to.lat - from.lat)
  const dLng = toRadians(to.lng - from.lng)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(from.lat)) * Math.cos(toRadians(to.lat)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2)
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

const getCachedHospitals = async (lat, lng, radiusKm) => {
  const supabaseClient = getSupabaseClient()
  if (!supabaseClient) return null

  const { data, error } = await supabaseClient
    .from(OVERPASS_CACHE_TABLE)
    .select('payload')
    .eq('cache_key', buildCacheKey(lat, lng, radiusKm))
    .gt('expires_at', new Date().toISOString())
    .maybeSingle()

  if (error) {
    console.error('Overpass DB cache read failed:', error.message)
    return null
  }

  return Array.isArray(data?.payload) ? data.payload : null
}

const putCachedHospitals = async (lat, lng, radiusKm, hospitals) => {
  const supabaseClient = getSupabaseClient()
  if (!supabaseClient || !Array.isArray(hospitals)) return

  const fetchedAt = new Date()
  const { error } = await supabaseClient
    .from(OVERPASS_CACHE_TABLE)
    .upsert({
      cache_key: buildCacheKey(lat, lng, radiusKm),
      lat: Number(lat),
      lng: Number(lng),
      radius_km: radiusKm,
      payload: hospitals,
      fetched_at: fetchedAt.toISOString(),
      expires_at: new Date(fetchedAt.getTime() + CACHE_TTL_MS).toISOString(),
    }, { onConflict: 'cache_key' })

  if (error) console.error('Overpass DB cache write failed:', error.message)
}

// Seeded real OSM rows (backend/scripts/seed-hospitals.js) inside the radius,
// shaped so healthcare.js normalizeLiveHospital can use them as-is.
const getSeededHospitals = async (lat, lng, radiusKm) => {
  const supabaseClient = getSupabaseClient()
  if (!supabaseClient) return null

  // Rough bounding box first so the table scan stays small, exact distance after.
  const latDelta = radiusKm / 111
  const lngDelta = radiusKm / (111 * Math.cos((lat * Math.PI) / 180))
  const { data, error } = await supabaseClient
    .from(HOSPITALS_TABLE)
    .select('osm_type,osm_id,name,lat,lon,tags,address')
    .gte('lat', lat - latDelta)
    .lte('lat', lat + latDelta)
    .gte('lon', lng - lngDelta)
    .lte('lon', lng + lngDelta)

  if (error) {
    console.error('Seeded hospitals read failed:', error.message)
    return null
  }

  const origin = { lat, lng }
  return (data || [])
    .filter((row) => getDistanceKm(origin, { lat: row.lat, lng: row.lon }) <= radiusKm)
    .map((row) => ({
      type: row.osm_type,
      id: row.osm_id,
      lat: row.lat,
      lon: row.lon,
      tags: row.tags || {},
      displayName: row.name,
      displayAddress: row.address,
    }))
}

export { CACHE_TTL_MS, getCachedHospitals, getSeededHospitals, putCachedHospitals }
