/**
 * The prediction game: play-money stakes on matches that have not started.
 *
 * Points only. Nothing here touches money, and nothing here writes to the
 * tournament data the ratings are built from - markets mirror upstream matches
 * by id and hold their own snapshot, so a settled bet still reads correctly
 * long after the tournament has left the live feed.
 *
 * Markets follow the live feed rather than being managed by hand:
 *   drawn but not on a table  -> open
 *   announced / being played  -> closed
 *   played                    -> settled
 */
import prisma from '../utils/db.js'
import { trueskill } from './trueskill-engine.js'
import { Rating } from 'ts-trueskill'

/** Everyone starts here. Also the grant a new account is created with. */
export const STARTING_BALANCE = 1000

/**
 * Longest odds we will write. A 2% shot priced honestly is 50x, and one lucky
 * bet would then dwarf a season of judgement - this keeps a single result from
 * deciding the leaderboard.
 */
const MAX_ODDS = 15

/** Shortest odds. Below this a bet is not a prediction, it is a deposit. */
const MIN_ODDS = 1.02

const MIN_STAKE = 1

/**
 * How long after a match is put on a table it can still be backed.
 *
 * Closing on announcement sounds right and does not work: this club plays on
 * four tables, so a 16-player round is four matches that all go up at the same
 * instant, with no queue behind them. Nothing is ever "drawn but waiting", so
 * nothing would ever be bettable.
 *
 * Leaving it open until a score appears does not work either - the club records
 * only the final result, never live scores, so "no score yet" lasts the whole
 * match and anyone at the table could back a team that is 6-0 up.
 *
 * A short window from the upstream startTime is the honest compromise: everyone
 * reads the same clock, and a minute or two of play reveals little. Set
 * BET_WINDOW_SECONDS to 0 to require a genuine queue instead.
 */
const BET_WINDOW_MS = Number(process.env.BET_WINDOW_SECONDS ?? 120) * 1000

/**
 * Whether a match can still be backed.
 *
 * @param {object} match A live match, as the live payload carries it.
 * @param {number} now Milliseconds, injectable for tests.
 */
export function isBettable(match, now = Date.now()) {
  // Drawn but not yet on a table: always fair game.
  if (match.status === 'upcoming') return true
  if (match.status !== 'running') return false

  // Any score at all means the match is genuinely under way and observable.
  const scored = Array.isArray(match.score) && match.score.some(value => Number(value) > 0)
  if (scored) return false

  if (BET_WINDOW_MS <= 0) return false

  const started = match.startTime ? new Date(match.startTime).getTime() : NaN
  // No start time means we cannot bound the window, so do not open one.
  if (!Number.isFinite(started)) return false

  return now - started < BET_WINDOW_MS
}

/** Probabilities are clamped before inversion so odds stay inside the caps. */
function toOdds(probability) {
  const safe = Math.min(Math.max(probability, 1 / MAX_ODDS), 1 / MIN_ODDS)
  return Math.round((1 / safe) * 100) / 100
}

/** Both sides' odds for a market, from team 1's win probability. */
export function oddsFor(team1Probability) {
  return {
    team1: toOdds(team1Probability),
    team2: toOdds(1 - team1Probability)
  }
}

/** Win probability for team 1, from the rated players carried on a live match. */
export function probabilityFor(match) {
  const toRatings = team =>
    (team?.players || []).map(player => new Rating(player.mu, player.sigma))

  const team1 = toRatings(match.team1)
  const team2 = toRatings(match.team2)
  if (team1.length === 0 || team2.length === 0) return 0.5

  return trueskill.winProbability(team1, team2)
}

/**
 * Brings markets in line with the live feed.
 *
 * Called on every uncached live build, which since the socket landed means
 * roughly once per real change. Everything is idempotent: running it twice must
 * not open a second market, close an open bet twice, or pay anyone twice.
 *
 * @param {object} live The payload from live-service.
 * @param {Array} rawMatches Every upstream match, with state and displayScore.
 */
