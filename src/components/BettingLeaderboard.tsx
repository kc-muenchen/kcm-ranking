import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Coins } from '@phosphor-icons/react'
import { API_ENDPOINTS, apiFetch } from '../config/api'
import { useAuth } from '../hooks/useAuth'
import { EmptyState, ErrorState } from './ui/States'
import BettingPlayerDetail from './BettingPlayerDetail'
import { CaretDown } from '@phosphor-icons/react'
import { staggerChild, staggerParent } from '../lib/motion'

interface Standing {
  id: string
  name: string
  balance: number
  profit: number
  bets: number
  settled: number
  won: number
  hitRate: number | null
  staked: number
  returned: number
}

/**
 * Standings for the prediction game.
 *
 * Ranked on points held rather than hit rate: backing every favourite wins
 * often and earns little, and the game is meant to reward judgement about
 * price, not the ability to spot a favourite.
 */
function BettingLeaderboard() {
  const { user } = useAuth()
  const [rows, setRows] = useState<Standing[] | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    apiFetch(API_ENDPOINTS.bets.leaderboard)
      .then(response => setRows(response.data))
      .catch(caught =>
        setError(caught instanceof Error ? caught.message : 'Could not load the standings.')
      )
  }, [])

  if (error) return <ErrorState title="Could not load the prediction standings" detail={error} />

  if (rows && rows.length === 0) {
    return (
      <EmptyState
        icon={<Coins size={18} weight="bold" />}
        title="Nobody has bet yet"
        hint="During a tournament the Live tab carries a market on every match and one on who wins the night. Everyone starts with 1,000 points."
      />
    )
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold tracking-tight text-fg">Prediction standings</h2>
        <p className="text-[0.9375rem] text-fg-dim">
          {rows ? `${rows.length} playing` : 'Loading…'} · everyone starts with 1,000 points
        </p>
      </div>

      <p className="max-w-[76ch] border-l-2 border-line py-1 pl-3 text-[0.9375rem] leading-relaxed text-fg-faint">
        Ranked on points held, not on how often you are right — backing every favourite is easy and
        earns almost nothing. Hit rate counts only settled bets. Points, never money. Open a row to
        see what somebody backed.
      </p>

      <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
        <table className="w-full min-w-[38rem] border-collapse">
          <thead>
            <tr className="border-b border-line-strong">
              <th className="colhead py-2 pr-3 text-left">Rank</th>
              <th className="colhead py-2 pr-3 text-left">Player</th>
              <th className="colhead py-2 pr-3 text-right">Points</th>
              <th className="colhead py-2 pr-3 text-right">Profit</th>
              <th className="colhead py-2 pr-3 text-right">Bets</th>
              <th className="colhead py-2 pr-3 text-right">Won</th>
              <th className="colhead py-2 text-right">Hit rate</th>
            </tr>
          </thead>
          <motion.tbody variants={staggerParent} initial="hidden" animate="show">
            {(rows ?? []).map((row, index) => {
              const isMe = user?.playerName === row.name
              return [
                <motion.tr
                  key={row.id}
                  variants={staggerChild}
                  onClick={() => setOpenId(openId === row.id ? null : row.id)}
                  className={`cursor-pointer border-b border-line hover:bg-surface ${
                    isMe ? 'bg-accent/5' : ''
                  } ${openId === row.id ? 'bg-surface' : ''}`}
                >
                  <td className="py-2.5 pr-3">
                    <span
                      className={`tnum inline-flex h-6 min-w-6 items-center justify-center rounded-xs px-1.5 text-[0.875rem] ${
                        index < 3 ? 'bg-accent font-semibold text-bg' : 'text-fg-faint'
                      }`}
                    >
                      {index + 1}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-[0.9375rem] text-fg">
                    <span className="flex items-center gap-1.5">
                      <CaretDown
                        size={11}
                        weight="bold"
                        className={`shrink-0 text-fg-faint transition-transform ${
                          openId === row.id ? 'rotate-180' : ''
                        }`}
                      />
                      {row.name}
                      {isMe && <span className="text-[0.8125rem] text-accent">you</span>}
                    </span>
                  </td>
                  <td className="tnum py-2.5 pr-3 text-right text-[0.9375rem] font-medium text-fg">
                    {row.balance.toLocaleString()}
                  </td>
                  <td className="tnum py-2.5 pr-3 text-right text-[0.9375rem]">
                    {row.profit === 0 ? (
                      <span className="text-fg-faint">0</span>
                    ) : (
                      <span className={row.profit > 0 ? 'text-up' : 'text-down'}>
                        {row.profit > 0 ? '+' : ''}
                        {row.profit.toLocaleString()}
                      </span>
                    )}
                  </td>
                  <td className="tnum py-2.5 pr-3 text-right text-[0.9375rem] text-fg-dim">
                    {row.bets}
                  </td>
                  <td className="tnum py-2.5 pr-3 text-right text-[0.9375rem] text-fg-dim">
                    {row.won}
                    {row.settled > 0 && <span className="text-fg-faint">/{row.settled}</span>}
                  </td>
                  <td className="tnum py-2.5 text-right text-[0.9375rem] text-fg-dim">
                    {row.hitRate === null ? (
                      <span className="text-fg-faint" title="Nothing settled yet">
                        --
                      </span>
                    ) : (
                      `${row.hitRate}%`
                    )}
                  </td>
                </motion.tr>,
                openId === row.id ? (
                  <tr key={`${row.id}-detail`}>
                    <td colSpan={7} className="p-0">
                      <BettingPlayerDetail userId={row.id} />
                    </td>
                  </tr>
                ) : null
              ]
            })}
          </motion.tbody>
        </table>
      </div>

      {rows && rows.some(row => row.settled === 0) && (
        <p className="text-[0.8125rem] text-fg-faint">
          A hit rate of -- means nothing that player backed has been settled yet.
        </p>
      )}
    </section>
  )
}

export default BettingLeaderboard
