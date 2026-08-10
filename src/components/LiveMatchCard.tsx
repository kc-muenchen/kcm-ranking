import { memo, useState } from 'react'
import { motion } from 'framer-motion'
import { Lock, Question } from '@phosphor-icons/react'
import { calculateWinProbability } from '../utils/trueskill'
import { spring, staggerChild } from '../lib/motion'
import type { LiveMatch, LiveTeam } from '../types/live'
import type { Market } from '../hooks/useBetting'

const STAKES = [10, 25, 50, 100]

/**
 * A prediction built on someone with no history is a coin flip dressed up as a
 * number, so it gets marked rather than presented at face value.
 */
function unratedPlayers(match: LiveMatch) {
  return [...match.team1.players, ...match.team2.players].filter(player => !player.rated)
}

/**
 * One side of a match: who, how likely they are to win, the price, the score.
 *
 * Everything about a side sits on that side's own row. A shared "52% · 48%"
 * line has to be read left-to-right and mapped back onto the names, and it put
 * the accent on the underdog whenever the second team was favoured.
 */
function TeamLine({
  team,
  percent,
  odds,
  score,
  isFavourite,
  isLeading,
  showScore,
  backed,
  selected,
  onSelect
}: {
  team: LiveTeam
  percent: number
  odds?: number
  score: number | null
  isFavourite: boolean
  isLeading: boolean
  showScore: boolean
  backed: boolean
  selected: boolean
  onSelect?: () => void
}) {
  const names = team.players.map((player, index) => (
    <span key={player.id}>
      {index > 0 && <span className="text-fg-faint"> / </span>}
      {player.name}
    </span>
  ))

  const body = (
    <>
      <span
        className={`min-w-0 flex-1 truncate text-[0.9375rem] leading-snug ${
          isFavourite ? 'font-medium text-fg' : 'text-fg-dim'
        }`}
      >
        {names}
      </span>

      <span
        className={`tnum shrink-0 text-[0.875rem] ${
          isFavourite ? 'font-medium text-fg-dim' : 'text-fg-faint'
        }`}
      >
        {percent}%
      </span>

      {odds !== undefined && (
        <span className="tnum w-12 shrink-0 text-right text-[0.875rem] font-medium text-accent">
          {odds}x
        </span>
      )}

      {showScore && (
        <span
          className={`tnum w-5 shrink-0 text-right text-lg font-semibold leading-none ${
            score === null ? 'text-fg-faint' : isLeading ? 'text-fg' : 'text-fg-faint'
          }`}
        >
          {score ?? '–'}
        </span>
      )}
    </>
  )

  // Only a bettable side is a control. Making every row a button would promise
  // an interaction that mostly is not there.
  if (!onSelect) {
    return <div className="flex items-baseline gap-3 px-2 py-1">{body}</div>
  }

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`tactile flex items-baseline gap-3 rounded-sm border px-2 py-1 text-left ${
        backed
          ? 'border-accent bg-accent/10'
          : selected
            ? 'border-accent bg-accent/5'
            : 'border-transparent hover:border-line'
      }`}
    >
      {body}
    </button>
  )
}

/**
 * One live or upcoming match: score, win probability, and - while the market is
 * open - the price and a stake control on the same row.
 *
 * Betting used to live in its own section listing the same fixtures again, so
 * the same match appeared twice with two different numbers for the same thing.
 */