export async function syncMarkets(live, rawMatches) {
  if (!live?.live || !live.tournament) return { opened: 0, closed: 0, settled: 0 }

  const tournamentId = live.tournament.id
  let opened = 0

  // 1. Open or reprice markets for matches that can still be backed - see
  //    isBettable for why that is not simply "not started yet".
  for (const match of live.matches || []) {
    if (!isBettable(match)) continue

    const probability = probabilityFor(match)
    const started = match.startTime ? new Date(match.startTime).getTime() : NaN
    const closesAt =
      match.status === 'running' && Number.isFinite(started)
        ? new Date(started + BET_WINDOW_MS)
        : null

    const snapshot = {
      tournamentId,
      closesAt,
      tournamentName: live.tournament.name,
      roundName: match.roundName,
      team1Name: match.team1.name,
      team2Name: match.team2.name,
      team1Players: match.team1.players.map(p => p.canonicalName),
      team2Players: match.team2.players.map(p => p.canonicalName),
      team1Probability: probability
    }

    const result = await prisma.betMarket.upsert({
      where: { externalMatchId: match.id },
      // Reprice only while open. A closed or settled market keeps the numbers
      // it had, so its history does not change under anyone. closesAt is not
      // extended here - a window must not slide forward on every sync.
      update: { team1Probability: probability },
      create: { externalMatchId: match.id, ...snapshot }
    })

    if (result.openedAt.getTime() > Date.now() - 5000) opened += 1
  }

  // 2. Close anything no longer bettable - the window elapsed, a score
  //    appeared, or the match is done.
  const stillOpen = new Set((live.matches || []).filter(match => isBettable(match)).map(m => m.id))

  const closed = await prisma.betMarket.updateMany({
    where: {
      tournamentId,
      status: 'open',
      externalMatchId: { notIn: [...stillOpen] }
    },
    data: { status: 'closed', closedAt: new Date() }
  })

  // 3. Settle everything that has a result.
  const settled = await settleFromMatches(rawMatches)

  return { opened, closed: closed.count, settled }
}

/**
 * Settles markets whose match has been played.
 *
 * Reads the raw upstream matches rather than the live view, because the live
 * view deliberately drops played matches - they are not bettable, but they are
 * exactly what settlement needs.
 */
export async function settleFromMatches(rawMatches) {
  const played = (rawMatches || []).filter(
    match => match.state === 'played' && Array.isArray(match.displayScore)
  )
  if (played.length === 0) return 0

  const markets = await prisma.betMarket.findMany({
    where: {
      externalMatchId: { in: played.map(m => m.id) },
      status: { in: ['open', 'closed'] }
    }
  })
  if (markets.length === 0) return 0

  const resultById = new Map(played.map(match => [match.id, match.displayScore.map(Number)]))
  let count = 0

  for (const market of markets) {
    const [team1Score, team2Score] = resultById.get(market.externalMatchId)

    // A tie has no winner to pay, and table soccer does not produce them - so
    // treat it as unresolvable and give everyone their stake back rather than
    // inventing a result.
    const winner = team1Score > team2Score ? 1 : team2Score > team1Score ? 2 : null

    const done = await settleMarket(market.id, { winner, team1Score, team2Score })
    if (done) count += 1
  }

  return count
}

/**
 * Settles one market and pays its bets, in a single transaction.
 *
 * The status guard is what makes this safe to call twice: the first call moves
 * the market off `open`/`closed`, so a concurrent second call updates nothing
 * and pays nobody.
 *
 * @returns {Promise<boolean>} whether this call was the one that settled it.
 */
export async function settleMarket(marketId, { winner, team1Score, team2Score }) {
  return prisma.$transaction(async tx => {
    const claimed = await tx.betMarket.updateMany({
      where: { id: marketId, status: { in: ['open', 'closed'] } },
      data: {
        status: winner === null ? 'void' : 'settled',
        winner,
        team1Score,
        team2Score,
        settledAt: new Date(),
        closedAt: new Date()
      }
    })

    if (claimed.count === 0) return false

    const bets = await tx.bet.findMany({ where: { marketId, status: 'open' } })

    for (const bet of bets) {
      // A void market returns the stake; otherwise the winner takes the return
      // that was locked in when the bet was placed.
      const won = winner !== null && bet.side === winner
      const payout = winner === null ? bet.stake : won ? bet.potentialReturn : 0
      const status = winner === null ? 'void' : won ? 'won' : 'lost'

      await tx.bet.update({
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
            reason: winner === null ? 'refund' : 'payout',
            betId: bet.id,
            note: `${bet.stake} at ${bet.odds}`
          }
        })
      }
    }

    return true
  })
}

/**
 * Places a bet.
 *
 * The market status is re-read inside the transaction rather than trusted from
 * the caller: between rendering a page and clicking, the match may well have
 * gone on the table.
 *
 * @throws {Error} with `code` of MARKET_CLOSED, BAD_STAKE, INSUFFICIENT_FUNDS or ALREADY_BET
 */
