import { describe, it, expect } from 'vitest'
import { BETTING_CONFIG, isBettable, oddsFor, probabilityFor } from './betting-service.js'

const { MAX_ODDS, MIN_ODDS } = BETTING_CONFIG

describe('oddsFor', () => {
  it('prices an even match at close to evens on both sides', () => {
    const odds = oddsFor(0.5)
    expect(odds.team1).toBeCloseTo(2, 1)
    expect(odds.team2).toBeCloseTo(2, 1)
  })

  it('pays the underdog more than the favourite', () => {
    const odds = oddsFor(0.84)
    expect(odds.team1).toBeLessThan(1.3)
    expect(odds.team2).toBeGreaterThan(5)
  })

  it('caps long odds so one lucky bet cannot decide the season', () => {
    // Priced honestly a 1% shot is 100x, and a single hit would dwarf months of
    // judgement. The cap is a deliberate distortion, so pin it.
    const odds = oddsFor(0.01)
    expect(odds.team2).toBeLessThanOrEqual(MAX_ODDS)
    expect(odds.team1).toBeGreaterThanOrEqual(MIN_ODDS)
  })

  it('never returns odds below 1, which would take points off a winner', () => {
    for (const probability of [0.999, 0.99, 0.95, 0.5, 0.05, 0.001]) {
      const odds = oddsFor(probability)
      expect(odds.team1).toBeGreaterThan(1)
      expect(odds.team2).toBeGreaterThan(1)
    }
  })

  it('keeps a stake-sized return from rounding to zero', () => {
    // floor(stake * odds) must still beat the stake at the shortest price,
    // otherwise winning a bet could cost points.
    const shortest = oddsFor(0.999).team1
    expect(Math.floor(100 * shortest)).toBeGreaterThan(100)
  })
})

describe('isBettable', () => {
  const now = new Date('2026-08-10T08:00:00Z').getTime()
  const secondsAgo = seconds => new Date(now - seconds * 1000).toISOString()

  it('always allows a match that is drawn but not on a table', () => {
    expect(isBettable({ status: 'upcoming' }, now)).toBe(true)
  })

  it('allows a match that just went on within the window', () => {
    // Without this there is nothing to bet on at all: this club plays four
    // tables, so a 16-player round goes up all at once with no queue behind it.
    expect(isBettable({ status: 'running', startTime: secondsAgo(30), score: null }, now)).toBe(true)
  })

  it('refuses once the window has elapsed', () => {
    expect(isBettable({ status: 'running', startTime: secondsAgo(600), score: null }, now)).toBe(false)
  })

  it('refuses as soon as anything has been scored', () => {
    // The observable state of the match has changed, so being in the room is
    // now worth something.
    expect(isBettable({ status: 'running', startTime: secondsAgo(5), score: [1, 0] }, now)).toBe(false)
    expect(isBettable({ status: 'running', startTime: secondsAgo(5), score: [0, 3] }, now)).toBe(false)
  })

  it('treats a 0-0 score as not yet scored', () => {
    expect(isBettable({ status: 'running', startTime: secondsAgo(5), score: [0, 0] }, now)).toBe(true)
  })

  it('refuses when there is no start time to bound the window', () => {
    // Better no market than one that never closes.
    expect(isBettable({ status: 'running', startTime: null, score: null }, now)).toBe(false)
  })

  it('refuses anything already played', () => {
    expect(isBettable({ status: 'played', startTime: secondsAgo(5) }, now)).toBe(false)
    expect(isBettable({ status: 'bye' }, now)).toBe(false)
  })
})

describe('probabilityFor', () => {
  const player = (mu, sigma) => ({ mu, sigma })

  it('gives an even match to neither side', () => {
    const match = {
      team1: { players: [player(25, 3), player(25, 3)] },
      team2: { players: [player(25, 3), player(25, 3)] }
    }
    expect(probabilityFor(match)).toBeCloseTo(0.5, 2)
  })

  it('favours the stronger pair', () => {
    const match = {
      team1: { players: [player(38, 2), player(30, 2)] },
      team2: { players: [player(20, 2), player(18, 2)] }
    }
    expect(probabilityFor(match)).toBeGreaterThan(0.9)
  })

  it('falls back to even rather than throwing on an incomplete match', () => {
    // A market must never be priced off a half-read fixture.
    expect(probabilityFor({ team1: { players: [] }, team2: { players: [player(25, 3)] } })).toBe(0.5)
    expect(probabilityFor({})).toBe(0.5)
  })

  it('is symmetric: swapping the teams gives the complement', () => {
    const strong = [player(35, 2)]
    const weak = [player(20, 2)]
    const forward = probabilityFor({ team1: { players: strong }, team2: { players: weak } })
    const reversed = probabilityFor({ team1: { players: weak }, team2: { players: strong } })
    expect(forward + reversed).toBeCloseTo(1, 5)
  })
})
