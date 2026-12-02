/**
 * Outbound mail, used only for sign-in links.
 *
 * The deployment has no mail server today, so this is written to be honest
 * about that rather than to fail mysteriously: with no SMTP configured it logs
 * the link instead of sending it, which is what makes local development work at
 * all. That fallback is refused in production - a sign-in link printed to the
 * server log is a sign-in link nobody receives, and silently "succeeding" would
 * look identical to a working system until someone tried to sign in.
 */
import nodemailer from 'nodemailer'

/**
 * Read lazily, not at import time. ES imports are evaluated before the caller
 * gets to run dotenv.config(), so a top-level read here silently produced the
 * fallback address no matter what the environment said - and the fallback is
 * not a real mailbox, so every send was rejected.
 */
const from = () => process.env.MAIL_FROM || 'KCM Ranking <no-reply@kc-muenchen.de>'
const isProduction = () => process.env.NODE_ENV === 'production'

let cachedTransport

function smtpConfigured() {
  return Boolean(process.env.SMTP_HOST)
}

function buildTransport() {
  if (!smtpConfigured()) return null

  const port = Number(process.env.SMTP_PORT || 587)
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    // 465 is implicit TLS; 587 upgrades with STARTTLS.
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
      : undefined
  })
}

function transport() {
  if (cachedTransport === undefined) cachedTransport = buildTransport()
  return cachedTransport
}

/** True when mail can actually leave the building. */
export function canSendMail() {
  return smtpConfigured()
}

/**
 * Sends one message, or logs it when no SMTP is configured outside production.
 * @returns {Promise<{ delivered: boolean }>} delivered false means it was logged.
 */
export async function sendMail({ to, subject, text, html }) {
  const mailer = transport()

  if (!mailer) {
    if (isProduction()) {
      const error = new Error('No SMTP configured. Set SMTP_HOST (and SMTP_USER/SMTP_PASSWORD).')
      error.code = 'NO_SMTP'
      throw error
    }

    console.log('\n--- mail not sent (no SMTP configured) ---')
    console.log(`to:      ${to}`)
    console.log(`subject: ${subject}`)
    console.log(text)
    console.log('--- end ---\n')
    return { delivered: false }
  }

  await mailer.sendMail({ from: from(), to, subject, text, html })
  return { delivered: true }
}
