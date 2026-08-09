import { useCallback, useEffect, useRef, useState } from 'react'
import { API_ENDPOINTS, apiFetch } from '../config/api'
import type { LivePayload } from '../types/live'

/** How often to re-read while a tournament is in progress and there is no stream. */
const POLL_LIVE_MS = 20_000

/**
 * How often to check when nothing is on. Most of the week the answer is "no",
 * and that answer is cheap on the backend - but there is no reason to ask for
 * it every twenty seconds.
 */
const POLL_IDLE_MS = 120_000

/**
 * Poll interval while the event stream is connected.
 *
 * The stream delivers changes in about a second, so this is no longer how
 * updates arrive - it is the safety net that covers a missed event, and the
 * way a tournament that starts later is discovered at all.
 */
const POLL_STREAMING_MS = 90_000

interface UseLiveTournamentReturn {
  live: LivePayload | null
  /** True only while a tournament is genuinely in progress. */
  isLive: boolean
  /** First load only, so a poll never blanks the view. */
  loading: boolean
  /** Set when the endpoint could not be reached - distinct from "nothing is on". */
  error: string | null
  /** True while push updates are arriving, rather than 20s polling. */
  streaming: boolean
  refresh: () => void
}

/**
 * Polls the live endpoint for a tournament in progress.
 *
 * Backs off while the tab is hidden and reads once immediately on return, so a
 * phone left in a pocket during a match does not keep the connection busy and
 * does not show a stale score when it comes back out.
 */
export function useLiveTournament(): UseLiveTournamentReturn {
  const [live, setLive] = useState<LivePayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [streaming, setStreaming] = useState(false)

  // Held in refs so the polling effect does not restart on every response,
  // which would reset the interval and make the true period unpredictable.
  const isLiveRef = useRef(false)
  const streamingRef = useRef(false)
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = useCallback(async () => {
    try {
      const response = await apiFetch(API_ENDPOINTS.live)
      const payload: LivePayload = response.data

      setLive(payload)
      setError(null)
      isLiveRef.current = Boolean(payload?.live)

      if (!payload?.live && payload?.reason && import.meta.env.DEV) {
        console.log(`[live] nothing running: ${payload.reason}`)
      }
    } catch (caught) {
      // Keep whatever was last shown rather than tearing the view down: a
      // single failed poll mid-tournament should not empty the screen.
      setError(caught instanceof Error ? caught.message : 'Could not reach the live feed')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    const schedule = () => {
      if (cancelled) return
      const delay = streamingRef.current
        ? POLL_STREAMING_MS
        : isLiveRef.current
          ? POLL_LIVE_MS
          : POLL_IDLE_MS
      timeoutRef.current = setTimeout(tick, delay)
    }

    const tick = async () => {
      if (document.hidden) {
        // Nobody is looking. Come back later without spending a request.
        schedule()
        return
      }
      await load()
      schedule()
    }

    const onVisibilityChange = () => {
      if (document.hidden) return
      if (timeoutRef.current) clearTimeout(timeoutRef.current)
      tick()
    }

    // The first read is unconditional. A tab opened in the background or
    // restored on startup is hidden, and skipping this would leave the view
    // with nothing for a full idle interval - including the answer to whether
    // the Live tab should exist at all.
    load().then(() => {
      if (!cancelled) schedule()
    })

    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      cancelled = true
      if (timeoutRef.current) clearTimeout(timeoutRef.current)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [load])

  // Push updates. The backend holds one connection to the tournament software
  // and forwards a `change` whenever it reports one, which lands in about a
  // second instead of waiting out a poll. Polling continues underneath at a
  // longer interval, so a dropped stream degrades rather than stalls.
  useEffect(() => {
    if (typeof EventSource === 'undefined') return undefined

    const source = new EventSource(API_ENDPOINTS.liveStream)

    const markStreaming = (value: boolean) => {
      streamingRef.current = value
      setStreaming(value)
    }

    source.addEventListener('open', () => markStreaming(true))
    source.addEventListener('change', () => {
      load()
    })
    source.addEventListener('error', () => {
      // EventSource reconnects on its own; just fall back to the shorter poll
      // in the meantime.
      markStreaming(false)
    })

    return () => {
      markStreaming(false)
      source.close()
    }
  }, [load])

  return {
    live,
    isLive: Boolean(live?.live),
    loading,
    error,
    streaming,
    refresh: load
  }
}
