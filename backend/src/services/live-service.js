/**
 * Read-through view of a tournament that is happening right now.
 *
 * Nothing here writes to the database. A tournament in progress has partial
 * results by definition, and the stored history is what every rating and
 * ranking in the app is derived from - so the live view reads the Tournament.app
 * API on demand and leaves the import to the weekly scheduled job, which runs
 * once the tournament is actually finished.
 *
 * Ratings are computed by replaying the full stored match history *plus* the
 * matches already played tonight, in one pass through the same engine the
 * stored ratings use. So predictions sharpen as the evening goes on, and a
 * player making their debut tonight still gets a rating rather than nothing.
 */
import { createTournamentIoClient, fetchTournamentBundle } from '../utils/tournament-io-client.js'
import { mapTournamentBundle, membersOf, roundSequence } from '../utils/tournament-io-mapper.js'
import { loadRatableMatches, normalizePlayerName } from './trueskill-service.js'
import { rateMatches, TRUESKILL_CONFIG } from './trueskill-engine.js'
import { closeUpstream, followTournament, onTransactions } from './live-socket.js'
import { syncMarkets } from './betting-service.js'
import { syncOutright, settleOutright } from './outright-service.js'
import prisma from '../utils/db.js'

/** How long a live payload is reused before the upstream API is hit again. */
const CACHE_TTL_MS = Number(process.env.LIVE_CACHE_TTL_MS || 15_000)

/**
 * How old a not-finished tournament may be and still count as "running".
 *
 * The API's full state vocabulary is not documented. Observed so far:
 * `finished` for a tournament that is over, and `check-in` for one that has
 * been created but not started. Rather than enumerate the rest, anything that
 * is *not* finished counts as a candidate - which is what let `check-in` work
 * the first time we saw it - and this window is what stops an abandoned draft
 * from showing as live forever.
 */
const MAX_AGE_HOURS = Number(process.env.LIVE_MAX_AGE_HOURS || 12)

/** The one state we have actually seen for a tournament that is over. */
const FINISHED = 'finished'

let cache = { at: 0, payload: null }

/** Subscribers to be told when the live data has actually changed. */
const changeListeners = new Set()

/**
 * Registers a callback fired when the tournament software reports a change.
 * Used by the SSE endpoint to push clients rather than have them poll.
 * @returns {() => void} unsubscribe
 */
export function onLiveChange(listener) {
  changeListeners.add(listener)
  return () => changeListeners.delete(listener)
}

// A change upstream makes the cached payload wrong by definition, so drop it
// and let the next read rebuild. Deliberately not rebuilding here: with nobody
// watching, that would replay the rating history for an audience of none.
onTransactions(change => {
  cache = { at: 0, payload: null }
  changeListeners.forEach(listener => {
    try {
      listener(change)
    } catch (error) {
      console.error('live change listener failed:', error)
    }
  })
})

/**
 * Classifies a match from the API.
 *
 * `played` and `bye` are the two states observed in real data. Everything else
 * is treated as "not decided yet" rather than being matched against a guessed
 * list of live-state names: an unknown state is far more likely to be a match
 * still to come than a finished one, and this way a vocabulary change degrades
 * into showing a match as upcoming instead of dropping it.
 */
export function classifyMatch(match) {
  if (match.state === 'played') return 'played'
  if (match.state === 'bye') return 'bye'

  const score = Array.isArray(match.displayScore) ? match.displayScore : null
  const hasScore = score ? score.some(value => Number(value) > 0) : false

  return match.isLiveResult === true || hasScore || match.startTime ? 'running' : 'upcoming'
}

/**
 * Every match across every group of the bundle, tagged with its group.
 *
 * The match carries a display name for its group ("Qualification") while the
 * group object carries the internal one ("COMMON-QUALIFICATION"), so prefer the
 * former - this name is shown to people.
 */
function allMatches(bundle) {
  return (bundle.groups || []).flatMap(({ group, matches }) =>
    (matches || []).map(match => ({ ...match, groupName: match.groupName || group.name || null }))
  )
}

