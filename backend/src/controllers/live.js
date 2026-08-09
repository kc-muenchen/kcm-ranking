import { getLiveTournament } from '../services/live-service.js'

// GET /api/live
export async function getLive(req, res, next) {
  try {
    const data = await getLiveTournament({ force: req.query.force === 'true' })

    // The live view polls, so let a proxy absorb some of it. Kept just under the
    // service-side cache so a cached response is never served past its own TTL.
    res.set('Cache-Control', 'public, max-age=10')
    res.json({ success: true, data })
  } catch (error) {
    // A missing token or an upstream outage must not read as "nothing is on".
    // The UI needs to tell those apart, so this is an error, not live: false.
    if (error.code === 'NO_API_TOKEN') {
      // Deployment is missing configuration rather than misbehaving. 503 and a
      // named reason so this is obvious in the logs instead of one more 500.
      error.status = 503
    }
    next(error)
  }
}
