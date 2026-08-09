import { describe, it, expect } from 'vitest'
import { relevantTransactions } from './live-socket.js'

/**
 * The fixture is a real `new-transactions` payload, captured from
 * api.tournament.io/v1/result while a score was entered on a live tournament.
 * Trimmed to the fields this code looks at; the shape is verbatim.
 */
const SAVE_MATCH_RESULT = {
  tournamentId: 'tio:oYpaVMJ0A9pmD',
  timestamp: 1786310679840,
  name: 'SAVE_MATCH_RESULT',
  number: 16,
  basedOn: 'SkkRbw3qgZa6HDVDv9ibB',
  changes: [
    {
      matchId: 'tio:NdTCDjvWf8yXY',
      match: { encounters: [[[7, 6]]], state: 'played', points: [7, 6], winner: 0, draw: false },
      change: 'UPDATE_MATCH'
    },
    { courtIds: ['tio:ktw15zV6sFKeE'], change: 'REMOVE_ACTIVE_MATCHES' }
  ]
}

const NEXT_ROUND = {
  tournamentId: 'tio:oYpaVMJ0A9pmD',
  timestamp: 1786310680998,
  number: 17,
  changes: [
    { round: { index: 4, _id: 'tio:87vg8OJWJJ0lv' }, change: 'ADD_ROUND' },
    { matches: [{ _id: 'tio:ic1K9StEKcAV3', state: 'open' }], change: 'ADD_MATCHES' },
    { matchIds: ['tio:ic1K9StEKcAV3'], change: 'ANNOUNCE_MATCHES' }
  ]
}

const FOLLOWED = 'tio:oYpaVMJ0A9pmD'

describe('relevantTransactions', () => {
  it('accepts a real captured score entry', () => {
    expect(relevantTransactions([SAVE_MATCH_RESULT], FOLLOWED)).toHaveLength(1)
  })

  it('accepts a batch, as the upstream sends it', () => {
    expect(relevantTransactions([SAVE_MATCH_RESULT, NEXT_ROUND], FOLLOWED)).toHaveLength(2)
  })

  it('ignores another tournament, so its results cannot drop our cache', () => {
    const other = { ...SAVE_MATCH_RESULT, tournamentId: 'tio:somethingElse' }
    expect(relevantTransactions([other], FOLLOWED)).toEqual([])
  })

  it('keeps a transaction with no tournamentId', () => {
    // The subscription is already per tournament; the field is a cross-check,
    // so its absence must not mean a real result is dropped on the floor.
    const { tournamentId, ...withoutId } = SAVE_MATCH_RESULT
    expect(relevantTransactions([withoutId], FOLLOWED)).toHaveLength(1)
  })

  it('tolerates a bare object instead of an array', () => {
    expect(relevantTransactions(SAVE_MATCH_RESULT, FOLLOWED)).toHaveLength(1)
  })

  it('survives junk without throwing', () => {
    // A refetch is the worst outcome of a bad event; a crash must not be.
    expect(relevantTransactions(null, FOLLOWED)).toEqual([])
    expect(relevantTransactions(undefined, FOLLOWED)).toEqual([])
    expect(relevantTransactions([], FOLLOWED)).toEqual([])
    expect(relevantTransactions([null, 'nonsense', 42], FOLLOWED)).toEqual([])
  })
})
