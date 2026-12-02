import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { CaretDown } from '@phosphor-icons/react'
import { API_ENDPOINTS, apiFetch } from '../config/api'

interface Bet {
  id: string
  kind: 'match' | 'outright'
  pick: string
  against: string | null
  context: string | null
  tournamentName: string | null
  stake: number
  odds: number
  potentialReturn: number
  status: 'open' | 'won' | 'lost' | 'void'
  payout: number
  result: string | null
}

interface Detail {
  name: string
  stats: {
    bets: number
    open: number
    settled: number
    won: number
    hitRate: number | null
    staked: number
    returned: number
    roi: number | null
    averageOdds: number | null
    biggestWin: number
    favourites: { bets: number; hitRate: number | null }
    underdogs: { bets: number; hitRate: number | null }
  }
}

const Metric = ({ label, value, tone }: { label: string; value: string; tone?: string }) => (
  <div className="flex flex-col gap-0.5">
    <dt className="eyebrow">{label}</dt>
    <dd className={`tnum text-[0.9375rem] font-medium ${tone ?? 'text-fg'}`}>{value}</dd>
  </div>
)

const STATUS_TONE: Record<string, string> = {
  won: 'text-up',
  lost: 'text-down',
  void: 'text-fg-faint',
  open: 'text-fg-dim'
}

/**
 * One player's betting record, opened from the standings.
 *
 * The derived figures are chosen to say something the balance cannot. Average
 * odds separates someone grinding favourites from someone hunting longshots,
 * and the favourite/underdog split shows whether they are actually good at the
 * thing they are doing - two players can hold the same points and be playing
 * completely different games.
 */
function BettingPlayerDetail({ userId }: { userId: string }) {
  const [detail, setDetail] = useState<Detail | null>(null)
  const [error, setError] = useState<string | null>(null)

  // The bet list is the expensive half - it joins both market tables for the
  // fixture names - so it is not fetched until somebody actually asks for it.
  const [bets, setBets] = useState<Bet[] | null>(null)
  const [showBets, setShowBets] = useState(false)
  const [loadingBets, setLoadingBets] = useState(false)

  useEffect(() => {
    apiFetch(API_ENDPOINTS.bets.player(userId))
      .then(response => setDetail(response.data))
      .catch(caught =>
        setError(caught instanceof Error ? caught.message : 'Could not load that record.')
      )
  }, [userId])

  const toggleBets = () => {
    if (showBets) {
      setShowBets(false)
      return
    }
    setShowBets(true)
    // Fetched once and kept - reopening the same list should not ask again.
    if (bets || loadingBets) return
    setLoadingBets(true)
    apiFetch(API_ENDPOINTS.bets.playerBets(userId))
      .then(response => setBets(response.data))
      .catch(() => setBets([]))
      .finally(() => setLoadingBets(false))
  }

  if (error) return <p className="px-3 py-3 text-[0.875rem] text-down">{error}</p>
  if (!detail) return <p className="px-3 py-3 text-[0.875rem] text-fg-dim">Loading…</p>

  const { stats } = detail
  const pct = (value: number | null) => (value === null ? '--' : `${value}%`)

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="flex flex-col gap-4 border-l-2 border-accent-dim bg-surface px-4 py-4"
    >
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4 lg:grid-cols-6">
        <Metric label="Staked" value={stats.staked.toLocaleString()} />
        <Metric label="Returned" value={stats.returned.toLocaleString()} />
        <Metric
          label="Return on stake"
          value={pct(stats.roi)}
          tone={stats.roi === null ? 'text-fg-faint' : stats.roi >= 0 ? 'text-up' : 'text-down'}
        />
        <Metric label="Average odds" value={stats.averageOdds ? `${stats.averageOdds}x` : '--'} />
        <Metric
          label="On favourites"
          value={stats.favourites.bets ? `${pct(stats.favourites.hitRate)} of ${stats.favourites.bets}` : '--'}
        />
        <Metric
          label="On underdogs"
          value={stats.underdogs.bets ? `${pct(stats.underdogs.hitRate)} of ${stats.underdogs.bets}` : '--'}
        />
      </dl>

      <p className="max-w-[70ch] text-[0.8125rem] leading-relaxed text-fg-faint">
        Return on stake counts settled bets only — an open stake has not had the chance to come
        back yet. Odds under 2x are picks the market made favourite.
      </p>

      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={toggleBets}
          aria-expanded={showBets}
          className="tactile flex w-fit items-center gap-1.5 text-[0.875rem] font-medium text-fg-dim hover:text-fg"
        >
          <CaretDown
            size={11}
            weight="bold"
            className={`shrink-0 transition-transform ${showBets ? 'rotate-180' : ''}`}
          />
          {showBets ? 'Hide bets' : `Show ${stats.bets} ${stats.bets === 1 ? 'bet' : 'bets'}`}
        </button>

        {showBets &&
          (loadingBets ? (
            <p className="text-[0.875rem] text-fg-dim">Loading bets…</p>
          ) : (
            <ul className="flex flex-col">
              {(bets ?? []).map(bet => (
                <li
                  key={bet.id}
                  className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line py-2 last:border-b-0"
                >
                  <span className="eyebrow w-20 shrink-0">
                    {bet.kind === 'outright' ? 'Outright' : bet.context ?? 'Match'}
                  </span>
                  <span className="min-w-0 flex-1 text-[0.9375rem] text-fg">
                    {bet.pick}
                    {bet.against && <span className="text-fg-faint"> v {bet.against}</span>}
                  </span>
                  <span className="tnum shrink-0 text-[0.875rem] text-fg-dim">
                    {bet.stake} at {bet.odds}x
                  </span>
                  <span
                    className={`tnum w-24 shrink-0 text-right text-[0.875rem] ${STATUS_TONE[bet.status]}`}
                  >
                    {bet.status === 'won'
                      ? `+${bet.payout}`
                      : bet.status === 'lost'
                        ? `−${bet.stake}`
                        : bet.status === 'void'
                          ? 'refunded'
                          : `to win ${bet.potentialReturn}`}
                  </span>
                  {bet.result && (
                    <span className="tnum w-16 shrink-0 text-right text-[0.8125rem] text-fg-faint">
                      {bet.result}
                    </span>
                  )}
                </li>
              ))}
              {bets?.length === 0 && (
                <li className="py-2 text-[0.875rem] text-fg-dim">Nothing staked yet.</li>
              )}
            </ul>
          ))}
      </div>

    </motion.div>
  )
}

export default BettingPlayerDetail
