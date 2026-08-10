import express from 'express'
import rateLimit from 'express-rate-limit'
import {
  claim,
  claimablePlayers,
  me,
  requestLink,
  signOut,
  verifyLink
} from '../controllers/auth.js'
import { requireUser } from '../middleware/session.js'

const router = express.Router()

const isDevelopment = process.env.NODE_ENV === 'development'
const noLimit = (req, res, next) => next()

/**
 * Requesting a link sends mail to an address the requester chose, so it is
 * rate limited harder than anything else here - both to keep this from being
 * used to flood somebody's inbox and to keep our sending reputation.
 */
const requestLimiter = isDevelopment
  ? noLimit
  : rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 5,
      message: { error: 'Too many sign-in requests. Try again in a few minutes.' },
      standardHeaders: true,
      legacyHeaders: false
    })

/** Verification is guessing-resistant by construction, but not free to attempt. */
const verifyLimiter = isDevelopment
  ? noLimit
  : rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 20,
      message: { error: 'Too many attempts. Try again in a few minutes.' },
      standardHeaders: true,
      legacyHeaders: false
    })

router.post('/request-link', requestLimiter, requestLink)
router.post('/verify', verifyLimiter, verifyLink)
router.get('/me', me)
router.post('/signout', signOut)
router.get('/claimable-players', requireUser, claimablePlayers)
router.post('/claim-player', requireUser, claim)

export default router
