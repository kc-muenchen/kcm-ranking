/**
 * Upstream Socket.IO connection to the tournament software, used purely as a
 * signal that something changed.
 *
 * The transaction payloads carry enough detail to apply changes locally, but
 * doing that would mean reimplementing their event sourcing - every change
 * type, transaction ordering, and gap recovery when `basedOn` does not match
 * what we last saw. Their own client does not do that either: it treats the
 * event as a prompt to re-read over REST. So do we. The worst a malformed or
 * unrecognised event can do here is trigger a redundant refetch.
 *
 * Discovered by watching the official live page (see docs/DEPLOYMENT.md):
 *   namespace  https://api.tournament.io/v1/result
 *   query      tournamentId=tio:...
 *   event      new-transactions  ->  [{ tournamentId, number, changes: [...] }]
 * No authentication is required; the connection is read-only either way.
 */
import { io } from 'socket.io-client'

const UPSTREAM_URL = process.env.TIO_SOCKET_URL || 'https://api.tournament.io/v1/result'

/** Set false to run on polling alone, e.g. if the upstream gateway misbehaves. */
const ENABLED = process.env.LIVE_SOCKET !== 'off'

const listeners = new Set()

/** The tournament currently being followed: { tournamentId, socket }. */
let current = null

/**
 * Registers a callback for upstream changes.
 * @param {(change: { tournamentId: string, transactions: number }) => void} listener
 * @returns {() => void} unsubscribe
 */
export function onTransactions(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function notify(change) {
  listeners.forEach(listener => {
    try {
      listener(change)
    } catch (error) {
      // One bad subscriber must not stop the others being told.
      console.error('live socket listener failed:', error)
    }
  })
}

/**
 * Picks the transactions in an upstream payload that concern this tournament.
 *
 * The event arrives as an array, but is normalised here rather than assumed:
 * this is the one place a change in the upstream payload shape would land, and
 * getting it wrong means either ignoring real results or refetching constantly.
 * A transaction with no tournamentId is kept - the subscription is already per
 * tournament, so the field is a cross-check, not the routing.
 *
 * @param {unknown} payload The `new-transactions` argument.
 * @param {string} tournamentId The tournament being followed.
 * @returns {Array} The relevant transactions, possibly empty.
 */
export function relevantTransactions(payload, tournamentId) {
  if (!payload) return []
  const list = Array.isArray(payload) ? payload : [payload]

  return list.filter(
    entry =>
      entry && typeof entry === 'object' &&
      (!entry.tournamentId || entry.tournamentId === tournamentId)
  )
}

/** Closes the upstream connection, if any. */
export function closeUpstream() {
  if (!current) return
  console.log(`live socket: disconnecting from ${current.tournamentId}`)
  current.socket.removeAllListeners()
  current.socket.close()
  current = null
}

/**
 * Follows a tournament, replacing any previous subscription.
 *
 * Safe to call on every request: following the same tournament again is a
 * no-op, so the caller does not have to track connection state.
 */
export function followTournament(tournamentId) {
  if (!ENABLED || !tournamentId) return
  if (current?.tournamentId === tournamentId) return

  closeUpstream()

  const socket = io(UPSTREAM_URL, {
    path: '/socket.io',
    query: { tournamentId },
    // The upstream completes its handshake only once the auth callback fires,
    // even with nothing to send - the public live page passes an empty object.
    auth: callback => callback({}),
    // Own Manager rather than one shared per host, so a future second
    // subscription cannot tear this one down.
    forceNew: true,
    reconnection: true,
    reconnectionDelayMax: 10_000
  })

  socket.on('connect', () => console.log(`live socket: following ${tournamentId}`))
  socket.on('connect_error', error => console.warn(`live socket: connect failed - ${error.message}`))
  socket.on('access-denied', payload => console.warn('live socket: access denied', payload))

  socket.on('new-transactions', payload => {
    const relevant = relevantTransactions(payload, tournamentId)
    if (relevant.length === 0) return

    console.log(`live socket: ${relevant.length} transaction(s) for ${tournamentId}`)
    notify({ tournamentId, transactions: relevant.length })
  })

  current = { tournamentId, socket }
}

/** The tournament being followed, or null. Exported for tests and diagnostics. */
export function followedTournament() {
  return current?.tournamentId ?? null
}
