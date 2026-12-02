/**
 * Monte Carlo for "who wins the night".
 *
 * TrueSkill gives the chance one specific pair beats another. It cannot answer
 * "the chance Katharina finishes top of sixteen after seven rounds with a
 * different partner each round", because that depends on the draw. So the
 * tournament is played out many times and the winners counted.
 *
 * Three things here are measured from the club's own history rather than
 * assumed. Each is a modelling choice that moves the prices, so each is stated:
 *
 *   Ranking       Monster-DYP ranks on corrected points per match, not total
 *                 points, then average Buchholz. Verified against five finished
 *                 tournaments: for anyone with 5+ matches the corrected figure
 *                 is exactly points / matches.
 *
 *   Correction    Below that, `(points - 0.5 * missedRounds) / matches` matched
 *                 every penalised case found. Fitted from few samples, so it is
 *                 isolated here and only affects heavy absentees, who are not
 *                 realistic winners anyway.
 *
 *   Close wins    A win by two goals or fewer scores 2 rather than 3. Across
 *                 3,392 stored matches, 49.2% of decided matches were that
 *                 close, so results are scored against that rate.
 *
 * The pairing model is the weak point and is flagged in the return value: the
 * draw here is uniformly random, whereas Kickertool may avoid repeat partners.
 */
import { trueskill } from './trueskill-engine.js'
import { Rating } from 'ts-trueskill'

/** Measured over 3,392 stored matches. */
export const CLOSE_WIN_RATE = 0.492

/** Below this many matches, Kickertool applies its absence correction. */
export const CORRECTION_THRESHOLD = 5

/** Points lost per missed round, fitted from observed corrections. */
export const MISSED_ROUND_PENALTY = 0.5

const POINTS_WIN = 3
const POINTS_CLOSE_WIN = 2
const POINTS_CLOSE_LOSS = 1

/**
 * The number a Monster-DYP is ranked on.
 * @param {number} points Raw points scored.
 * @param {number} matches Matches played.
 * @param {number} totalRounds Rounds the tournament will have run.
 */
export function correctedPointsPerMatch(points, matches, totalRounds) {
  if (matches <= 0) return 0
  if (matches >= CORRECTION_THRESHOLD) return points / matches

  const missed = Math.max(0, totalRounds - matches)
  return (points - MISSED_ROUND_PENALTY * missed) / matches
}

/** Deterministic pseudo-random source, so a run can be reproduced. */
function makeRandom(seed) {
  let state = seed >>> 0
  return () => {
    // xorshift32 - fast, adequate for sampling, and reproducible.
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return ((state >>> 0) % 1_000_000) / 1_000_000
  }
}

function shuffle(items, random) {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * Plays the remaining rounds many times and counts the winners.
 *
 * @param {Array} entrants `{ name, mu, sigma, points, matches }` as things stand.
 * @param {number} roundsRemaining Rounds still to play.
 * @param {number} totalRounds Rounds the tournament will have run in total.
 * @param {object} [options] `{ runs, seed }`
 * @returns {{ probabilities: Map<string, number>, runs: number, assumptions: object }}
 */
export function simulateOutright(entrants, roundsRemaining, totalRounds, options = {}) {
  const runs = options.runs ?? 2000
  const random = makeRandom(options.seed ?? 20260810)

  const field = entrants.filter(entrant => entrant && entrant.name)
  const wins = new Map(field.map(entrant => [entrant.name, 0]))

  if (field.length === 0) {
    return { probabilities: new Map(), runs: 0, assumptions: assumptions(field.length) }
  }

  // Ratings are constant across runs, so build them once.
  const ratings = new Map(field.map(e => [e.name, new Rating(e.mu ?? 25, e.sigma ?? 25 / 3)]))

  for (let run = 0; run < runs; run++) {
    const points = new Map(field.map(e => [e.name, e.points ?? 0]))
    const played = new Map(field.map(e => [e.name, e.matches ?? 0]))

    for (let round = 0; round < roundsRemaining; round++) {
      const order = shuffle(field.map(e => e.name), random)

      // Four players make a match. Anyone left over sits the round out, which
      // is what happens on the night when the count does not divide.
      for (let i = 0; i + 3 < order.length; i += 4) {
        const team1 = [order[i], order[i + 1]]
        const team2 = [order[i + 2], order[i + 3]]

        const probability = trueskill.winProbability(
          team1.map(name => ratings.get(name)),
          team2.map(name => ratings.get(name))
        )

        const team1Wins = random() < probability
        const close = random() < CLOSE_WIN_RATE

        const winners = team1Wins ? team1 : team2
        const losers = team1Wins ? team2 : team1

        winners.forEach(name => {
          points.set(name, points.get(name) + (close ? POINTS_CLOSE_WIN : POINTS_WIN))
          played.set(name, played.get(name) + 1)
        })
        losers.forEach(name => {
          points.set(name, points.get(name) + (close ? POINTS_CLOSE_LOSS : 0))
          played.set(name, played.get(name) + 1)
        })
      }
    }

    // Rank the finished run and credit the winner.
    let best = null
    let bestScore = -Infinity
    let bestPoints = -Infinity

    for (const entrant of field) {
      const score = correctedPointsPerMatch(
        points.get(entrant.name),
        played.get(entrant.name),
        totalRounds
      )
      const raw = points.get(entrant.name)

      // Buchholz is the real tiebreak; total points is the closest stand-in
      // available without simulating who played whom.
      if (score > bestScore || (score === bestScore && raw > bestPoints)) {
        best = entrant.name
        bestScore = score
        bestPoints = raw
      }
    }

    if (best) wins.set(best, wins.get(best) + 1)
  }

  const probabilities = new Map()
  wins.forEach((count, name) => probabilities.set(name, count / runs))

  return { probabilities, runs, assumptions: assumptions(field.length) }
}

function assumptions(fieldSize) {
  return {
    pairing: 'uniform random each round; Kickertool may avoid repeat partners',
    closeWinRate: CLOSE_WIN_RATE,
    correction: `(points - ${MISSED_ROUND_PENALTY} * missed) / matches below ${CORRECTION_THRESHOLD} matches`,
    tiebreak: 'total points stands in for average Buchholz',
    fieldSize
  }
}
