import prisma from '../utils/db.js'
import {
  AUTH_CONFIG,
  claimPlayer,
  consumeLoginToken,
  destroySession,
  isValidEmail,
  issueLoginToken,
  normalizeEmail
} from '../services/auth-service.js'
import { canSendMail, sendMail } from '../utils/mailer.js'
import { SESSION_COOKIE, sessionCookieOptions } from '../middleware/session.js'

/** Where the sign-in link points. Same origin as the app in every deployment. */
function appOrigin() {
  return (process.env.APP_URL || process.env.CORS_ORIGIN || 'http://localhost:5173').replace(/\/$/, '')
}

function linkFor(token) {
  return `${appOrigin()}/?signin=${encodeURIComponent(token)}`
}

/** The account as the frontend sees it. Nothing sensitive leaves here. */
function publicUser(user) {
  if (!user) return null
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    playerId: user.playerId ?? null,
    playerName: user.player?.name ?? null,
    isAdmin: user.isAdmin
  }
}

// POST /api/auth/request-link  { email }
export async function requestLink(req, res, next) {
  try {
    const email = normalizeEmail(req.body?.email)

    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'That does not look like an email address.' })
    }

    const { token, throttled } = await issueLoginToken(email, { ip: req.ip })

    if (token) {
      const link = linkFor(token)
      const { delivered } = await sendMail({
        to: email,
        subject: 'Your KCM Ranking sign-in link',
        text: [
          'Sign in to KCM Ranking by opening this link:',
          '',
          link,
          '',
          `It works once and expires in ${AUTH_CONFIG.LINK_TTL_MINUTES} minutes.`,
          'If you did not ask to sign in, you can ignore this - nobody can get in without the link.'
        ].join('\n')
      })

      if (!delivered) {
        console.log(`sign-in link for ${email}: ${link}`)
      }
    }

    // Always the same answer, whether or not the address is known and whether or
    // not it was throttled. Anything else turns this endpoint into a way to ask
    // "does this person have an account".
    res.json({
      success: true,
      data: {
        message: 'If that address can receive mail, a sign-in link is on its way.',
        // Local development has no mail server; say so rather than have someone
        // wait for a message that is only ever going to appear in the log.
        mailConfigured: canSendMail(),
        throttled: throttled || undefined
      }
    })
  } catch (error) {
    if (error.code === 'NO_SMTP') {
      error.status = 503
      error.message = 'Sign-in is unavailable: this server has no mail configuration.'
    }
    next(error)
  }
}

// POST /api/auth/verify  { token }
export async function verifyLink(req, res, next) {
  try {
    const { sessionToken, user } = await consumeLoginToken(req.body?.token, {
      userAgent: req.headers['user-agent']
    })

    res.cookie(SESSION_COOKIE, sessionToken, sessionCookieOptions())

    // Re-read with the player included so this response carries exactly what
    // /api/auth/me would - the client should not have to special-case sign-in.
    const withPlayer = await prisma.user.findUnique({
      where: { id: user.id },
      include: { player: { select: { id: true, name: true } } }
    })

    res.json({ success: true, data: { user: publicUser(withPlayer) } })
  } catch (error) {
    if (['INVALID_TOKEN', 'TOKEN_EXPIRED', 'TOKEN_USED'].includes(error.code)) {
      return res.status(400).json({ error: error.message, code: error.code })
    }
    next(error)
  }
}

// GET /api/auth/me
export async function me(req, res) {
  res.json({
    success: true,
    data: {
      user: publicUser(req.user),
      mailConfigured: canSendMail()
    }
  })
}

// POST /api/auth/signout
export async function signOut(req, res, next) {
  try {
    await destroySession(req.sessionToken)
    res.clearCookie(SESSION_COOKIE, { ...sessionCookieOptions(), maxAge: undefined })
    res.json({ success: true })
  } catch (error) {
    next(error)
  }
}

// POST /api/auth/claim-player  { playerId }
export async function claim(req, res, next) {
  try {
    const user = await claimPlayer(req.user.id, String(req.body?.playerId || ''))
    res.json({ success: true, data: { user: publicUser(user) } })
  } catch (error) {
    if (error.code === 'NO_SUCH_PLAYER') return res.status(404).json({ error: error.message })
    if (error.code === 'PLAYER_TAKEN') {
      return res.status(409).json({ error: error.message, code: error.code })
    }
    next(error)
  }
}

// GET /api/auth/claimable-players - players not yet claimed by an account
export async function claimablePlayers(req, res, next) {
  try {
    const players = await prisma.player.findMany({
      where: { user: null, isGuest: false },
      select: { id: true, name: true, _count: { select: { standings: true } } },
      orderBy: { name: 'asc' }
    })

    res.json({
      success: true,
      // Somebody who has never played cannot be claimed - it would put a name on
      // the leaderboard that the ranking has never heard of.
      data: players.filter(player => player._count.standings > 0).map(({ id, name }) => ({ id, name }))
    })
  } catch (error) {
    next(error)
  }
}
