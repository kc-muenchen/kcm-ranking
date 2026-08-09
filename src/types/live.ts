/** Shapes returned by GET /api/live. See backend/src/services/live-service.js. */

export interface LivePlayer {
  id: string
  /** As the tournament software spells it. */
  name: string
  /** After alias resolution - this is the name ratings and standings are keyed by. */
  canonicalName: string
  mu: number
  sigma: number
  /** False when the player has no stored history, so the prediction is a guess. */
  rated: boolean
}

export interface LiveTeam {
  name: string
  players: LivePlayer[]
}

export interface LiveMatch {
  id: string
  /** `running` once there is any sign it began, `upcoming` otherwise. */
  status: 'running' | 'upcoming'
  groupName: string | null
  roundName: string | null
  roundSequence: number
  startTime: string | null
  score: [number, number] | null
  team1: LiveTeam
  team2: LiveTeam
}

export interface LiveProgress {
  groupName: string | null
  currentRound: string | null
  currentRoundNumber: number | null
  totalRounds: number
  playedMatches: number
  totalMatches: number
}

export interface LiveTournamentMeta {
  id: string
  name: string
  state: string
  date: string
  startTime: string
  numPlayers: number | null
  /** Season points are only scored on monster_dyp, so the projection is gated on it. */
  mode: string | null
}

export interface LivePayload {
  live: boolean
  fetchedAt: string
  /** Present when `live` is false: why nothing is being shown. */
  reason?: string
  tournament?: LiveTournamentMeta
  progress?: LiveProgress
  /** False while the tournament is still in check-in and no round is drawn. */
  hasStarted?: boolean
  matches?: LiveMatch[]
  /** How many of tonight's matches were folded into the ratings. */
  ratedMatchesTonight?: number
  /** The tournament in the stored shape, built from the matches played so far. */
  data?: any
}
