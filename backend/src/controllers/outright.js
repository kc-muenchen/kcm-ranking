import { getOutright, OUTRIGHT_CONFIG, placeOutrightBet } from '../services/outright-service.js'
import { getLiveTournament } from '../services/live-service.js'

const CLIENT_ERRORS = {
  BAD_STAKE: 400,
  NO_MARKET: 404,
  MARKET_CLOSED: 409,
  ALREADY_BET: 409,
  INSUFFICIENT_FUNDS: 402
}

// GET /api/outright - the "who wins tonight" market for the live tournament
export async function getOutrightMarket(req, res, next) {
  try {
    const live = await getLiveTournament()

    if (!live.live) {
      return res.json({ success: true, data: { live: false, market: null, config: OUTRIGHT_CONFIG } })
    }

    const market = await getOutright({ tournamentId: live.tournament.id, userId: req.user?.id })
    res.json({ success: true, data: { live: true, market, config: OUTRIGHT_CONFIG } })
  } catch (error) {
    next(error)
  }
}

// POST /api/outright  { runnerId, stake }
export async function createOutrightBet(req, res, next) {
  try {
    const { bet, balance } = await placeOutrightBet({
      userId: req.user.id,
      runnerId: String(req.body?.runnerId || ''),
      stake: req.body?.stake
    })
    res.status(201).json({ success: true, data: { bet, balance } })
  } catch (error) {
    const status = CLIENT_ERRORS[error.code]
    if (status) return res.status(status).json({ error: error.message, code: error.code })
    next(error)
  }
}
