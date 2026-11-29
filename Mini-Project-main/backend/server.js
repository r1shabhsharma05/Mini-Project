import express from 'express'
import cors from 'cors'
import dotenv from 'dotenv'
import { GoogleGenerativeAI } from '@google/generative-ai'
import { fileURLToPath } from 'url'
import path from 'path'
import {
  buildHospitalDetail,
  createAppointmentRecord,
  fetchLiveHospitals,
  getNearbyPlaces,
  searchHospitals,
  searchServices,
} from './utils/healthcare.js'
import {
  addAppointment,
  approveAppointment,
  deleteAppointmentForUser,
  listAppointmentsForDoctor,
  listAppointmentsForUser,
  rejectAppointment,
} from './utils/appointments-store.js'
import {
  addFavoriteHospital,
  deleteFavoriteHospitalForUser,
  listFavoriteHospitalsForUser,
} from './utils/favorites-store.js'
import { assertDoctorBookable } from './utils/doctor-verification.js'
import { maybeSendBookingReminder } from './utils/reminders.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
dotenv.config({ path: path.join(__dirname, '.env') })

const app = express()
app.use(cors())
app.use(express.json())

app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.url}`)
  next()
})

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'healthcare-hub-backend',
    aiProvider: AI_PROVIDER,
    geminiModel: AI_PROVIDER === 'gemini' ? GEMINI_MODEL : undefined,
    ollamaModel: process.env.OLLAMA_MODEL || 'llama3.2:1b',
    time: new Date().toISOString(),
  })
})

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434'
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2:1b'
const OLLAMA_NUM_PREDICT_RAW = Number.parseInt(process.env.OLLAMA_NUM_PREDICT || '220', 10)
const OLLAMA_NUM_PREDICT = Number.isFinite(OLLAMA_NUM_PREDICT_RAW)
  ? Math.min(512, Math.max(96, OLLAMA_NUM_PREDICT_RAW))
  : 220
const GREETING_ONLY_PATTERN = /^(hi+|hii+|hello+|hey+|hlo+|hlw+|hle+|namaste+|namaskar+|salam+)\b[\s!.?]*$/i
const GREETING_REPLY = 'Hi! How can I assist you today?'

const isGreetingOnlyMessage = (message) => GREETING_ONLY_PATTERN.test(String(message || '').trim())

// AI provider: Gemini when a key is configured (works on hosted backends like
// Render), otherwise the local Ollama server. Set GEMINI_API_KEY on Render to
// enable it; no key is ever hardcoded here.
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || ''
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash' // WHY: Google retired gemini-2.0-flash (live 404, 29 Nov 2026) and its own error names gemini-3.8-flash as the replacement.
// WHY 30s, not the 15s Overpass budget: a Gemini answer can legitimately take
// longer than 15s, but a stalled Google call must fail fast — live, POST
// /api/chat hung past 90s twice (29 Nov 2026) while the stream route got
// Google's 503 in ~7s. Same failure class as the Overpass hang (27 Nov).
const GEMINI_TIMEOUT_MS = 30000
const AI_PROVIDER = GEMINI_API_KEY ? 'gemini' : 'ollama'

let geminiClient = null
const getGeminiClient = () => {
  if (!geminiClient) geminiClient = new GoogleGenerativeAI(GEMINI_API_KEY)
  return geminiClient
}

const AI_SYSTEM_PROMPT = 'You are a healthcare guidance assistant. Give complete and clear responses in markdown with these sections when relevant: **Possible reasons**, **What you can do now**, **Red flags**, **When to see a doctor**. Use short bullet points under each section. Never cut off mid-sentence. Never diagnose with certainty. For emergency symptoms, advise immediate medical help. Answer the user query directly and do not use generic greetings like "Hey sir, how can I assist today" unless the user sent only a greeting.'

const callGemini = async (message) => {
  const model = getGeminiClient().getGenerativeModel({ model: GEMINI_MODEL, systemInstruction: AI_SYSTEM_PROMPT })
  // callGemini uses the @google/generative-ai SDK, not raw fetch — the SDK
  // takes the timeout as a request option and aborts the underlying fetch.
  // Without it a stalled Google call hangs the route forever; the /api/chat
  // catch turns the abort into a 502 JSON instead.
  const result = await model.generateContent(message, { timeout: GEMINI_TIMEOUT_MS })
  return result.response.text()
}

const callGeminiStream = async (message, onChunk) => {
  const model = getGeminiClient().getGenerativeModel({ model: GEMINI_MODEL, systemInstruction: AI_SYSTEM_PROMPT })
  const result = await model.generateContentStream(message)
  for await (const chunk of result.stream) {
    const text = chunk.text()
    if (text) onChunk(text)
  }
}

const buildOllamaMessages = (message) => [
  {
    role: 'system',
    content: AI_SYSTEM_PROMPT,
  },
  {
    role: 'user',
    content: message,
  },
]

const createOllamaPayload = (message, stream = false) => ({
  model: OLLAMA_MODEL,
  stream,
  keep_alive: '1h',
  options: {
    num_predict: OLLAMA_NUM_PREDICT,
    temperature: 0.1,
    top_p: 0.85,
  },
  messages: buildOllamaMessages(message),
})

const extractOllamaText = async (response) => {
  const payload = await response.json()
  return payload?.message?.content || "I'm not sure how to respond right now."
}

app.post('/api/chat', async (req, res) => {
  const { message } = req.body

  try {
    const lastUserMessage = String(message || '').trim()
    if (!lastUserMessage) {
      return res.status(400).json({ error: 'message is required' })
    }

    if (isGreetingOnlyMessage(lastUserMessage)) {
      return res.json({ reply: GREETING_REPLY })
    }

    if (AI_PROVIDER === 'gemini') {
      try {
        const text = await callGemini(lastUserMessage)
        return res.json({ reply: text })
      } catch (error) {
        console.error('Gemini API Error details:', error)
        return res.status(502).json({
          message: 'AI service error',
          details: error.message,
          reply: 'The AI service is not available right now. Please try again later.',
        })
      }
    }

    const ollamaResponse = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(createOllamaPayload(lastUserMessage, false)),
      // Same 30s fail-fast guard as callGemini: an unbounded Ollama fetch
      // hangs this route the same way a stalled Google call did.
      signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
    })

    if (!ollamaResponse.ok) {
      const details = await ollamaResponse.text()
      return res.status(502).json({
        error: 'Ollama returned a non-success response.',
        details,
      })
    }

    const text = await extractOllamaText(ollamaResponse)

    res.json({ reply: text })
  } catch (error) {
    console.error('Ollama API Error details:', error)
    const isConnectionIssue = /ECONNREFUSED|fetch failed|ENOTFOUND/i.test(String(error?.message || ''))

    res.status(isConnectionIssue ? 503 : 500).json({
      message: 'AI service error',
      details: error.message,
      reply: isConnectionIssue
        ? 'The AI assistant is not set up on this deployment yet. It needs a GEMINI_API_KEY on the backend, or a running Ollama server.'
        : "I'm having trouble thinking right now. Please try again.",
    })
  }
})

app.post('/api/chat/stream', async (req, res) => {
  const { message } = req.body

  try {
    const lastUserMessage = String(message || '').trim()
    if (!lastUserMessage) {
      return res.status(400).json({ error: 'message is required' })
    }

    // Headers go out only once the first chunk exists. The old code flushed
    // 200 first, so a streaming failure after that ended the response empty
    // (live: HTTP 200, 0 bytes, twice) instead of a real error or answer.
    const sendStreamHeaders = () => {
      res.status(200)
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.setHeader('Cache-Control', 'no-cache, no-transform')
      res.setHeader('Connection', 'keep-alive')
      res.setHeader('X-Accel-Buffering', 'no')
      res.flushHeaders?.()
    }

    if (isGreetingOnlyMessage(lastUserMessage)) {
      sendStreamHeaders()
      res.write(GREETING_REPLY)
      res.end()
      return
    }

    if (AI_PROVIDER === 'gemini') {
      let streamed = ''
      let headersSent = false
      const writeChunk = (text) => {
        if (!text) return
        if (!headersSent) {
          sendStreamHeaders()
          headersSent = true
        }
        streamed += text
        res.write(text)
      }

      try {
        await callGeminiStream(lastUserMessage, writeChunk)
      } catch (streamError) {
        // The streaming call failed (live: Google 503 "high demand" on this
        // model the same day). Fall through to the one-shot call below
        // instead of ending an empty 200.
        console.error('Gemini streaming API Error details:', streamError)
      }

      if (!streamed) {
        // Stream yielded nothing: same one-shot call /api/chat uses, which
        // answers live on this model/key.
        try {
          const text = await callGemini(lastUserMessage)
          writeChunk(text)
        } catch (fallbackError) {
          console.error('Gemini fallback API Error details:', fallbackError)
          if (!headersSent) {
            return res.status(502).json({
              message: 'AI service error',
              details: fallbackError.message,
              reply: 'The AI service is not available right now. Please try again later.',
            })
          }
        }
      }

      if (!headersSent) {
        // Last resort: never end a 200 with zero bytes — the client shows an
        // empty bubble for that. Say so in plain text instead.
        sendStreamHeaders()
        res.write('The AI service is not available right now. Please try again later.')
      }
      res.end()
      return
    }

    const ollamaResponse = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(createOllamaPayload(lastUserMessage, true)),
    })

    if (!ollamaResponse.ok || !ollamaResponse.body) {
      const details = await ollamaResponse.text()
      return res.status(502).json({
        error: 'Ollama returned a non-success response.',
        details,
      })
    }

    let streamed = ''
    let ollamaHeadersSent = false
    const writeOllamaChunk = (text) => {
      if (!text) return
      if (!ollamaHeadersSent) {
        sendStreamHeaders()
        ollamaHeadersSent = true
      }
      streamed += text
      res.write(text)
    }

    const reader = ollamaResponse.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    const writeParsedOllamaChunk = (raw) => {
      try {
        const chunk = JSON.parse(raw)
        writeOllamaChunk(chunk?.message?.content || '')
      } catch (parseError) {
        console.error('Failed to parse Ollama stream chunk:', parseError)
      }
    }

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        const trimmed = line.trim()
        if (trimmed) writeParsedOllamaChunk(trimmed)
      }
    }

    buffer += decoder.decode()

    if (buffer.trim()) {
      writeParsedOllamaChunk(buffer.trim())
    }

    if (!streamed) {
      // Stream produced nothing: one-shot Ollama call as fallback.
      const fallback = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(createOllamaPayload(lastUserMessage, false)),
      })
      if (fallback.ok) {
        writeOllamaChunk(await extractOllamaText(fallback))
      }
    }

    if (!ollamaHeadersSent) {
      sendStreamHeaders()
      res.write('The AI service is not available right now. Please try again later.')
    }
    res.end()
  } catch (error) {
    console.error('Ollama streaming API Error details:', error)
    const isConnectionIssue = /ECONNREFUSED|fetch failed|ENOTFOUND/i.test(String(error?.message || ''))

    if (res.headersSent) {
      res.end()
      return
    }

    res.status(isConnectionIssue ? 503 : 500).json({
      message: 'AI service error',
      details: error.message,
      reply: isConnectionIssue
        ? 'The AI assistant is not set up on this deployment yet. It needs a GEMINI_API_KEY on the backend, or a running Ollama server.'
        : "I'm having trouble thinking right now. Please try again.",
    })
  }
})

app.get('/api/hospitals/nearby', async (req, res) => {
  try {
    const lat = Number.parseFloat(req.query.lat)
    const lng = Number.parseFloat(req.query.lng)
    const query = String(req.query.query || '')
    const filter = String(req.query.filter || 'All')

    const hospitals = await searchHospitals({
      lat: Number.isFinite(lat) ? lat : undefined,
      lng: Number.isFinite(lng) ? lng : undefined,
      query,
      filter,
    })

    res.json({ hospitals, count: hospitals.length })
  } catch (error) {
    console.error('Hospital search error:', error)
    res.status(500).json({ error: 'Failed to load nearby hospitals' })
  }
})

app.get('/api/hospitals/detail', async (req, res) => {
  try {
    const name = String(req.query.name || '').trim()
    if (!name) {
      return res.status(400).json({ error: 'name is required' })
    }

    const lat = Number.parseFloat(req.query.lat)
    const lng = Number.parseFloat(req.query.lng)
    const hospitals = await searchHospitals({
      lat: Number.isFinite(lat) ? lat : undefined,
      lng: Number.isFinite(lng) ? lng : undefined,
      query: name,
      filter: 'All',
    })
    const hospital = hospitals.find((item) => item.name.toLowerCase() === name.toLowerCase()) || hospitals[0]
    if (!hospital) {
      return res.status(404).json({ error: 'Hospital not found' })
    }

    res.json({ detail: buildHospitalDetail(hospital) })
  } catch (error) {
    console.error('Hospital detail error:', error)
    res.status(500).json({ error: 'Failed to build hospital detail' })
  }
})

app.get('/api/services/search', async (req, res) => {
  try {
    const lat = Number.parseFloat(req.query.lat)
    const lng = Number.parseFloat(req.query.lng)
    const query = String(req.query.query || '')

    const results = await searchServices({
      lat: Number.isFinite(lat) ? lat : undefined,
      lng: Number.isFinite(lng) ? lng : undefined,
      query,
    })

    res.json({ results, count: results.length })
  } catch (error) {
    console.error('Service search error:', error)
    res.status(500).json({ error: 'Failed to search services' })
  }
})

app.get('/api/places/nearby', async (req, res) => {
  try {
    const lat = Number.parseFloat(req.query.lat)
    const lng = Number.parseFloat(req.query.lng)

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ error: 'lat and lng are required' })
    }

    const places = await getNearbyPlaces(lat, lng)
    res.json({ places })
  } catch (error) {
    console.error('Nearby places error:', error)
    res.status(500).json({ error: 'Failed to load nearby places' })
  }
})

app.get('/api/appointments', async (req, res) => {
  try {
    const userId = String(req.query.userId || '').trim()
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' })
    }

    const appointments = await listAppointmentsForUser(userId)
    res.json({ appointments })
  } catch (error) {
    console.error('Appointments fetch error:', error)
    res.status(500).json({ error: 'Failed to fetch appointments' })
  }
})

app.post('/api/appointments', async (req, res) => {
  try {
    const { userId, detail, form } = req.body || {}
    if (!userId || !detail || !form) {
      return res.status(400).json({ error: 'userId, detail, and form are required' })
    }

    // WHY: a real doctor profile that is still pending/rejected must not be
    // bookable through a direct API call; the UI only offers verified doctors
    // but the endpoint itself is public to any caller with a userId.
    const verification = await assertDoctorBookable(form.doctor)
    if (verification.blocked) {
      return res.status(403).json({ error: `This doctor is ${verification.status} verification and cannot be booked yet.` })
    }

    const appointment = createAppointmentRecord({ detail, form, userId })
    const savedAppointment = await addAppointment(appointment)
    const saved = savedAppointment || appointment
    // Fire-and-forget: a reminder failure must never fail the booking.
    void maybeSendBookingReminder(saved)
    res.status(201).json({ appointment: saved })
  } catch (error) {
    console.error('Appointment create error:', error)
    res.status(500).json({ error: 'Failed to save appointment' })
  }
})

app.delete('/api/appointments/:appointmentId', async (req, res) => {
  try {
    const userId = String(req.query.userId || '').trim()
    const appointmentId = String(req.params.appointmentId || '').trim()

    if (!userId) {
      return res.status(400).json({ error: 'userId is required' })
    }

    if (!appointmentId) {
      return res.status(400).json({ error: 'appointmentId is required' })
    }

    const deletedAppointment = await deleteAppointmentForUser({ userId, appointmentId })

    if (!deletedAppointment) {
      return res.status(404).json({ error: 'Appointment not found' })
    }

    res.json({ ok: true, appointment: deletedAppointment })
  } catch (error) {
    console.error('Appointment delete error:', error)
    res.status(500).json({ error: 'Failed to delete appointment' })
  }
})

// Get doctor's pending appointments for approval
app.get('/api/appointments/doctor/pending', async (req, res) => {
  try {
    const doctorName = String(req.query.doctorName || '').trim()
    const hospitalName = String(req.query.hospitalName || '').trim()
    if (!doctorName || !hospitalName) {
      return res.status(400).json({ error: 'doctorName and hospitalName are required' })
    }

    const appointments = await listAppointmentsForDoctor(doctorName, hospitalName)
    const pendingAppointments = appointments.filter((appointment) => {
      const approvalStatus = String(appointment?.approvalStatus || appointment?.approval_status || '').toLowerCase()
      const status = String(appointment?.status || '').toLowerCase()

      if (approvalStatus === 'approved' || approvalStatus === 'rejected') return false
      if (approvalStatus === 'pending') return true

      if (status === 'pending' || status === 'upcoming') return true
      const isFinalizedStatus = ['confirmed', 'completed', 'cancelled', 'rejected'].includes(status)
      return !isFinalizedStatus
    })

    res.json({ appointments: pendingAppointments })
  } catch (error) {
    console.error('Doctor pending appointments error:', error)
    res.status(500).json({ error: 'Failed to fetch pending appointments' })
  }
})

// Get doctor's all appointments
app.get('/api/appointments/doctor/all', async (req, res) => {
  try {
    const doctorName = String(req.query.doctorName || '').trim()
    const hospitalName = String(req.query.hospitalName || '').trim()
    if (!doctorName || !hospitalName) {
      return res.status(400).json({ error: 'doctorName and hospitalName are required' })
    }

    const appointments = await listAppointmentsForDoctor(doctorName, hospitalName)
    res.json({ appointments })
  } catch (error) {
    console.error('Doctor appointments error:', error)
    res.status(500).json({ error: 'Failed to fetch appointments' })
  }
})

// Approve appointment
app.put('/api/appointments/:appointmentId/approve', async (req, res) => {
  try {
    const appointmentId = String(req.params.appointmentId || '').trim()
    const approvedBy = String(req.body?.approvedBy || '').trim()
    
    if (!appointmentId) {
      return res.status(400).json({ error: 'appointmentId is required' })
    }

    const updatedAppointment = await approveAppointment({ appointmentId, approvedBy })
    
    if (!updatedAppointment) {
      return res.status(404).json({ error: 'Appointment not found' })
    }

    res.json({ ok: true, message: 'Appointment approved', appointment: updatedAppointment })
  } catch (error) {
    console.error('Appointment approve error:', error)
    res.status(500).json({ error: 'Failed to approve appointment' })
  }
})

// Reject appointment
app.put('/api/appointments/:appointmentId/reject', async (req, res) => {
  try {
    const appointmentId = String(req.params.appointmentId || '').trim()
    const approvedBy = String(req.body?.approvedBy || '').trim()
    
    if (!appointmentId) {
      return res.status(400).json({ error: 'appointmentId is required' })
    }

    const updatedAppointment = await rejectAppointment({ appointmentId, approvedBy })
    
    if (!updatedAppointment) {
      return res.status(404).json({ error: 'Appointment not found' })
    }

    res.json({ ok: true, message: 'Appointment rejected', appointment: updatedAppointment })
  } catch (error) {
    console.error('Appointment reject error:', error)
    res.status(500).json({ error: 'Failed to reject appointment' })
  }
})

app.get('/api/favorites', async (req, res) => {
  try {
    const userId = String(req.query.userId || '').trim()
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' })
    }

    const favorites = await listFavoriteHospitalsForUser(userId)
    res.json({ favorites })
  } catch (error) {
    console.error('Favorites fetch error:', error)
    res.status(500).json({ error: 'Failed to fetch favorites' })
  }
})

app.post('/api/favorites', async (req, res) => {
  try {
    const { userId, hospital } = req.body || {}
    if (!userId || !hospital) {
      return res.status(400).json({ error: 'userId and hospital are required' })
    }

    const favorite = await addFavoriteHospital({ userId, hospital })
    res.status(201).json({ favorite })
  } catch (error) {
    console.error('Favorite create error:', error)
    res.status(500).json({ error: 'Failed to save favorite hospital' })
  }
})

app.delete('/api/favorites/:favoriteId', async (req, res) => {
  try {
    const userId = String(req.query.userId || '').trim()
    const favoriteId = String(req.params.favoriteId || '').trim()

    if (!userId) {
      return res.status(400).json({ error: 'userId is required' })
    }

    if (!favoriteId) {
      return res.status(400).json({ error: 'favoriteId is required' })
    }

    const deletedFavorite = await deleteFavoriteHospitalForUser({ userId, favoriteId })

    if (!deletedFavorite) {
      return res.status(404).json({ error: 'Favorite not found' })
    }

    res.json({ ok: true, favorite: deletedFavorite })
  } catch (error) {
    console.error('Favorite delete error:', error)
    res.status(500).json({ error: 'Failed to remove favorite hospital' })
  }
})

const PORT = process.env.PORT || 5001
app.listen(PORT, () => {
  console.log(`Healthcare Hub backend running on port ${PORT}`)
})