/**
 * Picks the tournament to show as live.
 *
 * Newest not-finished tournament inside the age window. Returns the reason when
 * nothing qualifies, because "why is the live tab not showing" is the question
 * this endpoint will actually be debugged for.
 */
export function selectLiveTournament(tournaments, now = Date.now()) {
  const unfinished = (tournaments || []).filter(tournament => tournament.state !== FINISHED)

  if (unfinished.length === 0) {
    return { tournament: null, reason: 'every tournament the token can see is finished' }
  }

  const byNewest = [...unfinished].sort(
    (a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()
  )

  const maxAgeMs = MAX_AGE_HOURS * 60 * 60 * 1000
  const fresh = byNewest.find(tournament => {
    const started = new Date(tournament.date || 0).getTime()
    return Number.isFinite(started) && now - started <= maxAgeMs
  })

  if (!fresh) {
    const newest = byNewest[0]
    return {
      tournament: null,
      reason: `newest unfinished tournament ("${newest.name}") started more than ${MAX_AGE_HOURS}h ago`
    }
  }

  return { tournament: fresh, reason: null }
}

/**
 * Round progress, for the "Round 4 of 7" line.
 *
 * Counted within one group rather than across the whole tournament: a
 * Monster-DYP runs a qualification group and then a knockout bracket, and
 * pooling them would say "Round 6 of 11" when there are seven qualifying
 * rounds and the bracket has not started.
 */
export function summariseProgress(matches) {
  const groups = new Map()

  matches.forEach(match => {
    const groupName = match.groupName || 'Tournament'
    const roundName = match.roundName || groupName
    if (!groups.has(groupName)) groups.set(groupName, new Map())

    const rounds = groups.get(groupName)
    if (!rounds.has(roundName)) rounds.set(roundName, { name: roundName, total: 0, played: 0 })

    const round = rounds.get(roundName)
    round.total += 1
    if (classifyMatch(match) !== 'upcoming') round.played += 1
  })

  // The group in play is the first one, in group order, that still has an
  // unfinished round; once everything is done the last group is what matters.
  const ordered = [...groups.entries()].map(([groupName, rounds]) => ({
    groupName,
    rounds: [...rounds.values()].sort((a, b) => roundSequence(a.name) - roundSequence(b.name))
  }))

  const active =
    ordered.find(group => group.rounds.some(round => round.played < round.total)) ||
    ordered[ordered.length - 1]

  const rounds = active?.rounds || []
  const currentIndex = rounds.findIndex(round => round.played < round.total)
  const resolvedIndex = currentIndex === -1 ? rounds.length - 1 : currentIndex

  return {
    groupName: active?.groupName || null,
    currentRound: rounds[resolvedIndex]?.name || null,
    currentRoundNumber: rounds.length > 0 ? resolvedIndex + 1 : null,
    totalRounds: rounds.length,
    playedMatches: matches.filter(match => classifyMatch(match) === 'played').length,
    totalMatches: matches.filter(match => classifyMatch(match) !== 'bye').length
  }
}

/**
 * The field: one row per entrant with their rating and current position.
 *
 * Names are canonicalised here because the standings use whatever the
 * tournament software was given, while ratings are keyed by the alias-resolved
 * name - two spellings of the same person would otherwise price as two people.
 */
function buildEntrants(data, aliasesMap, ratings) {
  const standings = data.qualifying?.[0]?.standings || []

  return standings
    .filter(standing => !standing.deactivated && !standing.removed)
    .map(standing => {
      const name = normalizePlayerName(standing.name, aliasesMap)
      const rating = ratings[name]

      return {
        name,
        displayName: standing.name,
        mu: rating ? rating.mu : TRUESKILL_CONFIG.mu,
        sigma: rating ? rating.sigma : TRUESKILL_CONFIG.sigma,
        rated: Boolean(rating),
        points: standing.stats?.points ?? 0,
        matches: standing.stats?.matches ?? 0
      }
    })
}

/** Attaches the canonical name and current rating to each member of an entry. */
function toRatedTeam(entry, aliasesMap, ratings) {
  const members = membersOf(entry)

  return {
    name: entry?.name || members.map(member => member.name).join(' / '),
    players: members.map(member => {
      const canonicalName = normalizePlayerName(member.name, aliasesMap)
      const rating = ratings[canonicalName]

      return {
        id: member._id,
        name: member.name,
        canonicalName,
        // An unrated player is shown at the environment defaults rather than
        // being dropped, so a guest still produces a usable prediction - flagged
        // so the UI can say the number is a guess.
        mu: rating ? rating.mu : TRUESKILL_CONFIG.mu,
        sigma: rating ? rating.sigma : TRUESKILL_CONFIG.sigma,
        rated: Boolean(rating)
      }
    })
  }
}

/** Tonight's finished matches, in the shape the rating engine consumes. */
function playedMatchesForRating(matches, aliasesMap, fallbackDate) {
  return matches
    .filter(match => classifyMatch(match) === 'played')
    .map(match => {
      const [entry1, entry2] = match.entries || []
      const team1Players = membersOf(entry1).map(m => normalizePlayerName(m.name, aliasesMap))
      const team2Players = membersOf(entry2).map(m => normalizePlayerName(m.name, aliasesMap))
      const score = Array.isArray(match.displayScore) ? match.displayScore : null

      if (team1Players.length === 0 || team2Players.length === 0 || !score) return null

      const started = match.startTime ? new Date(match.startTime).getTime() : NaN

      return {
        matchId: match.id,
        date: Number.isFinite(started) ? started : fallbackDate,
        team1Players,
        team2Players,
        team1Score: Number(score[0]),
        team2Score: Number(score[1])
      }
    })
    .filter(Boolean)
}

/** The matches worth showing: in progress first, then what is coming up. */
function toLiveMatches(matches, aliasesMap, ratings) {
  return matches
    .map(match => ({ match, status: classifyMatch(match) }))
    .filter(({ status }) => status === 'running' || status === 'upcoming')
    .map(({ match, status }) => {
      const [entry1, entry2] = match.entries || []
      const score = Array.isArray(match.displayScore) ? match.displayScore : null

      return {
        id: match.id,
        status,
        groupName: match.groupName,
        roundName: match.roundName || null,
        roundSequence: roundSequence(match.roundName),
        startTime: match.startTime || null,
        score: score ? score.map(Number) : null,
        team1: toRatedTeam(entry1, aliasesMap, ratings),
        team2: toRatedTeam(entry2, aliasesMap, ratings)
      }
    })
    // A match with an unknown participant cannot be predicted or named.
    .filter(match => match.team1.players.length > 0 && match.team2.players.length > 0)
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'running' ? -1 : 1
      return a.roundSequence - b.roundSequence
    })
}

