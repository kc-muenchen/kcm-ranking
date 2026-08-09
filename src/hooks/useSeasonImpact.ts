import { useEffect, useState } from 'react'
import { processSeasonPlayers } from '../utils/playerProcessing'
import { getSeasonFinal, getSeasonYearForDate } from '../utils/seasonUtils'
import type { Tournament } from '../types/tournament'
import type { LivePayload } from '../types/live'

/** Season points are only scored on this format, so nothing else projects. */
const SCORING_MODE = 'monster_dyp'

export interface SeasonImpactRow {
  name: string
  currentRank: number | null
  projectedRank: number
  rankChange: number
  currentSeasonPoints: number
  projectedSeasonPoints: number
  pointsGained: number
  currentStatus: string | null
  projectedStatus: string | null
  /** True when tonight moves them across the qualification line either way. */
  statusChanged: boolean
}

export interface SeasonImpact {
  seasonYear: string
  rows: SeasonImpactRow[]
  computing: boolean
}

/**
 * What tonight would do to the season table if the tournament ended right now.
 *
 * Deliberately not a forecast. It runs the live standings through the same
 * season pipeline a finished tournament goes through and diffs the result
 * against the table as it stands, so the claim is only ever "as things are",
 * never "as things will end".
 *
 * Recomputed when a result lands rather than on every poll - the numbers cannot
 * move until a match completes.
 */
export function useSeasonImpact(
  tournaments: Tournament[],
  live: LivePayload | null
): SeasonImpact | null {
  const [impact, setImpact] = useState<SeasonImpact | null>(null)

  const isProjectable = Boolean(
    live?.live && live.data && live.tournament && live.tournament.mode === SCORING_MODE
  )
  // Only a completed match can change the standings, so this is the whole of
  // the input that matters. Polling alone must not trigger the work.
  const signature = isProjectable
    ? `${live!.tournament!.id}:${live!.progress?.playedMatches ?? 0}:${tournaments.length}`
    : null

  useEffect(() => {
    if (!signature || !live?.tournament || !live.data) {
      setImpact(null)
      return undefined
    }

    let cancelled = false
    setImpact(previous => (previous ? { ...previous, computing: true } : previous))

    const run = async () => {
      const liveTournament: Tournament = {
        id: live.tournament!.id,
        name: live.tournament!.name,
        date: live.tournament!.startTime || live.tournament!.date,
        fileName: `${live.tournament!.name}.json`,
        isSeasonFinal: false,
        data: live.data
      } as Tournament

      const seasonYear = getSeasonYearForDate(new Date(liveTournament.date))
      const seasonFinal = getSeasonFinal(tournaments, seasonYear)

      // If the importer has already stored tonight, drop the stored copy rather
      // than counting the evening twice.
      const stored = tournaments.filter(tournament => tournament.id !== liveTournament.id)

      const [current, projected] = await Promise.all([
        processSeasonPlayers(stored, seasonYear, seasonFinal),
        processSeasonPlayers([...stored, liveTournament], seasonYear, seasonFinal)
      ])

      if (cancelled) return

      const currentByName = new Map(
        current.players.map((player: any, index: number) => [player.name, { player, rank: index + 1 }])
      )

      // Only people who are actually here tonight.
      const playingTonight = new Set(
        (live.data.qualifying?.[0]?.standings || []).map((standing: any) => standing.name)
      )

      const rows: SeasonImpactRow[] = projected.players
        .map((player: any, index: number) => {
          const before = currentByName.get(player.name)
          const currentRank = before ? before.rank : null
          const currentSeasonPoints = before ? before.player.seasonPoints : 0
          const currentStatus = before ? before.player.finaleStatus ?? null : null

          return {
            name: player.name,
            currentRank,
            projectedRank: index + 1,
            // A player new to the season has no rank to move from.
            rankChange: currentRank === null ? 0 : currentRank - (index + 1),
            currentSeasonPoints,
            projectedSeasonPoints: player.seasonPoints,
            pointsGained: player.seasonPoints - currentSeasonPoints,
            currentStatus,
            projectedStatus: player.finaleStatus ?? null,
            statusChanged: (player.finaleStatus ?? null) !== currentStatus
          }
        })
        .filter((row: SeasonImpactRow) => playingTonight.has(row.name))
        .sort((a: SeasonImpactRow, b: SeasonImpactRow) => {
          // Crossing the qualification line is the thing worth reading first.
          if (a.statusChanged !== b.statusChanged) return a.statusChanged ? -1 : 1
          const byMove = Math.abs(b.rankChange) - Math.abs(a.rankChange)
          if (byMove !== 0) return byMove
          return a.projectedRank - b.projectedRank
        })

      setImpact({ seasonYear, rows, computing: false })
    }

    run().catch(error => {
      console.error('Could not project season impact:', error)
      if (!cancelled) setImpact(null)
    })

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature])

  return impact
}
