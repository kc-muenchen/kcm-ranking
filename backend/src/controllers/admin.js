import {
  grantCredits,
  listUsers,
  recentGrants,
  setAdmin
} from '../services/admin-service.js'

const CLIENT_ERRORS = {
  BAD_AMOUNT: 400,
  NO_SUCH_USER: 404,
  SELF_DEMOTE: 409,
  BOOTSTRAP_ADMIN: 409,
  WOULD_GO_NEGATIVE: 409
}

const handle = (error, res, next) => {
  const status = CLIENT_ERRORS[error.code]
  if (status) return res.status(status).json({ error: error.message, code: error.code })
  next(error)
}

// GET /api/admin/users
export async function getUsers(req, res, next) {
  try {
    res.json({ success: true, data: { users: await listUsers(), grants: await recentGrants() } })
  } catch (error) {
    next(error)
  }
}

// POST /api/admin/users/:id/admin  { isAdmin }
export async function putAdmin(req, res, next) {
  try {
    const user = await setAdmin({
      actorId: req.user.id,
      userId: String(req.params.id),
      isAdmin: Boolean(req.body?.isAdmin)
    })
    res.json({ success: true, data: user })
  } catch (error) {
    handle(error, res, next)
  }
}

// POST /api/admin/users/:id/credits  { amount, note }
export async function postCredits(req, res, next) {
  try {
    const result = await grantCredits({
      actor: req.user,
      userId: String(req.params.id),
      amount: req.body?.amount,
      note: req.body?.note ? String(req.body.note).slice(0, 120) : null
    })
    res.json({ success: true, data: result })
  } catch (error) {
    handle(error, res, next)
  }
}
