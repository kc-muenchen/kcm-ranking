import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { CaretDown, EnvelopeSimple, SignOut, UserCircle, Warning } from '@phosphor-icons/react'
import { useAuth } from '../hooks/useAuth'
import { springSnappy } from '../lib/motion'

/**
 * Sign in, sign out, and who you are.
 *
 * Signing in is a single field because there is no password to choose: the
 * account is created on first request, so a separate sign-up would only be a
 * second way to get it wrong.
 */
function AccountMenu({ onManagePlayer }: { onManagePlayer: () => void }) {
  const { user, loading, mailConfigured, requestLink, signOut } = useAuth()
  const [isOpen, setIsOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  const [failure, setFailure] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!isOpen) return undefined

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false)
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [isOpen])

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!email.trim()) return

    setStatus('sending')
    setFailure(null)
    try {
      await requestLink(email.trim())
      setStatus('sent')
    } catch (error) {
      setStatus('failed')
      setFailure(error instanceof Error ? error.message : 'Could not send the link.')
    }
  }

  if (loading) {
    return <div className="h-8 w-20 rounded-sm" aria-hidden="true" />
  }

  const label = user ? user.playerName || user.email : 'Sign in'

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setIsOpen(open => !open)}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        className="tactile flex max-w-[12rem] items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1.5 text-[0.875rem] font-medium text-fg-dim hover:border-line-strong hover:text-fg"
      >
        <UserCircle size={15} weight="bold" className="shrink-0" />
        <span className="truncate">{label}</span>
        <motion.span animate={{ rotate: isOpen ? 180 : 0 }} transition={springSnappy} className="flex">
          <CaretDown size={11} weight="bold" />
        </motion.span>
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={springSnappy}
            className="absolute right-0 z-30 mt-1.5 w-[19rem] origin-top-right overflow-hidden rounded-md border border-line-strong bg-surface-2 p-3 shadow-[var(--shadow-overlay)]"
          >
            {user ? (
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-0.5">
                  <p className="text-[0.9375rem] font-medium text-fg">
                    {user.playerName ?? 'Account not linked'}
                  </p>
                  <p className="truncate text-[0.8125rem] text-fg-faint">{user.email}</p>
                </div>

                {!user.playerName && (
                  <p className="text-[0.8125rem] leading-relaxed text-fg-dim">
                    Link your account to your name in the ranking to take part.
                  </p>
                )}

                <div className="flex flex-col gap-1 border-t border-line pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false)
                      onManagePlayer()
                    }}
                    className="tactile rounded-sm px-2 py-1.5 text-left text-[0.875rem] text-fg-dim hover:bg-surface-3 hover:text-fg"
                  >
                    {user.playerName ? 'Change linked player' : 'Link a player'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      signOut()
                      setIsOpen(false)
                    }}
                    className="tactile flex items-center gap-2 rounded-sm px-2 py-1.5 text-left text-[0.875rem] text-fg-dim hover:bg-surface-3 hover:text-fg"
                  >
                    <SignOut size={14} weight="bold" />
                    Sign out
                  </button>
                </div>
              </div>
            ) : status === 'sent' ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <EnvelopeSimple size={16} weight="bold" className="text-up" />
                  <p className="text-[0.9375rem] font-medium text-fg">Check your inbox</p>
                </div>
                <p className="text-[0.8125rem] leading-relaxed text-fg-dim">
                  If <span className="text-fg">{email.trim()}</span> can receive mail, a sign-in link
                  is on its way. It works once and expires in 20 minutes.
                </p>
                {!mailConfigured && (
                  <p className="flex items-start gap-1.5 rounded-sm bg-warn/10 px-2 py-1.5 text-[0.8125rem] leading-relaxed text-warn">
                    <Warning size={14} weight="bold" className="mt-0.5 shrink-0" />
                    This server has no mail configuration, so the link was written to the server log
                    instead of sent.
                  </p>
                )}
              </div>
            ) : (
              <form className="flex flex-col gap-2" onSubmit={submit}>
                <label htmlFor="signin-email" className="text-[0.875rem] font-medium text-fg">
                  Sign in
                </label>
                <p className="text-[0.8125rem] leading-relaxed text-fg-dim">
                  We send a link — no password to remember.
                </p>
                <input
                  id="signin-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={event => setEmail(event.target.value)}
                  placeholder="you@example.com"
                  className="rounded-sm border border-line bg-bg px-2.5 py-2 text-[0.9375rem] text-fg outline-none placeholder:text-fg-faint focus:border-accent"
                />
                {failure && <p className="text-[0.8125rem] text-down">{failure}</p>}
                <button
                  type="submit"
                  disabled={status === 'sending'}
                  className="tactile rounded-sm bg-accent px-3 py-2 text-[0.875rem] font-medium text-bg disabled:opacity-60"
                >
                  {status === 'sending' ? 'Sending…' : 'Send me a link'}
                </button>
              </form>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export default AccountMenu
