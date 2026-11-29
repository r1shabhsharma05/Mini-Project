// Appointment reminder emails via Brevo (Phase B task 9). Same pattern as
// LocalKart (backend/controllers/authController.js): Brevo HTTP API, not SMTP
// — Render's outbound SMTP times out, HTTPS works. Free plan: 300/day; the
// sender address must be verified in Brevo first.
// Key status 2026-11-29: the Secure Vault holds a brevo.com *login*
// (username/password), not an API key, so no key is available to this
// project yet. Everything here reads BREVO_API_KEY + BREVO_FROM from the
// environment only; with them unset, booking still succeeds and the email is
// skipped with a warning. Set both on Render to enable reminders.
const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email'

const getReminderConfigError = () => {
  const missing = ['BREVO_API_KEY', 'BREVO_FROM'].filter((key) => !process.env[key])
  return missing.length > 0
    ? `Appointment reminders are not configured. Missing: ${missing.join(', ')}.`
    : null
}

const sendAppointmentReminderEmail = async ({ to, appointment }) => {
  const configError = getReminderConfigError()
  if (configError) throw new Error(configError)

  const cleanTo = String(to || '').trim()
  if (!cleanTo) throw new Error('Reminder email needs a recipient address.')

  const response = await fetch(BREVO_API_URL, {
    method: 'POST',
    headers: {
      'api-key': process.env.BREVO_API_KEY,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sender: { name: 'Healthcare Hub', email: process.env.BREVO_FROM },
      to: [{ email: cleanTo }],
      subject: `Your appointment at ${appointment?.hospital || 'Healthcare Hub'} — ${appointment?.date || ''} ${appointment?.time || ''}`,
      textContent: [
        `Hi ${appointment?.patientName || ''},`,
        '',
        `This is a reminder for your appointment at ${appointment?.hospital || 'Healthcare Hub'}.`,
        `Doctor: ${appointment?.doctor || 'Not specified'}`,
        `Date: ${appointment?.date || 'Not specified'} at ${appointment?.time || 'Not specified'}`,
        `Status: ${appointment?.status || 'Pending'}`,
        '',
        'If you need to change or cancel, please contact the hospital directly.',
      ].join('\n'),
    }),
  })

  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`Reminder email failed (${response.status}): ${detail}`)
  }
}

// Best-effort hook called after a booking is saved: sends the reminder to the
// email captured on the booking form. Never throws — a mail failure must not
// fail the booking. Returns true when an email was sent.
const maybeSendBookingReminder = async (appointment) => {
  const to = String(appointment?.email || '').trim()
  if (!to) return false
  try {
    await sendAppointmentReminderEmail({ to, appointment })
    return true
  } catch (error) {
    console.warn('Appointment reminder skipped:', error.message)
    return false
  }
}

export { getReminderConfigError, maybeSendBookingReminder, sendAppointmentReminderEmail }
