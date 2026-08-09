import { describe, it, expect } from 'vitest'
import { classifyMatch, selectLiveTournament, summariseProgress } from './live-service.js'

/**
 * These two functions carry the guesses in the live path.
 *
 * We have never observed the API while a tournament was actually in progress -
 * every tournament the token can see reads `finished`, and the only match
 * states seen in real payloads are `played` and `bye`. So the rules are written
 * to degrade safely rather than to match an enum we cannot confirm, and these
 * tests pin that behaviour.
 */

describe('classifyMatch', () => {
  it('recognises the two states real payloads actually contain', () => {
    expect(classifyMatch({ state: 'played', displayScore: [7, 4] })).toBe('played')
    expect(classifyMatch({ state: 'bye' })).toBe('bye')
  })

  it('treats an unknown state as a match still to come, not a finished one', () => {
    // The failure that matters: a vocabulary change must never make a match
    // that has not been played disappear, or be counted into the standings.
    expect(classifyMatch({ state: 'totally_new_state' })).toBe('upcoming')
    expect(classifyMatch({ state: undefined })).toBe('upcoming')
    expect(classifyMatch({})).toBe('upcoming')
  })

  it('calls an undecided match running once there is any sign it began', () => {
    expect(classifyMatch({ state: 'pending', isLiveResult: true })).toBe('running')
    expect(classifyMatch({ state: 'pending', displayScore: [3, 1] })).toBe('running')
    expect(classifyMatch({ state: 'pending', startTime: '2026-08-12T18:30:00Z' })).toBe('running')
  })

  it('does not call 0-0 with no other signal a running match', () => {
    // A scheduled match can carry a zeroed score before anyone touches it.
    expect(classifyMatch({ state: 'pending', displayScore: [0, 0] })).toBe('upcoming')
  })
})

describe('selectLiveTournament', () => {
  const now = new Date('2026-08-12T20:00:00Z').getTime()
  const hoursAgo = hours => new Date(now - hours * 3600_000).toISOString()

  it('returns nothing when everything is finished', () => {
    const result = selectLiveTournament(
      [{ id: 'a', name: 'Last week', state: 'finished', date: hoursAgo(2) }],
      now
    )
    expect(result.tournament).toBeNull()
    expect(result.reason).toMatch(/finished/)
  })

  it('picks a not-finished tournament whatever its state is called', () => {
    // The point of the rule: we do not need to know the live state's name.
    const result = selectLiveTournament(
      [{ id: 'live', name: 'Tonight', state: 'some_unknown_running_state', date: hoursAgo(1) }],
      now
    )
    expect(result.tournament?.id).toBe('live')
  })

  it('picks up a tournament in check-in', () => {
    // `check-in` is a real state observed from the API, for a tournament that
    // has been created but not started. It was caught correctly the first time
    // we saw it precisely because the rule does not enumerate states.
    const result = selectLiveTournament(
      [{ id: 'tonight', name: 'test', state: 'check-in', date: hoursAgo(0) }],
      now
    )
    expect(result.tournament?.id).toBe('tonight')
  })

  it('ignores an abandoned tournament that was never marked finished', () => {
    const result = selectLiveTournament(
      [{ id: 'stale', name: 'Draft from March', state: 'setup', date: hoursAgo(24 * 90) }],
      now
    )
    expect(result.tournament).toBeNull()
    expect(result.reason).toMatch(/more than/)
  })

  it('prefers the newest candidate when an old draft is also open', () => {
    const result = selectLiveTournament(
      [
        { id: 'stale', name: 'Draft from March', state: 'setup', date: hoursAgo(24 * 90) },
        { id: 'tonight', name: 'Mini-Challenger', state: 'setup', date: hoursAgo(1) }
      ],
      now
    )
    expect(result.tournament?.id).toBe('tonight')
  })

  it('handles an empty list without throwing', () => {
    expect(selectLiveTournament([], now).tournament).toBeNull()
    expect(selectLiveTournament(undefined, now).tournament).toBeNull()
  })
})

describe('summariseProgress', () => {
  const played = (groupName, roundName) => ({ groupName, roundName, state: 'played', displayScore: [7, 4] })
  const upcoming = (groupName, roundName) => ({ groupName, roundName, state: 'pending' })

  it('counts rounds within the group being played, not across the tournament', () => {
    // A Monster-DYP is seven qualifying rounds and then a bracket. Pooling them
    // would report "Round 6 of 11" while the bracket has not even started.
    const progress = summariseProgress([
      played('Qualification', 'Round 1'),
      played('Qualification', 'Round 2'),
      upcoming('Qualification', 'Round 3'),
      upcoming('Profi', 'FINALS-1-4'),
      upcoming('Profi', 'FINALS-1-2')
    ])

    expect(progress.groupName).toBe('Qualification')
    expect(progress.currentRound).toBe('Round 3')
    expect(progress.currentRoundNumber).toBe(3)
    expect(progress.totalRounds).toBe(3)
  })

  it('moves to the bracket once qualification is complete', () => {
    const progress = summariseProgress([
      played('Qualification', 'Round 1'),
      upcoming('Profi', 'FINALS-1-2'),
      upcoming('Profi', 'FINALS-1-1')
    ])

    expect(progress.groupName).toBe('Profi')
    // Semi-finals before the final, by bracket size.
    expect(progress.currentRound).toBe('FINALS-1-2')
  })

  it('reports overall match counts and excludes byes from the total', () => {
    const progress = summariseProgress([
      played('Qualification', 'Round 1'),
      played('Qualification', 'Round 1'),
      { groupName: 'Qualification', roundName: 'Round 1', state: 'bye' },
      upcoming('Qualification', 'Round 2')
    ])

    expect(progress.playedMatches).toBe(2)
    expect(progress.totalMatches).toBe(3)
  })

  it('stays on the last round when everything has been played', () => {
    const progress = summariseProgress([
      played('Qualification', 'Round 1'),
      played('Qualification', 'Round 2')
    ])

    expect(progress.currentRound).toBe('Round 2')
    expect(progress.currentRoundNumber).toBe(2)
  })
})