export async function placeBet({ userId, marketId, side, stake }) {
  const amount = Math.floor(Number(stake))

  if (![1, 2].includes(Number(side))) {
    const error = new Error('Pick one of the two teams.')
    error.code = 'BAD_SIDE'
    throw error
  }

  if (!Number.isFinite(amount) || amount < MIN_STAKE) {
    const error = new Error(`Stake at least ${MIN_STAKE} point.`)
    error.code = 'BAD_STAKE'
    throw error
  }

  return prisma.$transaction(async tx => {
    const market = await tx.betMarket.findUnique({ where: { id: marketId } })

    if (!market) {
      const error = new Error('No such market.')
      error.code = 'NO_MARKET'
      throw error
    }

    if (market.status !== 'open') {
      const error = new Error('That match is no longer open for bets.')
      error.code = 'MARKET_CLOSED'
      throw error
    }

    // Independent of whether a sync has run. Without this, a quiet spell
    // upstream would leave a lapsed market open and backable.
    if (market.closesAt && market.closesAt.getTime() <= Date.now()) {
      const error = new Error('Betting on that match has closed.')
      error.code = 'MARKET_CLOSED'
      throw error
    }

    const user = await tx.user.findUnique({ where: { id: userId } })
    if (user.balance < amount) {
      const error = new Error(`You only have ${user.balance} points.`)
      error.code = 'INSUFFICIENT_FUNDS'
      throw error
    }

    const odds = oddsFor(market.team1Probability)[side === 1 ? 'team1' : 'team2']
    const potentialReturn = Math.floor(amount * odds)

    const existing = await tx.bet.findUnique({
      where: { userId_marketId: { userId, marketId } }
    })
    if (existing) {
      const error = new Error('You have already bet on that match.')
      error.code = 'ALREADY_BET'
      throw error
    }

    const bet = await tx.bet.create({
      data: { userId, marketId, side: Number(side), stake: amount, odds, potentialReturn }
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
        note: `${market.team1Name} vs ${market.team2Name}`
      }
    })

    return { bet, balance: updated.balance }
  })
}

/** Open markets for a tournament, with this user's bet on each if there is one. */
export async function listMarkets({ tournamentId, userId }) {
  const markets = await prisma.betMarket.findMany({
    where: { tournamentId, status: { in: ['open', 'closed'] } },
    orderBy: [{ status: 'asc' }, { openedAt: 'asc' }],
    include: userId ? { bets: { where: { userId } } } : undefined
  })

  return markets.map(({ bets, ...market }) => ({
    ...market,
    odds: oddsFor(market.team1Probability),
    myBet: bets?.[0] ?? null
  }))
}

/** Everything one account has staked, newest first. */
export async function listMyBets(userId) {
  const [user, bets] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { balance: true } }),
    prisma.bet.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        market: {
          select: {
            team1Name: true,
            team2Name: true,
            roundName: true,
            tournamentName: true,
            status: true,
            winner: true,
            team1Score: true,
            team2Score: true
          }
        }
      }
    })
  ])

  return { balance: user?.balance ?? 0, bets }
}

/**
 * The standings for the prediction game.
 *
 * Accounts that never bet are left out - they all sit on the starting balance
 * and would pad the table with people who are not playing.
 */
export async function leaderboard() {
  // Both kinds of bet count. They come from separate tables because a match
  // market is two-sided and an outright is N-way, but to a player they are
  // simply bets - counting only one kind would show a balance that moved for
  // reasons the numbers beside it do not explain.
  const users = await prisma.user.findMany({
    where: { OR: [{ bets: { some: {} } }, { outrightBets: { some: {} } }] },
    select: {
      id: true,
      displayName: true,
      balance: true,
      player: { select: { name: true } },
      bets: { select: { status: true, stake: true, payout: true } },
      outrightBets: { select: { status: true, stake: true, payout: true } }
    }
  })

  return users
    .map(user => {
      const all = [...user.bets, ...user.outrightBets]
      const settled = all.filter(bet => bet.status === 'won' || bet.status === 'lost')
      const won = settled.filter(bet => bet.status === 'won').length
      const staked = all.reduce((sum, bet) => sum + bet.stake, 0)
      const returned = all.reduce((sum, bet) => sum + bet.payout, 0)

      return {
        id: user.id,
        name: user.player?.name ?? user.displayName ?? 'Unclaimed account',
        balance: user.balance,
        profit: user.balance - STARTING_BALANCE,
        bets: all.length,
        settled: settled.length,
        won,
        hitRate: settled.length > 0 ? Math.round((won / settled.length) * 1000) / 10 : null,
        staked,
        returned
      }
    })
    .sort((a, b) => b.balance - a.balance)
}

