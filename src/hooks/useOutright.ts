import { useCallback, useEffect, useState } from 'react'
import { API_ENDPOINTS, apiFetch } from '../config/api'
import type { OutrightRunner } from '../components/LiveSidebar'

export interface OutrightMarket {
  id: string
  tournamentName: string
  status: 'open' | 'closed' | 'settled' | 'void'
  closesAtRound: number
  roundsPlayed: number
  totalRounds: number | null
  simulations: number
  winnerName: string | null
  runners: OutrightRunner[]
}

/**
 * The "who wins tonight" market.
 *
 * Reloaded on the same signal as everything else live: prices only move when a
 * round completes, so there is nothing to gain from a timer of its own.
 */
export function useOutright({ enabled, changeKey }: { enabled: boolean; changeKey: string | number }) {
  const [market, setMarket] = useState<OutrightMarket | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!enabled) {
      setMarket(null)
      return
    }
    try {
      const response = await apiFetch(API_ENDPOINTS.outright.market)
      setMarket(response.data.market)
    } catch {
      setMarket(null)
    }
  }, [enabled])

  useEffect(() => {
    load()
  }, [load, changeKey])

  const place = useCallback(
    async (runnerId: string, stake: number) => {
      setError(null)
      try {
        await apiFetch(API_ENDPOINTS.outright.place, {
          method: 'POST',
          body: JSON.stringify({ runnerId, stake })
        })
        await load()
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'Could not place that bet.')
      }
    },
    [load]
  )

  return { market, error, place, refresh: load }
}
