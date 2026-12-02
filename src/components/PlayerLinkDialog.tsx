import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { MagnifyingGlass, X } from '@phosphor-icons/react'
import { API_ENDPOINTS, apiFetch } from '../config/api'
import { useAuth } from '../hooks/useAuth'
import { spring } from '../lib/motion'

interface ClaimablePlayer {
  id: string
  name: string
}

/**
 * Links an account to a name in the ranking.
 *
 * Only players nobody has claimed are offered, and the server enforces that
 * too - the list here is a convenience, not the check. Without this link an
 * account has no identity in the ranking, so nothing it does could be
 * attributed to anyone on a leaderboard.
 */
function PlayerLinkDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, claimPlayer } = useAuth()
  const [players, setPlayers] = useState<ClaimablePlayer[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [saving, setSaving] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return

    setLoading(true)
    setFailure(null)
    apiFetch(API_ENDPOINTS.auth.claimablePlayers)
      .then(response => setPlayers(response.data))
      .catch(error =>
        setFailure(error instanceof Error ? error.message : 'Could not load the player list.')
      )
      .finally(() => setLoading(false))
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [open, onClose])

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const list = needle ? players.filter(p => p.name.toLowerCase().includes(needle)) : players
    // The full roster is hundreds of names; showing all of them turns a choice
    // into a scroll. Searching is the intended path.
    return list.slice(0, 40)
  }, [players, query])

  const choose = async (player: ClaimablePlayer) => {
    setSaving(player.id)
    setFailure(null)
    try {
      await claimPlayer(player.id)
      onClose()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Could not link that player.')
    } finally {
      setSaving(null)
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[10vh] backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Link your account to a player"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={spring}
            onClick={event => event.stopPropagation()}
            className="flex max-h-[70vh] w-full max-w-[28rem] flex-col overflow-hidden rounded-lg border border-line-strong bg-surface-2 shadow-[var(--shadow-overlay)]"
          >
            <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
              <div className="flex flex-col gap-0.5">
                <h2 className="text-base font-semibold tracking-tight text-fg">Which player are you?</h2>
                <p className="text-[0.8125rem] leading-relaxed text-fg-dim">
                  {user?.playerName
                    ? `Currently linked to ${user.playerName}.`
                    : 'This ties your account to your results in the ranking.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="tactile rounded-sm p-1 text-fg-faint hover:bg-surface-3 hover:text-fg"
              >
                <X size={15} weight="bold" />
              </button>
            </div>

            <div className="border-b border-line px-4 py-2.5">
              <div className="flex items-center gap-2 rounded-sm border border-line bg-bg px-2.5 py-1.5 focus-within:border-accent">
                <MagnifyingGlass size={14} weight="bold" className="shrink-0 text-fg-faint" />
                <input
                  autoFocus
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  placeholder="Find your name"
                  className="w-full bg-transparent text-[0.9375rem] text-fg outline-none placeholder:text-fg-faint"
                />
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              {failure && <p className="px-4 py-3 text-[0.875rem] text-down">{failure}</p>}

              {loading ? (
                <p className="px-4 py-6 text-[0.875rem] text-fg-dim">Loading players…</p>
              ) : matches.length === 0 ? (
                <p className="px-4 py-6 text-[0.875rem] leading-relaxed text-fg-dim">
                  {query
                    ? `Nobody unclaimed matches “${query}”. If someone has already linked your name, ask them to unlink it.`
                    : 'No players available to link.'}
                </p>
              ) : (
                <ul>
                  {matches.map(player => (
                    <li key={player.id}>
                      <button
                        type="button"
                        disabled={saving !== null}
                        onClick={() => choose(player)}
                        className="tactile flex w-full items-center justify-between gap-3 border-b border-line px-4 py-2.5 text-left text-[0.9375rem] text-fg-dim hover:bg-surface-3 hover:text-fg disabled:opacity-50"
                      >
                        <span className="truncate">{player.name.trim()}</span>
                        {saving === player.id && (
                          <span className="shrink-0 text-[0.8125rem] text-fg-faint">Linking…</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export default PlayerLinkDialog
