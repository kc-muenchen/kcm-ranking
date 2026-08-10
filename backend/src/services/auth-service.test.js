import { describe, it, expect } from 'vitest'
import { isValidEmail, normalizeEmail } from './auth-service.js'

/**
 * Only the parts that do not need a database. The flow itself - link issued,
 * consumed once, replay refused, session resolved, sign-out - was exercised
 * against a real database; see docs/DEPLOYMENT.md for the endpoints.
 */

describe('normalizeEmail', () => {
  it('treats case and surrounding space as the same address', () => {
    // Otherwise "Katharina@..." and "katharina@..." would become two accounts,
    // and the second would silently have none of the first one's history.
    expect(normalizeEmail('  Katharina@Example.COM ')).toBe('katharina@example.com')
    expect(normalizeEmail('katharina@example.com')).toBe('katharina@example.com')
  })

  it('survives nothing at all', () => {
    expect(normalizeEmail(undefined)).toBe('')
    expect(normalizeEmail(null)).toBe('')
  })
})

describe('isValidEmail', () => {
  it('accepts ordinary addresses', () => {
    expect(isValidEmail('katharina@example.com')).toBe(true)
    expect(isValidEmail('a.b+tag@sub.example.co.uk')).toBe(true)
  })

  it('rejects what is obviously not an address', () => {
    // Deliberately loose: the address either receives the link or it does not.
    // This only exists to catch a mistyped field, not to adjudicate RFC 5322.
    expect(isValidEmail('')).toBe(false)
    expect(isValidEmail('katharina')).toBe(false)
    expect(isValidEmail('katharina@')).toBe(false)
    expect(isValidEmail('@example.com')).toBe(false)
    expect(isValidEmail('katharina@example')).toBe(false)
    expect(isValidEmail('two words@example.com')).toBe(false)
  })
})