/**
 * Builds the live payload, or reports that nothing is running.
 * @param {Object} [options]
 * @param {boolean} [options.force] Bypass the cache.
 * @param {Object} [options.client] Injected API client, for replaying a
 *   finished tournament as if it were in progress. See live-service.test.js.
 * @returns {Promise<Object>} `{ live: false, reason }` or the full live view.
 */
export async function getLiveTournament({ force = false, client: injected } = {}) {
  if (!force && cache.payload && Date.now() - cache.at < CACHE_TTL_MS) {
    // Re-assert the subscription on the cheap path too, so the socket survives
    // a dropped connection without waiting for the cache to expire.
    if (cache.payload.live) followTournament(cache.payload.tournament.id)
    return { ...cache.payload, cached: true }
  }

  const client = injected || createTournamentIoClient()
  const tournaments = await client.listTournaments({ limit: 20 })
  const { tournament: candidate, reason } = selectLiveTournament(tournaments)

  if (!candidate) {
    // Nothing to follow: drop the upstream connection rather than hold one
    // open against a tournament that has finished.
    closeUpstream()
    settlePendingOutrights(client, null).catch(error =>
      console.error('Could not settle outrights:', error)
    )
    const payload = { live: false, reason, fetchedAt: new Date().toISOString() }
    cache = { at: Date.now(), payload }
    return payload
  }

  followTournament(candidate.id)

  const bundle = await fetchTournamentBundle(client, candidate.id)
  const matches = allMatches(bundle)

  // The normalised tournament, built from the matches already played. This is
  // the same shape a stored tournament has, so the frontend can run it through
  // the standings and season pipelines unchanged.
  const { data } = mapTournamentBundle(bundle)

  const startedAt = new Date(candidate.date || bundle.tournament.startTime || Date.now()).getTime()
  const { matches: stored, aliasesMap } = await loadRatableMatches()
  const tonight = playedMatchesForRating(matches, aliasesMap, startedAt)
  const { ratings } = rateMatches([...stored, ...tonight])

  const payload = {
    live: true,
    fetchedAt: new Date().toISOString(),
    tournament: {
      id: candidate.id,
      name: candidate.name,
      state: candidate.state,
      date: candidate.date,
      startTime: bundle.tournament.startTime || candidate.date,
      numPlayers: candidate.numPlayers ?? null,
      // Season projection only makes sense for the format the season is scored
      // on; the frontend uses this to decide whether to show it.
      mode: bundle.tournament.disciplines?.[0]?.entryType || null
    },
    progress: summariseProgress(matches),
    // A tournament sits in check-in for a while before the first round is
    // drawn - created, but with no players, rounds or matches yet. It is
    // genuinely on, so it stays live, but the UI needs to know there is
    // nothing to show rather than rendering an empty page.
    hasStarted: matches.length > 0,
    matches: toLiveMatches(matches, aliasesMap, ratings),
    ratedMatchesTonight: tonight.length,
    // The field, with ratings and where each entrant stands. The outright
    // simulator needs all of it in one place: standings carry raw names while
    // ratings are keyed by canonical ones, so resolve that here rather than
    // making every consumer redo it.
    entrants: buildEntrants(data, aliasesMap, ratings),
    data
  }

  cache = { at: Date.now(), payload }

  // Markets follow the feed: opened while a match waits for a table, closed
  // once it is announced, settled once it is played. Deliberately not awaited
  // into the response - a betting problem must not stop the live view
  // rendering, and every step is idempotent so the next build retries it.
  syncMarkets(payload, matches).catch(error =>
    console.error('Could not sync betting markets:', error)
  )
  syncOutright(payload).catch(error =>
    console.error('Could not sync the outright market:', error)
  )
  settlePendingOutrights(client, candidate.id).catch(error =>
    console.error('Could not settle outrights:', error)
  )

  return payload
}

