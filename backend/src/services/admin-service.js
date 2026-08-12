/**
 * Administration of accounts: who is an admin, and who has how many points.
 *
 * Granting points is the one action here that changes the game, so it goes
 * through the same ledger as a stake or a payout. A balance that moved with no
 * entry explaining it would make the whole ledger untrustworthy - and the
 * standings are derived from balances.
 */
import prisma from '../utils/db.js'

/**
 * Accounts that are always admin, however the database looks.
 *
 * The bootstrap problem: promotion happens in the app, but until somebody is an
 * admin nobody can promote anyone. Declaring it in the environment also means
 * an admin locked out by a mistake in the database can be restored by
 * deployment rather than by hand-editing rows.
 */
export function bootstrapAdmins() {
  return (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(email => email.trim().toLowerCase())
    .filter(Boolean)
}

export function isBootstrapAdmin(email) {
  return bootstrapAdmins().includes(String(email || '').toLowerCase())
}

/** Largest single adjustment. A guard against a slipped zero, not a policy. */
const MAX_GRANT = 100_000

/** Everyone with an account, for the admin list. */
export async function listUsers() {
  const users = await prisma.user.findMany({
    orderBy: [{ isAdmin: 'desc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      email: true,
      displayName: true,
      isAdmin: true,
      balance: true,
      createdAt: true,
      lastSeenAt: true,
      player: { select: { id: true, name: true } },
      _count: { select: { bets: true, outrightBets: true } }
    }
  })

  return users.map(({ _count, ...user }) => ({
    ...user,
    bets: _count.bets + _count.outrightBets,
    // Surfaced so the UI can explain why a toggle is disabled rather than just
    // disabling it.
    isBootstrapAdmin: isBootstrapAdmin(user.email)
  }))
}

/**
 * Promotes or demotes an account.
 *
 * @throws {Error} with `code` SELF_DEMOTE, NO_SUCH_USER or BOOTSTRAP_ADMIN
 */
export async function setAdmin({ actorId, userId, isAdmin }) {
  if (actorId === userId && !isAdmin) {
    // Losing your own admin rights is never what you meant, and if you are the
    // only admin it locks everyone out.
    const error = new Error('You cannot remove your own admin rights.')
    error.code = 'SELF_DEMOTE'
    throw error
  }

  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) {
    const error = new Error('No such account.')
    error.code = 'NO_SUCH_USER'
    throw error
  }

  if (!isAdmin && isBootstrapAdmin(user.email)) {
    // The database would say false and the environment would say true, and the
    // environment wins on the next sign-in. Refuse rather than pretend.
    const error = new Error(
      'That account is an admin through the server configuration. Remove it from ADMIN_EMAILS instead.'
    )
    error.code = 'BOOTSTRAP_ADMIN'
    throw error
  }

  return prisma.user.update({
    where: { id: userId },
    data: { isAdmin: Boolean(isAdmin) },
    select: { id: true, email: true, isAdmin: true }
  })
}

/**
 * Adds (or removes) points, writing a ledger entry that records who did it.
 *
 * @throws {Error} with `code` BAD_AMOUNT, NO_SUCH_USER or WOULD_GO_NEGATIVE
 */
export async function grantCredits({ actor, userId, amount, note }) {
  const value = Math.trunc(Number(amount))

  if (!Number.isFinite(value) || value === 0) {
    const error = new Error('Enter an amount to add or remove.')
    error.code = 'BAD_AMOUNT'
    throw error
  }

  if (Math.abs(value) > MAX_GRANT) {
    const error = new Error(`Keep adjustments under ${MAX_GRANT.toLocaleString()} points.`)
    error.code = 'BAD_AMOUNT'
    throw error
  }

  return prisma.$transaction(async tx => {
    const user = await tx.user.findUnique({ where: { id: userId } })
    if (!user) {
      const error = new Error('No such account.')
      error.code = 'NO_SUCH_USER'
      throw error
    }

    if (user.balance + value < 0) {
      // A negative balance has no meaning in the game and would let someone
      // bet their way back to zero.
      const error = new Error(`That would take ${user.email} below zero.`)
      error.code = 'WOULD_GO_NEGATIVE'
      throw error
    }

    const updated = await tx.user.update({
      where: { id: userId },
      data: { balance: { increment: value } }
    })

    // Who did it, in the ledger. The ledger is the only record of why a
    // balance is what it is, so an unattributed adjustment is a hole in it.
    const by = actor.player?.name || actor.email
    await tx.ledgerEntry.create({
      data: {
        userId,
        amount: value,
        balanceAfter: updated.balance,
        reason: 'grant',
        note: note ? `by ${by}: ${note}` : `by ${by}`
      }
    })

    return { id: updated.id, email: updated.email, balance: updated.balance }
  })
}

/** Recent adjustments, so grants can be reviewed rather than just trusted. */
export async function recentGrants(limit = 25) {
  const entries = await prisma.ledgerEntry.findMany({
    where: { reason: 'grant' },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: { user: { select: { email: true, player: { select: { name: true } } } } }
  })

  return entries.map(entry => ({
    id: entry.id,
    createdAt: entry.createdAt,
    amount: entry.amount,
    balanceAfter: entry.balanceAfter,
    note: entry.note,
    to: entry.user.player?.name || entry.user.email
  }))
}
