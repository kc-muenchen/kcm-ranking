#!/usr/bin/env node
/**
 * Sends one test message, so mail can be proven to work before anyone depends
 * on it.
 *
 *   node src/scripts/test-mail.js you@example.com
 *
 * Worth doing against a Gmail or Outlook address rather than only a club one:
 * those are the strictest, and a sign-in link in a spam folder is a locked
 * door that the person affected cannot report except in person.
 */
import dotenv from 'dotenv'
import { canSendMail, sendMail } from '../utils/mailer.js'

dotenv.config()

const to = process.argv[2]

if (!to) {
  console.error('Usage: node src/scripts/test-mail.js you@example.com')
  process.exit(2)
}

const settings = {
  SMTP_HOST: process.env.SMTP_HOST || '(not set)',
  SMTP_PORT: process.env.SMTP_PORT || '587 (default)',
  SMTP_USER: process.env.SMTP_USER || '(none - unauthenticated)',
  SMTP_PASSWORD: process.env.SMTP_PASSWORD ? '(set)' : '(none)',
  MAIL_FROM: process.env.MAIL_FROM || '(default)',
  APP_URL: process.env.APP_URL || process.env.CORS_ORIGIN || '(default)'
}

console.log('Configuration:')
Object.entries(settings).forEach(([key, value]) => console.log(`  ${key.padEnd(14)} ${value}`))
console.log()

if (!canSendMail()) {
  console.log('No SMTP_HOST set, so nothing will actually be sent.')
  console.log('The message will be written below instead, which is what happens')
  console.log('to every sign-in link in development.\n')
}

const stamp = new Date().toISOString()

try {
  const { delivered } = await sendMail({
    to,
    subject: 'KCM Ranking test message',
    text: [
      'This is a test of the KCM Ranking mail configuration.',
      '',
      `Sent at ${stamp}.`,
      '',
      'If you are reading this in an inbox rather than a spam folder, sign-in',
      'links will work. If it landed in spam, check SPF, DKIM and DMARC for the',
      'sending domain - sign-in is the only way into an account, so filtered',
      'mail means nobody can get in.'
    ].join('\n')
  })

  if (delivered) {
    console.log(`Sent to ${to}.`)
    console.log('Check the inbox - and the spam folder, which is the answer that matters.')
  } else {
    console.log(`Not sent (no SMTP configured). In production this would have failed loudly.`)
  }
  process.exit(0)
} catch (error) {
  console.error(`\nFAILED: ${error.message}`)
  if (error.code === 'NO_SMTP') {
    console.error('Set SMTP_HOST in backend/.env.')
  } else if (/auth/i.test(error.message)) {
    console.error('Looks like a credentials problem - check SMTP_USER and SMTP_PASSWORD.')
  } else if (/ECONNREFUSED|ETIMEDOUT|ENOTFOUND/.test(error.message)) {
    console.error('Could not reach the server - check SMTP_HOST and SMTP_PORT, and that')
    console.error('this machine is allowed to connect to it.')
  } else if (/certificate|self.signed/i.test(error.message)) {
    console.error('TLS problem - check SMTP_PORT and SMTP_SECURE match the server.')
  }
  process.exit(1)
}
