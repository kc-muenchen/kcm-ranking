import express from 'express'
import { getUsers, postCredits, putAdmin } from '../controllers/admin.js'
import { requireAdmin } from '../middleware/session.js'

const router = express.Router()

// Every route here changes who can do what, or how many points somebody holds.
router.use(requireAdmin)

router.get('/users', getUsers)
router.post('/users/:id/admin', putAdmin)
router.post('/users/:id/credits', postCredits)

export default router
