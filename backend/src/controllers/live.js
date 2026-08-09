import { getLiveTournament, onLiveChange } from '../services/live-service.js'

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

/** How often to write a comment so idle connections are not reaped. */
const HEARTBEAT_MS = 25_000

// GET /api/live/stream - server-sent events, one `change` per upstream change.
export function streamLive(req, res) {
  res.set({
    'Content-Type': 'text/event-stream',
    // no-transform also stops the compression middleware buffering the stream,
    // which would hold events back until enough bytes had accumulated.
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    // nginx-proxy buffers proxied responses by default, which defeats SSE.
    'X-Accel-Buffering': 'no'
  })
  res.flushHeaders?.()

  // Tells EventSource how long to wait before reconnecting.
  res.write('retry: 5000\n\n')

  const unsubscribe = onLiveChange(change => {
    res.write(`event: change\ndata: ${JSON.stringify(change)}\n\n`)
  })

  const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), HEARTBEAT_MS)

  const close = () => {
    clearInterval(heartbeat)
    unsubscribe()
    res.end()
  }

  req.on('close', close)
  req.on('error', close)
}
