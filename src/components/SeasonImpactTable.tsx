import { motion } from 'framer-motion'
import { ArrowDown, ArrowUp, Minus } from '@phosphor-icons/react'
import { staggerChild, staggerParent } from '../lib/motion'
import type { SeasonImpactRow } from '../hooks/useSeasonImpact'

const STATUS_LABEL: Record<string, string> = {
  qualified: 'Qualified',
  successor: 'Reserve'
}

function statusLabel(status: string | null) {
  return status ? STATUS_LABEL[status] || status : 'Not in reach'
}

function RankMove({ change }: { change: number }) {
  if (change === 0) {
    return (
      <span className="flex items-center gap-1 text-fg-faint">
        <Minus size={12} weight="bold" />
        <span className="tnum">0</span>
      </span>
    )
  }

  const up = change > 0
  return (
    <span className={`flex items-center gap-1 ${up ? 'text-up' : 'text-down'}`}>
      {up ? <ArrowUp size={12} weight="bold" /> : <ArrowDown size={12} weight="bold" />}
      <span className="tnum font-medium">{Math.abs(change)}</span>
    </span>
  )
}

/**
 * What tonight has done to the season table so far.
 *
 * Headed "if it ended now" throughout, because that is exactly what it is - the
 * live standings scored as though the tournament were over. It is not a
 * forecast of the finish, and labelling it as one would be a lie the numbers
 * cannot back.
 */
function SeasonImpactTable({ rows, seasonYear }: { rows: SeasonImpactRow[]; seasonYear: string }) {
  if (rows.length === 0) return null

  const movers = rows.filter(row => row.rankChange !== 0 || row.statusChanged)

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold tracking-tight text-fg">
          Season {seasonYear} if tonight ended now
        </h2>
        <p className="max-w-[62ch] text-sm leading-relaxed text-fg-dim">
          Tonight's standings scored as a finished tournament and added to the season table. Not a
          prediction of the final result — it moves with every match played.
        </p>
      </div>

      <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
        <table className="w-full min-w-[34rem] border-collapse">
          <thead>
            <tr className="border-b border-line-strong">
              <th className="colhead py-2 pr-3 text-left">Player</th>
              <th className="colhead py-2 pr-3 text-right">Season rank</th>
              <th className="colhead py-2 pr-3 text-right">Move</th>
              <th className="colhead py-2 pr-3 text-right">Points tonight</th>
              <th className="colhead py-2 text-right">Finale</th>
            </tr>
          </thead>
          <motion.tbody variants={staggerParent} initial="hidden" animate="show">
            {rows.map(row => (
              <motion.tr key={row.name} variants={staggerChild} className="border-b border-line">
                <td className="py-2.5 pr-3 text-[0.9375rem] text-fg">{row.name}</td>

                <td className="tnum py-2.5 pr-3 text-right text-[0.9375rem] text-fg-dim">
                  {row.currentRank !== null && row.currentRank !== row.projectedRank && (
                    <span className="text-fg-faint">{row.currentRank} → </span>
                  )}
                  <span className="font-medium text-fg">{row.projectedRank}</span>
                </td>

                <td className="py-2.5 pr-3 text-right text-[0.875rem]">
                  <span className="flex justify-end">
                    <RankMove change={row.rankChange} />
                  </span>
                </td>

                <td className="tnum py-2.5 pr-3 text-right text-[0.9375rem]">
                  {row.pointsGained > 0 ? (
                    <span className="text-up">+{row.pointsGained}</span>
                  ) : (
                    <span className="text-fg-faint">0</span>
                  )}
                </td>

                <td className="py-2.5 text-right text-[0.875rem]">
                  {row.statusChanged ? (
                    <span
                      className={
                        row.projectedStatus === 'qualified'
                          ? 'font-medium text-up'
                          : row.currentStatus === 'qualified'
                            ? 'font-medium text-down'
                            : 'text-fg-dim'
                      }
                    >
                      {statusLabel(row.currentStatus)} → {statusLabel(row.projectedStatus)}
                    </span>
                  ) : (
                    <span className="text-fg-faint">{statusLabel(row.projectedStatus)}</span>
                  )}
                </td>
              </motion.tr>
            ))}
          </motion.tbody>
        </table>
      </div>

      <p className="text-[0.8125rem] text-fg-faint">
        {movers.length === 0
          ? 'Nobody has moved in the season table yet tonight.'
          : `${movers.length} of ${rows.length} playing tonight would change position. Finale needs at least 10 events.`}
      </p>
    </section>
  )
}

export default SeasonImpactTable