/**
 * Settles outright markets whose tournament has finished.
 *
 * An outright resolves on the final standings, which arrive after the
 * tournament has left the live feed - so unlike match bets it cannot be settled
 * from the live payload. This looks for markets still pending on a tournament
 * that is no longer the live one, reads its result, and pays out.
 *
 * Cheap when there is nothing to do: one indexed query returning no rows.
 */
async function settlePendingOutrights(client, liveTournamentId) {
  const pending = await prisma.outrightMarket.findMany({
    where: { status: { in: ['open', 'closed'] }, tournamentId: { not: liveTournamentId ?? undefined } },
    select: { tournamentId: true }
  })

  for (const { tournamentId } of pending) {
    try {
      const bundle = await fetchTournamentBundle(client, tournamentId)

      // Only settle a tournament that is actually over. One that is merely
      // absent from the feed might just be between rounds.
      if (bundle.tournament.state !== FINISHED) continue

      const { data } = mapTournamentBundle(bundle)
      const { aliasesMap } = await loadRatableMatches()
      const first = data.qualifying?.[0]?.standings?.[0]
      const winner = first ? normalizePlayerName(first.name, aliasesMap) : null

      const settled = await settleOutright(tournamentId, winner)
      if (settled) console.log(`outright settled for ${tournamentId}: ${winner ?? 'void'}`)
    } catch (error) {
      // Leave it pending and try again next time rather than voiding a market
      // because one fetch failed.
      console.error(`Could not settle outright ${tournamentId}:`, error.message)
    }
  }
}

/** Drops the cached payload. Exported for tests. */
export function clearLiveCache() {
  cache = { at: 0, payload: null }
}
