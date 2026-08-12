/**
 * Magic-link sign-in.
 *
 * Nothing that can be used to sign in is stored in a readable form: the link
 * token and the session token are both kept as SHA-256 hashes, so a database
 * dump cannot be replayed into an account. The raw values exist only in the
 * email that was sent and in the requester's cookie.
 */
import crypto from 'node:crypto'
import prisma from '../utils/db.js'
import { isBootstrapAdmin } from './admin-service.js'

/** A link is short-lived: long enough to walk to your inbox, not to leak. */
const LINK_TTL_MINUTES = Number(process.env.LOGIN_LINK_TTL_MINUTES || 20)

/** Members open this a handful of times a quarter, so signing in often would be a tax. */
const SESSION_TTL_DAYS = Number(process.env.SESSION_TTL_DAYS || 30)

/** Ceiling on unconsumed links per address, to stop an inbox being used as a weapon. */
const MAX_PENDING_LINKS = 5

const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS

/** URL-safe secret. 32 bytes, so guessing is not a strategy. */
function generateToken() {
  return crypto.randomBytes(32).toString('base64url')
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

/** Emails are case-insensitive in practice; store one canonical form. */
export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase()
}

export function isValidEmail(email) {
  // Deliberately loose. The address either receives the link or it does not,
  // and that is a better validator than any pattern.
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
}

/**
 * Creates (or finds) the account for an address and issues a sign-in token.
 *
 * Accounts are created on first request rather than through a separate sign-up:
 * with no password there is nothing to choose, so a second flow would only be
 * a second way to fail.
 *
 * @returns {Promise<{ token: string, user: object, throttled: boolean }>}
 */
export async function issueLoginToken(email, { ip } = {}) {
  const normalized = normalizeEmail(email)

  // Admin listed in the environment is applied on every request, not only at
  // creation, so adding an address to ADMIN_EMAILS takes effect without anyone
  // touching the database.
  const admin = isBootstrapAdmin(normalized)

  const user = await prisma.user.upsert({
    where: { email: normalized },
    update: admin ? { isAdmin: true } : {},
    create: { email: normalized, isAdmin: admin }
  })

  const pending = await prisma.loginToken.count({
    where: { userId: user.id, consumedAt: null, expiresAt: { gt: new Date() } }
  })

  if (pending >= MAX_PENDING_LINKS) {
    // Report this as success to the caller's user - see the controller - but
    // do not send yet another mail.
    return { token: null, user, throttled: true }
  }

  const token = generateToken()

  await prisma.loginToken.create({
    data: {
      tokenHash: hashToken(token),
      userId: user.id,
      expiresAt: new Date(Date.now() + LINK_TTL_MINUTES * MINUTE_MS),
      requestedIp: ip || null
    }
  })

  return { token, user, throttled: false }
}

/**
 * Consumes a sign-in token and opens a session.
 *
 * The token is marked consumed in the same transaction that reads it, so a link
 * forwarded to someone else - or clicked twice by a mail scanner - cannot open
 * two sessions.
 *
 * @returns {Promise<{ sessionToken: string, user: object }>}
 * @throws {Error} with `code` of INVALID_TOKEN, TOKEN_EXPIRED or TOKEN_USED
 */
export async function consumeLoginToken(token, { userAgent } = {}) {
  const tokenHash = hashToken(String(token || ''))

  const record = await prisma.loginToken.findUnique({
    where: { tokenHash },
    include: { user: true }
  })

  if (!record) {
    const error = new Error('That sign-in link is not valid.')
    error.code = 'INVALID_TOKEN'
    throw error
  }

  if (record.consumedAt) {
    const error = new Error('That sign-in link has already been used.')
    error.code = 'TOKEN_USED'
    throw error
  }

  if (record.expiresAt.getTime() < Date.now()) {
    const error = new Error('That sign-in link has expired.')
    error.code = 'TOKEN_EXPIRED'
    throw error
  }

  const sessionToken = generateToken()

  // updateMany with a consumedAt guard makes the claim atomic: two simultaneous
  // clicks race on the same row and only one gets a count of 1.
  const [claimed] = await prisma.$transaction([
    prisma.loginToken.updateMany({
      where: { tokenHash, consumedAt: null },
      data: { consumedAt: new Date() }
    })
  ])

  if (claimed.count === 0) {
    const error = new Error('That sign-in link has already been used.')
    error.code = 'TOKEN_USED'
    throw error
  }

  await prisma.session.create({
    data: {
      tokenHash: hashToken(sessionToken),
      userId: record.userId,
      expiresAt: new Date(Date.now() + SESSION_TTL_DAYS * DAY_MS),
      userAgent: userAgent ? String(userAgent).slice(0, 255) : null
    }
  })

  await prisma.user.update({
    where: { id: record.userId },
    data: { lastSeenAt: new Date() }
  })

  return { sessionToken, user: record.user }
}

/** Resolves a session token to its user, or null. Expired sessions are removed. */
export async function resolveSession(sessionToken) {
  if (!sessionToken) return null

  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(sessionToken) },
    include: { user: { include: { player: { select: { id: true, name: true } } } } }
  })

  if (!session) return null

  if (session.expiresAt.getTime() < Date.now()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {})
    return null
  }

  // Cheap freshness signal for "who is signed in", without writing on every
  // request: only touch the row once an hour.
  if (Date.now() - session.lastUsedAt.getTime() > 60 * MINUTE_MS) {
    await prisma.session
      .update({ where: { id: session.id }, data: { lastUsedAt: new Date() } })
      .catch(() => {})
  }

  return { session, user: session.user }
}

/** Ends one session. Signing out of one browser leaves the others alone. */
export async function destroySession(sessionToken) {
  if (!sessionToken) return
  await prisma.session.deleteMany({ where: { tokenHash: hashToken(sessionToken) } })
}

/**
 * Links an account to a player in the ranking.
 *
 * One account per player and one player per account, enforced by the unique
 * constraint - without it two people could both claim to be the same player and
 * the leaderboard would stop meaning anything.
 */
export async function claimPlayer(userId, playerId) {
  const player = await prisma.player.findUnique({
    where: { id: playerId },
    include: { user: { select: { id: true } } }
  })

  if (!player) {
    const error = new Error('No such player.')
    error.code = 'NO_SUCH_PLAYER'
    throw error
  }

  if (player.user && player.user.id !== userId) {
    const error = new Error('Somebody has already claimed that player.')
    error.code = 'PLAYER_TAKEN'
    throw error
  }

  return prisma.user.update({
    where: { id: userId },
    data: { playerId, displayName: player.name },
    include: { player: { select: { id: true, name: true } } }
  })
}

/** Drops expired links and sessions. Safe to call whenever. */
export async function purgeExpired() {
  const now = new Date()
  const [tokens, sessions] = await Promise.all([
    prisma.loginToken.deleteMany({ where: { expiresAt: { lt: now } } }),
    prisma.session.deleteMany({ where: { expiresAt: { lt: now } } })
  ])
  return { tokens: tokens.count, sessions: sessions.count }
}

export const AUTH_CONFIG = { LINK_TTL_MINUTES, SESSION_TTL_DAYS, MAX_PENDING_LINKS }
