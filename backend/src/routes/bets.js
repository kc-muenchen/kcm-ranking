import express from 'express'
import { createBet, getLeaderboard, getMarkets, getMyBets, getPlayerBets, getPlayerStats } from '../controllers/bets.js'
import { requireClaimedPlayer, requireUser } from '../middleware/session.js'

const router = express.Router()

// Readable signed out, so people can see what is on before deciding to join.
router.get('/markets', getMarkets)
router.get('/leaderboard', getLeaderboard)
router.get('/player/:userId', getPlayerStats)
router.get('/player/:userId/bets', getPlayerBets)

// Placing a bet needs a claimed player: the leaderboard is by name, so an
// account with no identity in the ranking has nothing to put on it.
router.post('/', requireClaimedPlayer, createBet)
router.get('/me', requireUser, getMyBets)

export default router