export const LiveMatchCard = memo(function LiveMatchCard({
  match,
  market,
  canBet = false,
  onBet
}: {
  match: LiveMatch
  market?: Market
  canBet?: boolean
  onBet?: (side: 1 | 2, stake: number) => Promise<void>
}) {
  const [side, setSide] = useState<1 | 2 | null>(null)
  const [stake, setStake] = useState(25)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const { team1WinProb } = calculateWinProbability(match.team1.players, match.team2.players)
  const team1Percent = Math.round(team1WinProb * 100)
  const team2Percent = 100 - team1Percent
  const unrated = unratedPlayers(match)

  const score = match.score
  const bet = market?.myBet ?? null
  const isOpen = market?.status === 'open'
  const bettable = Boolean(market) && isOpen && canBet && !bet

  const submit = async () => {
    if (!side || !onBet) return
    setBusy(true)
    setFailure(null)
    try {
      await onBet(side, stake)
      setSide(null)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Could not place that bet.')
    } finally {
      setBusy(false)
    }
  }

  const selectHandler = (which: 1 | 2) =>
    bettable ? () => setSide(side === which ? null : which) : undefined

  return (
    <motion.li
      variants={staggerChild}
      layout
      className="flex flex-col gap-2 border-b border-line py-3.5 last:border-b-0"
    >
      <div className="flex flex-wrap items-center gap-2">
        {match.status === 'running' ? (
          <>
            <span className="breathe h-1.5 w-1.5 shrink-0 rounded-full bg-up" />
            {/* Not .eyebrow: that utility pins its own colour and is declared
                after Tailwind's, so it would win over any text-* class here. */}
            <span className="text-[0.8125rem] font-medium tracking-[0.01em] text-up">Playing now</span>
          </>
        ) : (
          <span className="eyebrow">Up next</span>
        )}
        {match.roundName && <span className="eyebrow text-fg-faint">· {match.roundName}</span>}
        {market && !isOpen && (
          <span className="flex items-center gap-1 text-[0.8125rem] text-fg-faint">
            <Lock size={11} weight="bold" />
            betting closed
          </span>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <TeamLine
          team={match.team1}
          percent={team1Percent}
          odds={market?.odds.team1}
          score={score ? score[0] : null}
          isFavourite={team1Percent >= 50}
          isLeading={Boolean(score && score[0] > score[1])}
          showScore={Boolean(score)}
          backed={bet?.side === 1}
          selected={side === 1}
          onSelect={selectHandler(1)}
        />
        <TeamLine
          team={match.team2}
          percent={team2Percent}
          odds={market?.odds.team2}
          score={score ? score[1] : null}
          isFavourite={team2Percent > 50}
          isLeading={Boolean(score && score[1] > score[0])}
          showScore={Boolean(score)}
          backed={bet?.side === 2}
          selected={side === 2}
          onSelect={selectHandler(2)}
        />
      </div>

      <div className="flex items-center gap-3">
        {/* Single split bar rather than two: the quantity is one number, and a
            split reads as a contest at a glance. */}
        <div className="flex h-1.5 flex-1 overflow-hidden rounded-xs bg-surface-2">
          <motion.div
            className="bg-accent"
            initial={false}
            animate={{ width: `${team1Percent}%` }}
            transition={spring}
          />
          <div className="flex-1 bg-line-strong" />
        </div>

        {unrated.length > 0 && (
          <span
            className="flex shrink-0 items-center gap-1 text-[0.8125rem] text-warn"
            title={`No rating yet for ${unrated
              .map(player => player.name)
              .join(', ')} - this prediction assumes an average player.`}
          >
            <Question size={13} weight="bold" />
            rough
          </span>
        )}
      </div>

      {bet && (
        <p className="tnum text-[0.8125rem] text-fg-dim">
          You staked <span className="text-fg">{bet.stake}</span> at {bet.odds}x
          {bet.status === 'open' && <> — returns {bet.potentialReturn}</>}
          {bet.status === 'won' && <span className="text-up"> — won {bet.payout}</span>}
          {bet.status === 'lost' && <span className="text-down"> — lost</span>}
          {bet.status === 'void' && <span className="text-fg-faint"> — refunded</span>}
        </p>
      )}

      {side && bettable && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1">
            {STAKES.map(value => (
              <button
                key={value}
                type="button"
                onClick={() => setStake(value)}
                className={`tnum tactile rounded-sm border px-2 py-1 text-[0.8125rem] ${
                  stake === value
                    ? 'border-accent bg-accent/10 text-fg'
                    : 'border-line text-fg-dim hover:text-fg'
                }`}
              >
                {value}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={submit}
            className="tnum tactile rounded-sm bg-accent px-3 py-1.5 text-[0.8125rem] font-medium text-bg disabled:opacity-60"
          >
            {busy
              ? 'Placing…'
              : `Bet ${stake} to win ${Math.floor(
                  stake * (side === 1 ? market!.odds.team1 : market!.odds.team2)
                )}`}
          </button>
        </div>
      )}

      {failure && <p className="text-[0.8125rem] text-down">{failure}</p>}
    </motion.li>
  )
})
