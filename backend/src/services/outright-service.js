/**
 * The "who wins tonight" market.
 *
 * Opens when the tournament appears and stays open until the closing round
 * begins - by default round 3, because people arrive late and a market that
 * shut at round 1 would exclude them. Prices are recomputed from the actual
 * standings after every round, so a bet placed early is priced on less
 * information than one placed later, and each is fair when it is struck.
 *
 * Pricing is simulation, not formula: see outright-simulator.js.
 */
import prisma from '../utils/db.js'
import { simulateOutright } from './outright-simulator.js'

/** Matches the two-sided market, so one lucky bet cannot decide the season. */
const MAX_ODDS = 40
const MIN_ODDS = 1.05
const MIN_STAKE = 1

/** Runs per reprice. A few thousand is well under a second and stable enough. */
const RUNS = Number(process.env.OUTRIGHT_RUNS || 3000)

/**
 * How many rounds a Monster-DYP is assumed to run.
 *
 * Kickertool draws round by round, so the live feed only knows about rounds
 * that already exist - at the start of the evening that is one. Simulating a
 * one-round tournament would price "who leads after round one", which is a
 * different and far more random question than who wins the night, and it would
 * flatten the favourites badly.
 *
 * Recent tournaments ran 7 and 8 rounds, so assume 7 until the real number
 * exceeds it, then believe what we can see.
 */
const ASSUMED_ROUNDS = Number(process.env.OUTRIGHT_ASSUMED_ROUNDS || 7)

/** Anything below this is noise from the sampling, not a real chance. */
const MIN_PROBABILITY = 1 / MAX_ODDS

function toOdds(probability) {
  const safe = Math.min(Math.max(probability, MIN_PROBABILITY), 1 / MIN_ODDS)
  return Math.round((1 / safe) * 100) / 100
}

/**
 * Creates or reprices the outright market for the live tournament.
 *
 * Idempotent: safe on every live build. Repricing only touches runners while
 * the market is open, so a closed market keeps the prices it had.
 */
export async function syncOutright(live) {
  if (!live?.live || !live.tournament || !Array.isArray(live.entrants)) return null
  if (live.entrants.length < 4) return null // not a tournament yet

  const tournamentId = live.tournament.id
  const roundsPlayed = live.progress?.currentRoundNumber
    ? Math.max(0, live.progress.currentRoundNumber - 1)
    : 0
  // Believe the feed once it has drawn more rounds than we assumed; until then
  // the assumption is closer to the truth than "however many exist so far".
  const observedRounds = live.progress?.totalRounds || 0
  const totalRounds = Math.max(observedRounds, ASSUMED_ROUNDS)

  const existing = await prisma.outrightMarket.findUnique({ where: { tournamentId } })

  const market =
    existing ??
    (await prisma.outrightMarket.create({
      data: {
        tournamentId,
        tournamentName: live.tournament.name,
        totalRounds,
        roundsPlayed
      }
    }))

  if (market.status !== 'open') return market

  // Close once the tournament reaches the closing round. Read from the live
  // feed rather than a timer, so it tracks the actual pace of play.
  const currentRound = live.progress?.currentRoundNumber ?? 1
  if (currentRound >= market.closesAtRound) {
    return prisma.outrightMarket.update({
      where: { id: market.id },
      data: { status: 'closed', closedAt: new Date(), roundsPlayed, totalRounds }
    })
  }

  const roundsRemaining = Math.max(0, totalRounds - roundsPlayed)
  const { probabilities, runs } = simulateOutright(live.entrants, roundsRemaining, totalRounds, {
    runs: RUNS,
    // Vary the draw between reprices without becoming irreproducible.
    seed: 20260810 + roundsPlayed * 7919
  })

  for (const entrant of live.entrants) {
    const probability = probabilities.get(entrant.name) ?? 0
    await prisma.outrightRunner.upsert({
      where: { marketId_playerName: { marketId: market.id, playerName: entrant.name } },
      update: {
        probability,
        odds: toOdds(probability),
        points: entrant.points ?? 0,
        matchesPlayed: entrant.matches ?? 0
      },
      create: {
        marketId: market.id,
        playerName: entrant.name,
        probability,
        odds: toOdds(probability),
        points: entrant.points ?? 0,
        matchesPlayed: entrant.matches ?? 0
      }
    })
  }

  return prisma.outrightMarket.update({
    where: { id: market.id },
    data: { roundsPlayed, totalRounds, simulations: runs }
  })
}

