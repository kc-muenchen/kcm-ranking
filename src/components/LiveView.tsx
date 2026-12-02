import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { ArrowClockwise, Broadcast, Hourglass } from '@phosphor-icons/react'
import SeasonImpactTable from './SeasonImpactTable'
import { LiveMatchCard } from './LiveMatchCard'
import { CompactStandings, OutrightList, SidebarSection, TrophyIcon } from './LiveSidebar'
import { useBetting } from '../hooks/useBetting'
import { useOutright } from '../hooks/useOutright'
import { useAuth } from '../hooks/useAuth'
import { Coins } from '@phosphor-icons/react'
import { EmptyState, ErrorState } from './ui/States'
import { useSeasonImpact } from '../hooks/useSeasonImpact'
import { processTournamentPlayers } from '../utils/playerProcessing'
import { riseIn, staggerParent } from '../lib/motion'
import type { LivePayload } from '../types/live'
import type { Tournament } from '../types/tournament'
import type { PlayerRecord } from '../types/components'

/** How many not-yet-started matches to list before it stops being useful. */
const UPCOMING_LIMIT = 6

function useRelativeTime(iso: string | undefined) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5_000)
    return () => clearInterval(timer)
  }, [])

  if (!iso) return null
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (seconds < 10) return 'just now'
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.round(seconds / 60)
  return `${minutes}m ago`
}

/**
 * The tournament happening right now.
 *
 * Everything here is read straight from the tournament software rather than
 * from our database - a tournament in progress is not imported, because partial
 * results would corrupt the ratings every other view is built on.
 */
