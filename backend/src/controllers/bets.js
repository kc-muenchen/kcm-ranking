import {
  BETTING_CONFIG,
  leaderboard,
  listMarkets,
  listMyBets,
  placeBet,
  playerBettingStats,
  playerBets
} from '../services/betting-service.js'
import { getLiveTournament } from '../services/live-service.js'

/** Errors the caller caused, and the status each deserves. */
const CLIENT_ERRORS = {
  BAD_SIDE: 400,
  BAD_STAKE: 400,
  NO_MARKET: 404,
  MARKET_CLOSED: 409,
  ALREADY_BET: 409,
  INSUFFICIENT_FUNDS: 402
}

// GET /api/bets/markets - markets for the tournament being played
export async function getMarkets(req, res, next) {
  try {
    // Markets belong to whatever is live; asking for a tournament id would let
    // a client bet into an evening that finished last month.
    const live = await getLiveTournament()

    if (!live.live) {
      return res.json({ success: true, data: { live: false, markets: [], config: BETTING_CONFIG } })
    }

    const markets = await listMarkets({
      tournamentId: live.tournament.id,
      userId: req.user?.id
    })

    res.json({
      success: true,
      data: {
        live: true,
        tournament: { id: live.tournament.id, name: live.tournament.name },
        markets,
        config: BETTING_CONFIG
      }
    })
  } catch (error) {
    next(error)
  }
}

// POST /api/bets  { marketId, side, stake }
export async function createBet(req, res, next) {
  try {
    const { bet, balance } = await placeBet({
      userId: req.user.id,
      marketId: String(req.body?.marketId || ''),
      side: Number(req.body?.side),
      stake: req.body?.stake
    })

    res.status(201).json({ success: true, data: { bet, balance } })
  } catch (error) {
    const status = CLIENT_ERRORS[error.code]
    if (status) return res.status(status).json({ error: error.message, code: error.code })
    next(error)
  }
}

// GET /api/bets/me
export async function getMyBets(req, res, next) {
  try {
    res.json({ success: true, data: await listMyBets(req.user.id) })
  } catch (error) {
    next(error)
  }
}

// GET /api/bets/player/:userId - one player's record, public like the standings
export async function getPlayerStats(req, res, next) {
  try {
    const stats = await playerBettingStats(String(req.params.userId))
    if (!stats) return res.status(404).json({ error: 'No such player.' })
    res.json({ success: true, data: stats })
  } catch (error) {
    next(error)
  }
}

// GET /api/bets/player/:userId/bets - the list, fetched only when asked for
export async function getPlayerBets(req, res, next) {
  try {
    res.json({ success: true, data: await playerBets(String(req.params.userId)) })
  } catch (error) {
    next(error)
  }
}

// GET /api/bets/leaderboard
export async function getLeaderboard(req, res, next) {
  try {
    res.json({ success: true, data: await leaderboard() })
  } catch (error) {
    next(error)
  }
}