/** The market with its field, priced, plus this user's stakes. */
export async function getOutright({ tournamentId, userId }) {
  const market = await prisma.outrightMarket.findUnique({
    where: { tournamentId },
    include: {
      runners: { orderBy: { probability: 'desc' } },
      bets: userId ? { where: { userId } } : false
    }
  })

  if (!market) return null

  const myBets = new Map((market.bets || []).map(bet => [bet.runnerId, bet]))

  return {
    id: market.id,
    tournamentName: market.tournamentName,
    status: market.status,
    closesAtRound: market.closesAtRound,
    roundsPlayed: market.roundsPlayed,
    totalRounds: market.totalRounds,
    simulations: market.simulations,
    winnerName: market.winnerName,
    runners: market.runners.map(runner => ({
      id: runner.id,
      playerName: runner.playerName,
      probability: runner.probability,
      odds: runner.odds,
      points: runner.points,
      matchesPlayed: runner.matchesPlayed,
      myBet: myBets.get(runner.id) ?? null
    }))
  }
}

/**
 * Backs one entrant to win the night.
 * @throws {Error} with `code` MARKET_CLOSED, BAD_STAKE, INSUFFICIENT_FUNDS or ALREADY_BET
 */
export async function placeOutrightBet({ userId, runnerId, stake }) {
  const amount = Math.floor(Number(stake))

  if (!Number.isFinite(amount) || amount < MIN_STAKE) {
    const error = new Error(`Stake at least ${MIN_STAKE} point.`)
    error.code = 'BAD_STAKE'
    throw error
  }

  return prisma.$transaction(async tx => {
    const runner = await tx.outrightRunner.findUnique({
      where: { id: runnerId },
      include: { market: true }
    })

    if (!runner) {
      const error = new Error('No such runner.')
      error.code = 'NO_MARKET'
      throw error
    }

    // Re-read inside the transaction: the round may have ticked over between
    // the page rendering and the click.
    if (runner.market.status !== 'open') {
      const error = new Error('Betting on the outright has closed.')
      error.code = 'MARKET_CLOSED'
      throw error
    }

    const existing = await tx.outrightBet.findUnique({
      where: { userId_runnerId: { userId, runnerId } }
    })
    if (existing) {
      const error = new Error(`You have already backed ${runner.playerName}.`)
      error.code = 'ALREADY_BET'
      throw error
    }

    const user = await tx.user.findUnique({ where: { id: userId } })
    if (user.balance < amount) {
      const error = new Error(`You only have ${user.balance} points.`)
      error.code = 'INSUFFICIENT_FUNDS'
      throw error
    }

    const potentialReturn = Math.floor(amount * runner.odds)

    const bet = await tx.outrightBet.create({
      data: {
        userId,
        marketId: runner.marketId,
        runnerId,
        playerName: runner.playerName,
        stake: amount,
        odds: runner.odds,
        potentialReturn
      }
    })

    const updated = await tx.user.update({
      where: { id: userId },
      data: { balance: { decrement: amount } }
    })

    await tx.ledgerEntry.create({
      data: {
        userId,
        amount: -amount,
        balanceAfter: updated.balance,
        reason: 'stake',
        betId: bet.id,
        note: `outright: ${runner.playerName}`
      }
    })

    return { bet, balance: updated.balance }
  })
}

/**
 * Settles the outright once the tournament is over.
 *
 * The status guard makes this safe to call repeatedly - which matters, because
 * it is driven by noticing the tournament has left the live feed, and that can
 * be noticed more than once.
 *
 * @param {string} tournamentId
 * @param {string|null} winnerName Canonical name of the winner, or null to void.
 * @returns {Promise<boolean>} whether this call settled it.
 */
export async function settleOutright(tournamentId, winnerName) {
  const market = await prisma.outrightMarket.findUnique({ where: { tournamentId } })
  if (!market) return false

  return prisma.$transaction(async tx => {
    const claimed = await tx.outrightMarket.updateMany({
      where: { id: market.id, status: { in: ['open', 'closed'] } },
      data: {
        status: winnerName ? 'settled' : 'void',
        winnerName: winnerName ?? null,
        settledAt: new Date(),
        closedAt: market.closedAt ?? new Date()
      }
    })

    if (claimed.count === 0) return false

    const bets = await tx.outrightBet.findMany({
      where: { marketId: market.id, status: 'open' }
    })

    for (const bet of bets) {
      const won = Boolean(winnerName) && bet.playerName === winnerName
      // No winner means the tournament never resolved, so stakes come back
      // rather than everyone losing on a technicality.
      const payout = !winnerName ? bet.stake : won ? bet.potentialReturn : 0
      const status = !winnerName ? 'void' : won ? 'won' : 'lost'

      await tx.outrightBet.update({
        where: { id: bet.id },
        data: { status, payout, settledAt: new Date() }
      })

      if (payout > 0) {
        const user = await tx.user.update({
          where: { id: bet.userId },
          data: { balance: { increment: payout } }
        })
        await tx.ledgerEntry.create({
          data: {
            userId: bet.userId,
            amount: payout,
            balanceAfter: user.balance,
            reason: !winnerName ? 'refund' : 'payout',
            betId: bet.id,
            note: `outright: ${bet.playerName}`
          }
        })
      }
    }

    return true
  })
}

export const OUTRIGHT_CONFIG = { MAX_ODDS, MIN_ODDS, MIN_STAKE, RUNS }