function LiveView({
  live,
  tournaments,
  error,
  streaming = false,
  onRefresh,
  onPlayerSelect
}: {
  live: LivePayload | null
  tournaments: Tournament[]
  error: string | null
  /** Push updates are connected, so results land in about a second. */
  streaming?: boolean
  onRefresh: () => void
  onPlayerSelect: (playerName: string) => void
}) {
  const updatedAgo = useRelativeTime(live?.fetchedAt)
  const impact = useSeasonImpact(tournaments, live)

  const standings = useMemo<PlayerRecord[]>(
    () => (live?.data ? processTournamentPlayers(live.data) : []),
    [live?.data]
  )

  const { user } = useAuth()
  const canBet = Boolean(user?.playerId)
  const changeKey = `${live?.tournament?.id ?? ''}:${live?.progress?.playedMatches ?? 0}`

  const { markets, balance, placeBet } = useBetting({
    enabled: Boolean(live?.live),
    signedIn: Boolean(user),
    changeKey
  })
  const { market: outright, place: placeOutright, error: outrightError } = useOutright({
    enabled: Boolean(live?.live),
    changeKey
  })
  const [outrightPick, setOutrightPick] = useState<string | null>(null)
  const [outrightStake, setOutrightStake] = useState(25)

  // Markets are keyed by the upstream match id so a card can find its own.
  const marketByMatch = useMemo(
    () => new Map(markets.map(market => [market.externalMatchId, market])),
    [markets]
  )

  const running = live?.matches?.filter(match => match.status === 'running') ?? []
  const upcoming = live?.matches?.filter(match => match.status === 'upcoming') ?? []

  if (!live?.live) {
    return (
      <div className="flex flex-col gap-4">
        {error && <ErrorState title="Could not reach the live feed" detail={error} />}
        {/*
          `live.reason` is a diagnostic for the API response, not copy - it says
          things like "every tournament the token can see is finished". Keep it
          out of the page and off to the console instead.
        */}
        <EmptyState
          icon={<Broadcast size={18} weight="bold" />}
          title="Nothing being played right now"
          hint="Once a tournament starts, a Live tab appears here on its own with the current matches, who is favoured to win them, and the standings as they move."
        />
      </div>
    )
  }

  const progress = live.progress
  const tournament = live.tournament!

  return (
    <motion.div variants={riseIn} initial="hidden" animate="show" className="flex flex-col gap-8">
      <header className="flex flex-col gap-3 border-b border-line pb-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="flex items-center gap-1.5 rounded-xs bg-up/10 px-2 py-1 text-up">
            <span className="breathe h-1.5 w-1.5 rounded-full bg-up" />
            {/* See LiveMatchCard: .eyebrow would override text-up. */}
            <span className="text-[0.8125rem] font-medium tracking-[0.01em] text-up">Live</span>
          </span>
          <h1 className="text-xl font-semibold tracking-tight text-fg">{tournament.name}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg-dim">
          {progress?.currentRound && (
            <span className="tnum">
              {progress.currentRound}
              {progress.totalRounds > 1 && progress.currentRoundNumber
                ? ` of ${progress.totalRounds}`
                : ''}
            </span>
          )}
          {progress?.groupName && (
            <>
              <span className="text-fg-faint">·</span>
              <span>{progress.groupName}</span>
            </>
          )}
          {/* Zeroes during check-in are noise, not information. */}
          {Boolean(tournament.numPlayers) && (
            <>
              <span className="text-fg-faint">·</span>
              <span className="tnum">{tournament.numPlayers} players</span>
            </>
          )}
          {Boolean(progress?.totalMatches) && (
            <>
              <span className="text-fg-faint">·</span>
              <span className="tnum">
                {progress!.playedMatches} of {progress!.totalMatches} matches played
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 text-[0.8125rem] text-fg-faint">
          <button
            type="button"
            onClick={onRefresh}
            className="tactile flex items-center gap-1.5 rounded-xs border border-line px-2 py-1 text-fg-dim hover:border-line-strong hover:text-fg"
          >
            <ArrowClockwise size={12} weight="bold" />
            Refresh
          </button>
          {updatedAgo && (
            <span>
              Updated {updatedAgo}
              {streaming ? ', live as results are entered' : ', and every 20 seconds'}
            </span>
          )}
          {error && <span className="text-warn">· last refresh failed</span>}
          {balance !== null && (
            <span className="ml-auto flex items-center gap-1.5 text-[0.875rem] text-fg-dim">
              <Coins size={14} weight="bold" className="text-accent" />
              <span className="tnum font-medium text-fg">{balance}</span> points
            </span>
          )}
        </div>
      </header>

      {/*
        Between being created and the first round being drawn a tournament has
        no players, rounds or matches. It is on, so the tab belongs here, but
        the sections below would all render empty.
      */}
      {!live.hasStarted ? (
        <EmptyState
          icon={<Hourglass size={18} weight="bold" />}
          title="Waiting for the first round"
          hint={
            tournament.numPlayers
              ? `${tournament.numPlayers} players checked in. Matches and predictions appear here as soon as the draw is made.`
              : 'The tournament has been created but nobody has checked in yet. Matches and predictions appear here as soon as the draw is made.'
          }
        />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-10">
          {/* Left: what is happening, with the price on the same row as the
              odds it prices. These used to be two sections listing the same
              fixtures twice. */}
          <section className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-base font-semibold tracking-tight text-fg">Matches</h2>
              <p className="max-w-[62ch] text-sm leading-relaxed text-fg-dim">
                Win chance comes from each player's TrueSkill rating, including tonight's results.
                {canBet
                  ? ' Tap a team to back it while the market is open.'
                  : user
                    ? ' Link your account to a player to place a bet.'
                    : ' Sign in to place a bet.'}
              </p>
            </div>

            {running.length === 0 && upcoming.length === 0 ? (
              <p className="border-t border-line py-6 text-sm text-fg-dim">
                No matches on the table right now — the next round has not been drawn yet.
              </p>
            ) : (
              <motion.ul variants={staggerParent} initial="hidden" animate="show" className="flex flex-col">
                {[...running, ...upcoming.slice(0, UPCOMING_LIMIT)].map(match => (
                  <LiveMatchCard
                    key={match.id}
                    match={match}
                    market={marketByMatch.get(match.id)}
                    canBet={canBet}
                    onBet={(side, stake) => {
                      const market = marketByMatch.get(match.id)
                      if (!market) return Promise.resolve()
                      return placeBet(market.id, side, stake)
                    }}
                  />
                ))}
              </motion.ul>
            )}

            {upcoming.length > UPCOMING_LIMIT && (
              <p className="text-[0.8125rem] text-fg-faint">
                {upcoming.length - UPCOMING_LIMIT} further matches are drawn but not shown.
              </p>
            )}
          </section>

          {/* Right: the standing questions - who wins the night, and where
              everyone is. Both compact; both expandable. */}
          <div className="flex min-w-0 flex-col gap-8">
            {outright && outright.runners.length > 0 && (
              <SidebarSection
                title="Winner tonight"
                icon={<TrophyIcon />}
                hint={
                  outright.status === 'open'
                    ? `Closes when round ${outright.closesAtRound} starts. Priced by simulating the rest of the night ${outright.simulations.toLocaleString()} times.`
                    : undefined
                }
              >
                <OutrightList
                  runners={outright.runners}
                  status={outright.status}
                  winnerName={outright.winnerName}
                  canBet={canBet && outright.status === 'open'}
                  selectedId={outrightPick}
                  onSelect={setOutrightPick}
                />
                {outrightPick && (
                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    {[10, 25, 50, 100].map(value => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setOutrightStake(value)}
                        className={`tnum tactile rounded-sm border px-2 py-1 text-[0.8125rem] ${
                          outrightStake === value
                            ? 'border-accent bg-accent/10 text-fg'
                            : 'border-line text-fg-dim hover:text-fg'
                        }`}
                      >
                        {value}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => placeOutright(outrightPick, outrightStake).then(() => setOutrightPick(null))}
                      className="tnum tactile rounded-sm bg-accent px-3 py-1.5 text-[0.8125rem] font-medium text-bg"
                    >
                      Bet {outrightStake}
                    </button>
                  </div>
                )}
                {outrightError && <p className="pt-1 text-[0.8125rem] text-down">{outrightError}</p>}
              </SidebarSection>
            )}

            {standings.length > 0 && (
              <SidebarSection title="Standings so far" hint="Position from the matches played tonight.">
                <CompactStandings players={standings} onPlayerSelect={onPlayerSelect} />
              </SidebarSection>
            )}
          </div>

          {/* Full width beneath both columns: this table is nine columns wide. */}
          {impact && impact.rows.length > 0 && (
            <div className="lg:col-span-2">
              <SeasonImpactTable rows={impact.rows} seasonYear={impact.seasonYear} />
            </div>
          )}
        </div>
      )}
    </motion.div>
  )
}

export default LiveView
