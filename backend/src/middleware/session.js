import { resolveSession } from '../services/auth-service.js'

export const SESSION_COOKIE = 'kcm_session'

const SESSION_TTL_DAYS = Number(process.env.SESSION_TTL_DAYS || 30)

/**
 * Cookie options for the session.
 *
 * httpOnly so script cannot read it, sameSite lax so it survives following a
 * sign-in link from a mail client, and secure everywhere except plain-http
 * local development - where setting it would stop the cookie being stored at all.
 */
export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
  }
}

/**
 * Attaches `req.user` when the request carries a valid session.
 *
 * Never rejects: most of this API is public, and the endpoints that do need an
 * account say so with requireUser. A bad or expired cookie is simply anonymous.
 */
export async function attachUser(req, res, next) {
  try {
    const token = req.cookies?.[SESSION_COOKIE]
    const resolved = await resolveSession(token)
    req.user = resolved?.user ?? null
    req.sessionToken = resolved ? token : null
  } catch (error) {
    console.error('Could not resolve session:', error)
    req.user = null
    req.sessionToken = null
  }
  next()
}

/** Rejects the request unless it carries a valid session. */
export function requireUser(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Sign in required' })
  }
  next()
}

/**
 * Rejects unless the signed-in account has been linked to a player.
 *
 * Anything that touches the leaderboard needs this: an unclaimed account has no
 * identity in the ranking, so its entries could not be attributed to anyone.
 */
export function requireClaimedPlayer(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Sign in required' })
  }
  if (!req.user.playerId) {
    return res.status(403).json({ error: 'Link your account to a player first', code: 'NO_PLAYER' })
  }
  next()
}

/** Rejects unless the signed-in account is an admin. */
export function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sign in required' })
  if (!req.user.isAdmin) {
    // 404 rather than 403: there is no reason to confirm to a non-admin that
    // an admin area exists.
    return res.status(404).json({ error: 'Not found' })
  }
  next()
}
