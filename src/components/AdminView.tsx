import { useCallback, useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { ShieldCheck } from '@phosphor-icons/react'
import { API_ENDPOINTS, apiFetch } from '../config/api'
import { useAuth } from '../hooks/useAuth'
import { ErrorState } from './ui/States'
import { staggerChild, staggerParent } from '../lib/motion'

interface AdminUser {
  id: string
  email: string
  displayName: string | null
  isAdmin: boolean
  isBootstrapAdmin: boolean
  balance: number
  bets: number
  player: { id: string; name: string } | null
  lastSeenAt: string | null
}

interface Grant {
  id: string
  createdAt: string
  amount: number
  balanceAfter: number
  note: string | null
  to: string
}

const AMOUNTS = [100, 500, 1000]

function AdminView() {
  const { user } = useAuth()
  const [users, setUsers] = useState<AdminUser[]>([])
  const [grants, setGrants] = useState<Grant[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [amounts, setAmounts] = useState<Record<string, number>>({})

  const load = useCallback(async () => {
    try {
      const response = await apiFetch(API_ENDPOINTS.admin.users)
      setUsers(response.data.users)
      setGrants(response.data.grants)
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load accounts.')
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const act = async (id: string, run: () => Promise<unknown>) => {
    setBusy(id)
    setError(null)
    try {
      await run()
      await load()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'That did not work.')
    } finally {
      setBusy(null)
    }
  }

  const toggleAdmin = (target: AdminUser) =>
    act(target.id, () =>
      apiFetch(API_ENDPOINTS.admin.setAdmin(target.id), {
        method: 'POST',
        body: JSON.stringify({ isAdmin: !target.isAdmin })
      })
    )

  const grant = (target: AdminUser, amount: number) =>
    act(target.id, () =>
      apiFetch(API_ENDPOINTS.admin.credits(target.id), {
        method: 'POST',
        body: JSON.stringify({ amount })
      })
    )

  if (!user?.isAdmin) {
    return <ErrorState title="Not available" detail="This area is for administrators." />
  }

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-fg">
            <ShieldCheck size={18} weight="bold" className="text-accent" />
            Accounts
          </h2>
          <p className="max-w-[70ch] text-[0.9375rem] leading-relaxed text-fg-dim">
            {users.length} registered. Adding points writes a ledger entry naming you, so every
            balance can be explained afterwards.
          </p>
        </div>

        {error && <p className="text-[0.875rem] text-down">{error}</p>}

        <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
          <table className="w-full min-w-[46rem] border-collapse">
            <thead>
              <tr className="border-b border-line-strong">
                <th className="colhead py-2 pr-3 text-left">Account</th>
                <th className="colhead py-2 pr-3 text-left">Player</th>
                <th className="colhead py-2 pr-3 text-right">Points</th>
                <th className="colhead py-2 pr-3 text-right">Bets</th>
                <th className="colhead py-2 pr-3 text-left">Admin</th>
                <th className="colhead py-2 text-left">Add points</th>
              </tr>
            </thead>
            <motion.tbody variants={staggerParent} initial="hidden" animate="show">
              {users.map(row => (
                <motion.tr key={row.id} variants={staggerChild} className="border-b border-line">
                  <td className="py-2.5 pr-3 text-[0.9375rem] text-fg">{row.email}</td>
                  <td className="py-2.5 pr-3 text-[0.9375rem] text-fg-dim">
                    {row.player?.name ?? <span className="text-fg-faint">not linked</span>}
                  </td>
                  <td className="tnum py-2.5 pr-3 text-right text-[0.9375rem] font-medium text-fg">
                    {row.balance.toLocaleString()}
                  </td>
                  <td className="tnum py-2.5 pr-3 text-right text-[0.9375rem] text-fg-dim">
                    {row.bets}
                  </td>
                  <td className="py-2.5 pr-3">
                    <button
                      type="button"
                      disabled={busy === row.id || row.isBootstrapAdmin || row.id === user.id}
                      onClick={() => toggleAdmin(row)}
                      title={
                        row.isBootstrapAdmin
                          ? 'Admin through ADMIN_EMAILS on the server — change it there'
                          : row.id === user.id
                            ? 'You cannot change your own admin rights'
                            : undefined
                      }
                      className={`tactile rounded-sm border px-2 py-1 text-[0.8125rem] disabled:opacity-50 ${
                        row.isAdmin
                          ? 'border-accent bg-accent/10 text-accent'
                          : 'border-line text-fg-dim hover:text-fg'
                      }`}
                    >
                      {row.isAdmin ? (row.isBootstrapAdmin ? 'Admin (config)' : 'Admin') : 'Make admin'}
                    </button>
                  </td>
                  <td className="py-2.5">
                    <div className="flex items-center gap-1">
                      {AMOUNTS.map(value => (
                        <button
                          key={value}
                          type="button"
                          disabled={busy === row.id}
                          onClick={() => grant(row, value)}
                          className="tnum tactile rounded-sm border border-line px-2 py-1 text-[0.8125rem] text-fg-dim hover:border-accent hover:text-fg disabled:opacity-50"
                        >
                          +{value}
                        </button>
                      ))}
                      <input
                        type="number"
                        value={amounts[row.id] ?? ''}
                        onChange={event =>
                          setAmounts(current => ({ ...current, [row.id]: Number(event.target.value) }))
                        }
                        placeholder="…"
                        className="tnum w-20 rounded-sm border border-line bg-bg px-2 py-1 text-[0.8125rem] text-fg outline-none focus:border-accent"
                      />
                      <button
                        type="button"
                        disabled={busy === row.id || !amounts[row.id]}
                        onClick={() => grant(row, amounts[row.id])}
                        className="tactile rounded-sm bg-accent px-2 py-1 text-[0.8125rem] font-medium text-bg disabled:opacity-40"
                      >
                        Add
                      </button>
                    </div>
                  </td>
                </motion.tr>
              ))}
            </motion.tbody>
          </table>
        </div>

        <p className="text-[0.8125rem] leading-relaxed text-fg-faint">
          A negative amount removes points. Nobody can be taken below zero, and your own admin
          rights cannot be removed here — that would lock everyone out if you were the only admin.
        </p>
      </section>

      {grants.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-base font-semibold tracking-tight text-fg">Recent adjustments</h2>
          <ul className="flex flex-col">
            {grants.map(entry => (
              <li
                key={entry.id}
                className="flex flex-wrap items-baseline gap-x-3 border-b border-line py-2 last:border-b-0"
              >
                <span className="min-w-0 flex-1 text-[0.9375rem] text-fg">{entry.to}</span>
                <span
                  className={`tnum shrink-0 text-[0.9375rem] font-medium ${
                    entry.amount >= 0 ? 'text-up' : 'text-down'
                  }`}
                >
                  {entry.amount > 0 ? '+' : ''}
                  {entry.amount.toLocaleString()}
                </span>
                <span className="tnum shrink-0 text-[0.8125rem] text-fg-faint">
                  → {entry.balanceAfter.toLocaleString()}
                </span>
                {entry.note && (
                  <span className="w-full text-[0.8125rem] text-fg-dim sm:w-auto">{entry.note}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

export default AdminView
