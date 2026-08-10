import { describe, it, expect } from 'vitest'
import {
  CORRECTION_THRESHOLD,
  correctedPointsPerMatch,
  simulateOutright
} from './outright-simulator.js'

describe('correctedPointsPerMatch', () => {
  it('is plain points per match at or above the threshold', () => {
    // Verified against five finished tournaments: every player with 5+ matches
    // had corrected exactly equal to points / matches.
    expect(correctedPointsPerMatch(11, 5, 7)).toBeCloseTo(2.2, 3)
    expect(correctedPointsPerMatch(18, 7, 7)).toBeCloseTo(2.571, 3)
    expect(correctedPointsPerMatch(13, 6, 8)).toBeCloseTo(2.167, 3)
  })

  it('reproduces the observed penalties below the threshold', () => {
    // Real cases from 2026-08-05, all four-match players in a seven-round event.
    expect(correctedPointsPerMatch(9, 4, 7)).toBeCloseTo(1.875, 3) // API: 1.88
    expect(correctedPointsPerMatch(4, 4, 7)).toBeCloseTo(0.625, 3) // API: 0.63
    expect(correctedPointsPerMatch(3, 4, 7)).toBeCloseTo(0.375, 3) // API: 0.38
  })

  it('never rewards missing rounds', () => {
    const full = correctedPointsPerMatch(8, CORRECTION_THRESHOLD, 7)
    const partial = correctedPointsPerMatch(8, CORRECTION_THRESHOLD - 1, 7)
    expect(partial).toBeLessThan(full * (CORRECTION_THRESHOLD / (CORRECTION_THRESHOLD - 1)))
  })

  it('handles nobody having played', () => {
    expect(correctedPointsPerMatch(0, 0, 7)).toBe(0)
  })
})

describe('simulateOutright', () => {
  const field = (n, mu = 25) =>
    Array.from({ length: n }, (_, i) => ({
      name: `P${i}`,
      mu: mu + (i === 0 ? 12 : 0),
      sigma: 2,
      points: 0,
      matches: 0
    }))

  it('returns a probability distribution that sums to one', () => {
    const { probabilities } = simulateOutright(field(16), 7, 7, { runs: 400 })
    const total = [...probabilities.values()].reduce((sum, p) => sum + p, 0)
    expect(total).toBeCloseTo(1, 5)
  })

  it('makes the strongest player the most likely winner', () => {
    const { probabilities } = simulateOutright(field(16), 7, 7, { runs: 600 })
    const ranked = [...probabilities.entries()].sort((a, b) => b[1] - a[1])
    expect(ranked[0][0]).toBe('P0')
  })

  it('spreads the field more over one round than over seven', () => {
    // Skill separates with more rounds. This is why the assumed round count
    // matters so much: pricing one round prices a different question.
    const short = simulateOutright(field(16), 1, 1, { runs: 600 }).probabilities.get('P0')
    const long = simulateOutright(field(16), 7, 7, { runs: 600 }).probabilities.get('P0')
    expect(long).toBeGreaterThan(short)
  })

  it('is reproducible for a given seed', () => {
    const a = simulateOutright(field(8), 5, 5, { runs: 200, seed: 42 }).probabilities
    const b = simulateOutright(field(8), 5, 5, { runs: 200, seed: 42 }).probabilities
    expect([...a.entries()]).toEqual([...b.entries()])
  })

  it('carries existing points into the simulation', () => {
    // Someone already well ahead must be favoured over an equal player who is not.
    const entrants = field(8).map((e, i) => ({ ...e, mu: 25, points: i === 3 ? 18 : 0, matches: i === 3 ? 6 : 6 }))
    const { probabilities } = simulateOutright(entrants, 2, 8, { runs: 800 })
    const ranked = [...probabilities.entries()].sort((a, b) => b[1] - a[1])
    expect(ranked[0][0]).toBe('P3')
  })

  it('survives an empty field', () => {
    const { probabilities, runs } = simulateOutright([], 7, 7, { runs: 100 })
    expect(probabilities.size).toBe(0)
    expect(runs).toBe(0)
  })
})
