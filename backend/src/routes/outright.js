import express from 'express'
import { createOutrightBet, getOutrightMarket } from '../controllers/outright.js'
import { requireClaimedPlayer } from '../middleware/session.js'

const router = express.Router()

// Readable signed out so people can see the field and its prices.
router.get('/', getOutrightMarket)
router.post('/', requireClaimedPlayer, createOutrightBet)

export default router
