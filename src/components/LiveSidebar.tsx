import { useState } from 'react'
import { Trophy } from '@phosphor-icons/react'
import type { PlayerRecord } from '../types/components'

/** How much of a long list to show before asking. */
const PREVIEW = 8

export interface OutrightRunner {
  id: string
  playerName: string
  probability: number
  odds: number
  myBet: { stake: number; odds: number; potentialReturn: number; status: string; payout: number } | null
}

/**
 * The outright field, sized for a sidebar.
 *
 * Sixteen priced runners is a scroll of its own, so only the front of the
 * market is shown until asked - the tail is mostly 40x longshots that nobody is
 * scanning for.
 */
export function OutrightList({
  runners,
  status,
  winnerName,
  canBet,
  selectedId,
  onSelect
}: {
  runners: OutrightRunner[]
  status: string
  winnerName: string | null
  canBet: boolean
  selectedId: string | null
  onSelect: (id: string | null) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const shown = expanded ? runners : runners.slice(0, PREVIEW)

  return (
    <div className="flex flex-col">
      {shown.map(runner => {
        const backed = Boolean(runner.myBet)
        const won = winnerName === runner.playerName

        return (
          <button
            key={runner.id}
            type="button"
            disabled={!canBet || backed}
            onClick={() => onSelect(selectedId === runner.id ? null : runner.id)}
            className={`tactile flex items-baseline justify-between gap-2 border-b border-line px-2 py-1.5 text-left last:border-b-0 disabled:cursor-default ${
              backed
                ? 'bg-accent/10'
                : selectedId === runner.id
                  ? 'bg-accent/5'
                  : 'enabled:hover:bg-surface'
            }`}
          >
            <span className="min-w-0 flex-1 truncate text-[0.9375rem] text-fg-dim">
              {runner.playerName}
              {won && <span className="ml-2 text-up">won</span>}
            </span>
            <span className="tnum shrink-0 text-[0.8125rem] text-fg-faint">
              {Math.round(runner.probability * 100)}%
            </span>
            <span className="tnum w-14 shrink-0 text-right text-[0.875rem] font-medium text-accent">
              {runner.odds}x
            </span>
          </button>
        )
      })}

      {runners.length > PREVIEW && (
        <button
          type="button"
          onClick={() => setExpanded(value => !value)}
          className="tactile pt-2 text-left text-[0.8125rem] text-fg-dim hover:text-fg"
        >
          {expanded ? 'Show fewer' : `Show all ${runners.length}`}
        </button>
      )}

      {status !== 'open' && (
        <p className="pt-2 text-[0.8125rem] text-fg-faint">
          {status === 'settled'
            ? `Won by ${winnerName}.`
            : status === 'void'
              ? 'Stakes were returned.'
              : 'Betting has closed.'}
        </p>
      )}
    </div>
  )
}

/**
 * Standings, sized for a sidebar: position, name, points, record.
 *
 * The full table with Buchholz and Sonneborn-Berger is nine columns wide and
 * cannot live in a column this narrow - and mid-tournament those tie-breakers
 * are detail nobody is watching. It is still a click away below.
 */
export function CompactStandings({
  players,
  onPlayerSelect
}: {
  players: PlayerRecord[]
  onPlayerSelect: (name: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const shown = expanded ? players : players.slice(0, 10)

  return (
    <div className="flex flex-col">
      {shown.map((player, index) => {
        const place = (player as any).qualifyingPlace ?? index + 1
        return (
          <button
            key={player.name}
            type="button"
            onClick={() => onPlayerSelect(player.name)}
            className="tactile flex items-baseline gap-3 border-b border-line px-2 py-1.5 text-left last:border-b-0 hover:bg-surface"
          >
            <span
              className={`tnum w-5 shrink-0 text-[0.8125rem] ${
                place <= 3 ? 'font-semibold text-accent' : 'text-fg-faint'
              }`}
            >
              {place}
            </span>
            <span className="min-w-0 flex-1 truncate text-[0.9375rem] text-fg-dim">{player.name}</span>
            <span className="tnum shrink-0 text-[0.8125rem] text-fg-faint">
              {player.won}-{player.lost}
            </span>
            <span className="tnum w-8 shrink-0 text-right text-[0.9375rem] font-medium text-fg">
              {player.points}
            </span>
          </button>
        )
      })}

      {players.length > 10 && (
        <button
          type="button"
          onClick={() => setExpanded(value => !value)}
          className="tactile pt-2 text-left text-[0.8125rem] text-fg-dim hover:text-fg"
        >
          {expanded ? 'Show top 10' : `Show all ${players.length}`}
        </button>
      )}
    </div>
  )
}

export const SidebarSection = ({
  title,
  hint,
  icon,
  children
}: {
  title: string
  hint?: string
  icon?: React.ReactNode
  children: React.ReactNode
}) => (
  <section className="flex flex-col gap-2">
    <div className="flex flex-col gap-0.5">
      <h2 className="flex items-center gap-1.5 text-[0.9375rem] font-semibold tracking-tight text-fg">
        {icon}
        {title}
      </h2>
      {hint && <p className="text-[0.8125rem] leading-relaxed text-fg-dim">{hint}</p>}
    </div>
    {children}
  </section>
)

export const TrophyIcon = () => <Trophy size={14} weight="bold" className="text-accent" />
