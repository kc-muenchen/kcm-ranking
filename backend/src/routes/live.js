import express from 'express'
import { getLive } from '../controllers/live.js'

const router = express.Router()

// GET /api/live - the tournament currently in progress, if there is one
router.get('/', getLive)

export default router
