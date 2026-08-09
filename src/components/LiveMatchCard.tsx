import { memo } from 'react'
import { motion } from 'framer-motion'
import { Question } from '@phosphor-icons/react'
import { calculateWinProbability } from '../utils/trueskill'
import { spring, staggerChild } from '../lib/motion'
import type { LiveMatch, LiveTeam } from '../types/live'

/**
 * A prediction built on someone with no history is a coin flip dressed up as a
 * number, so it gets marked rather than presented at face value.
 */
function unratedPlayers(match: LiveMatch) {
  return [...match.team1.players, ...match.team2.players].filter(player => !player.rated)
}

/**
 * One side of a match: who, how likely they are to win, and the score.
 *
 * The percentage sits on the team's own row rather than in a shared line
 * below. A single "83% · 17%" line has to be read left-to-right and mapped back
 * onto the two names, and colouring one of them made the accent land on the
 * underdog whenever the second team was favoured.
 */
function TeamLine({
  team,
  percent,
  score,
  isFavourite,
  isLeading,
  showScore
}: {
  team: LiveTeam
  percent: number
  score: number | null
  isFavourite: boolean
  isLeading: boolean
  showScore: boolean
}) {
  return (
    <div className="flex items-baseline gap-3">
      <p
        className={`min-w-0 flex-1 text-[0.9375rem] leading-snug ${
          isFavourite ? 'font-medium text-fg' : 'text-fg-dim'
        }`}
      >
        {team.players.map((player, index) => (
          <span key={player.id}>
            {index > 0 && <span className="text-fg-faint"> / </span>}
            {player.name}
          </span>
        ))}
      </p>

      <span
        className={`tnum shrink-0 text-[0.875rem] ${
          isFavourite ? 'font-medium text-fg-dim' : 'text-fg-faint'
        }`}
      >
        {percent}%
      </span>

      {showScore && (
        <span
          className={`tnum w-5 shrink-0 text-right text-lg font-semibold leading-none ${
            score === null ? 'text-fg-faint' : isLeading ? 'text-fg' : 'text-fg-faint'
          }`}
        >
          {score ?? '–'}
        </span>
      )}
    </div>
  )
}

/**
 * One live or upcoming match, with the TrueSkill win probability for each side.
 *
 * Memoised because the parent re-renders on every poll while most matches have
 * not changed at all.
 */
export const LiveMatchCard = memo(function LiveMatchCard({ match }: { match: LiveMatch }) {
  const { team1WinProb } = calculateWinProbability(match.team1.players, match.team2.players)

  const team1Percent = Math.round(team1WinProb * 100)
  const team2Percent = 100 - team1Percent
  const unrated = unratedPlayers(match)

  const score = match.score
  const team1Leading = Boolean(score && score[0] > score[1])
  const team2Leading = Boolean(score && score[1] > score[0])

  return (
    <motion.li
      variants={staggerChild}
      layout
      className="flex flex-col gap-3 border-b border-line py-4 last:border-b-0"
    >
      <div className="flex items-center gap-2">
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
      </div>

      <div className="flex flex-col gap-1.5">
        <TeamLine
          team={match.team1}
          percent={team1Percent}
          score={score ? score[0] : null}
          isFavourite={team1Percent >= 50}
          isLeading={team1Leading}
          showScore={Boolean(score)}
        />
        <TeamLine
          team={match.team2}
          percent={team2Percent}
          score={score ? score[1] : null}
          isFavourite={team2Percent > 50}
          isLeading={team2Leading}
          showScore={Boolean(score)}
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
    </motion.li>
  )
})
