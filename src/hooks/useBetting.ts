import { useCallback, useEffect, useState } from 'react'
import { API_ENDPOINTS, apiFetch } from '../config/api'

export interface MyBet {
  id: string
  side: number
  stake: number
  odds: number
  potentialReturn: number
  status: 'open' | 'won' | 'lost' | 'void'
  payout: number
}

export interface Market {
  id: string
  externalMatchId: string
  roundName: string | null
  team1Name: string
  team2Name: string
  team1Probability: number
  status: 'open' | 'closed' | 'settled' | 'void'
  winner: number | null
  team1Score: number | null
  team2Score: number | null
  odds: { team1: number; team2: number }
  myBet: MyBet | null
}

interface BettingState {
  markets: Market[]
  balance: number | null
  loading: boolean
  error: string | null
  /** Places a bet and refreshes. Throws with a readable message on refusal. */
  placeBet: (marketId: string, side: 1 | 2, stake: number) => Promise<void>
  refresh: () => Promise<void>
}

/**
 * Markets for whatever is being played, plus this account's balance.
 *
 * Refreshed on the same signal the live view uses rather than on a timer of its
 * own: odds move when ratings move, and ratings move when a match is played.
 */
export function useBetting({
  enabled,
  signedIn,
  changeKey
}: {
  enabled: boolean
  signedIn: boolean
  /** Changes whenever the live data did, so markets reprice with it. */
  changeKey: string | number
}): BettingState {
  const [markets, setMarkets] = useState<Market[]>([])
  const [balance, setBalance] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!enabled) {
      setMarkets([])
      return
    }

    setLoading(true)
    try {
      const response = await apiFetch(API_ENDPOINTS.bets.markets)
      setMarkets(response.data.markets ?? [])
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load the markets.')
    } finally {
      setLoading(false)
    }

    if (signedIn) {
      try {
        const mine = await apiFetch(API_ENDPOINTS.bets.mine)
        setBalance(mine.data.balance)
      } catch {
        // A missing balance is not worth breaking the panel over.
        setBalance(null)
      }
    } else {
      setBalance(null)
    }
  }, [enabled, signedIn])

  useEffect(() => {
    refresh()
  }, [refresh, changeKey])

  const placeBet = useCallback(
    async (marketId: string, side: 1 | 2, stake: number) => {
      const response = await apiFetch(API_ENDPOINTS.bets.place, {
        method: 'POST',
        body: JSON.stringify({ marketId, side, stake })
      })
      setBalance(response.data.balance)
      await refresh()
    },
    [refresh]
  )

  return { markets, balance, loading, error, placeBet, refresh }
}
