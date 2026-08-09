import express from 'express'
import { getLive, streamLive } from '../controllers/live.js'

const router = express.Router()

// GET /api/live/stream - push notification that the live data changed.
// Declared before '/' so it is not swallowed by the collection route.
router.get('/stream', streamLive)

// GET /api/live - the tournament currently in progress, if there is one
router.get('/', getLive)

export default router