/**
 * One player's headline numbers.
 *
 * Deliberately does not join the markets. Computing these needs only the
 * stake, price, status and payout - pulling the fixture names and scores as
 * well would be joining two tables to render six figures, on every row anyone
 * opens. The bets themselves are a separate call, made only if asked for.
 *
 * Public, like the standings: this is a club game played with points, and half
 * the fun is seeing how somebody plays. Nothing here identifies an account.
 */
export async function playerBettingStats(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      displayName: true,
      balance: true,
      player: { select: { name: true } },
      bets: { select: { status: true, stake: true, odds: true, payout: true } },
      outrightBets: { select: { status: true, stake: true, odds: true, payout: true } }
    }
  })

  if (!user) return null

  const all = [...user.bets, ...user.outrightBets]
  const settled = all.filter(bet => bet.status === 'won' || bet.status === 'lost')
  const won = settled.filter(bet => bet.status === 'won')
  const settledStake = settled.reduce((sum, bet) => sum + bet.stake, 0)
  const settledReturn = settled.reduce((sum, bet) => sum + bet.payout, 0)

  // Odds below 2 are odds-on: the market thinks the pick is more likely than
  // not. Splitting there is what distinguishes styles of play.
  const favourites = settled.filter(bet => bet.odds < 2)
  const underdogs = settled.filter(bet => bet.odds >= 2)
  const rate = list =>
    list.length > 0
      ? Math.round((list.filter(b => b.status === 'won').length / list.length) * 1000) / 10
      : null

  return {
    id: user.id,
    name: user.player?.name ?? user.displayName ?? 'Unclaimed account',
    balance: user.balance,
    profit: user.balance - STARTING_BALANCE,
    stats: {
      bets: all.length,
      open: all.filter(bet => bet.status === 'open').length,
      settled: settled.length,
      won: won.length,
      hitRate: rate(settled),
      staked: all.reduce((sum, bet) => sum + bet.stake, 0),
      returned: all.reduce((sum, bet) => sum + bet.payout, 0),
      // Settled bets only - an open stake has not had the chance to come back.
      roi: settledStake > 0
        ? Math.round(((settledReturn - settledStake) / settledStake) * 1000) / 10
        : null,
      averageOdds:
        all.length > 0
          ? Math.round((all.reduce((sum, bet) => sum + bet.odds, 0) / all.length) * 100) / 100
          : null,
      biggestWin: won.reduce((best, bet) => Math.max(best, bet.payout), 0),
      favourites: { bets: favourites.length, hitRate: rate(favourites) },
      underdogs: { bets: underdogs.length, hitRate: rate(underdogs) }
    }
  }
}

/**
 * The bets themselves, with what each was on.
 *
 * Split from the stats because this is the expensive half - it joins both
 * market tables for the fixture names and results - and most people opening a
 * row want the summary, not the ledger.
 */
export async function playerBets(userId, { limit = 50 } = {}) {
  const [matches, outrights] = await Promise.all([
    prisma.bet.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        market: {
          select: {
            team1Name: true,
            team2Name: true,
            roundName: true,
            tournamentName: true,
            team1Score: true,
            team2Score: true
          }
        }
      }
    }),
    prisma.outrightBet.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: { market: { select: { tournamentName: true, winnerName: true } } }
    })
  ])

  const shape = bet => ({
    id: bet.id,
    createdAt: bet.createdAt,
    stake: bet.stake,
    odds: bet.odds,
    potentialReturn: bet.potentialReturn,
    status: bet.status,
    payout: bet.payout
  })

  const all = [
    ...matches.map(bet => ({
      ...shape(bet),
      kind: 'match',
      pick: bet.side === 1 ? bet.market.team1Name : bet.market.team2Name,
      against: bet.side === 1 ? bet.market.team2Name : bet.market.team1Name,
      context: bet.market.roundName,
      tournamentName: bet.market.tournamentName,
      result:
        bet.market.team1Score === null ? null : `${bet.market.team1Score}-${bet.market.team2Score}`
    })),
    ...outrights.map(bet => ({
      ...shape(bet),
      kind: 'outright',
      pick: bet.playerName,
      against: null,
      context: 'Winner tonight',
      tournamentName: bet.market.tournamentName,
      result: bet.market.winnerName
    }))
  ]

  return all.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, limit)
}

export const BETTING_CONFIG = { STARTING_BALANCE, MAX_ODDS, MIN_ODDS, MIN_STAKE }
