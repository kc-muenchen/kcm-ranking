/**
 * API Configuration
 * 
 * Configure the backend API URL based on environment
 * Supports both build-time (Vite) and runtime (config.js) configuration
 * 
 * Runtime config (for Docker): window.APP_CONFIG.API_URL
 * Build-time config (for Vite): import.meta.env.VITE_API_URL
 */

// Check for runtime config first (set by config.js loaded in index.html)
// Then fall back to build-time Vite env var, then default
// Empty string means "same origin": in development the Vite dev server proxies
// /api to the backend (see vite.config.ts), and in production the app and the
// API sit behind one host. Same-origin is what lets the httpOnly session cookie
// work without SameSite=None, so prefer it and only use an absolute URL when a
// deployment explicitly configures one.
export const API_BASE_URL =
  (typeof window !== 'undefined' && (window as any).APP_CONFIG?.API_URL) ||
  import.meta.env.VITE_API_URL ||
  '';

export const API_ENDPOINTS = {
  tournaments: `${API_BASE_URL}/api/tournaments`,
  players: `${API_BASE_URL}/api/players`,
  stats: `${API_BASE_URL}/api/stats`,
  aliases: `${API_BASE_URL}/api/aliases`,
  trueskill: `${API_BASE_URL}/api/trueskill`,
  live: `${API_BASE_URL}/api/live`,
  liveStream: `${API_BASE_URL}/api/live/stream`,
  bets: {
    markets: `${API_BASE_URL}/api/bets/markets`,
    place: `${API_BASE_URL}/api/bets`,
    mine: `${API_BASE_URL}/api/bets/me`,
    leaderboard: `${API_BASE_URL}/api/bets/leaderboard`,
    player: (id: string) => `${API_BASE_URL}/api/bets/player/${id}`,
    playerBets: (id: string) => `${API_BASE_URL}/api/bets/player/${id}/bets`,
  },
  outright: {
    market: `${API_BASE_URL}/api/outright`,
    place: `${API_BASE_URL}/api/outright`,
  },
  admin: {
    users: `${API_BASE_URL}/api/admin/users`,
    setAdmin: (id: string) => `${API_BASE_URL}/api/admin/users/${id}/admin`,
    credits: (id: string) => `${API_BASE_URL}/api/admin/users/${id}/credits`,
  },
  auth: {
    me: `${API_BASE_URL}/api/auth/me`,
    requestLink: `${API_BASE_URL}/api/auth/request-link`,
    verify: `${API_BASE_URL}/api/auth/verify`,
    signOut: `${API_BASE_URL}/api/auth/signout`,
    claimablePlayers: `${API_BASE_URL}/api/auth/claimable-players`,
    claimPlayer: `${API_BASE_URL}/api/auth/claim-player`,
  },
};

/**
 * Fetch wrapper with error handling
 */
export async function apiFetch(url: string, options: RequestInit = {}) {
  try {
    const response = await fetch(url, {
      ...options,
      // Carries the session cookie. Required when a deployment points the app
      // at an absolute API URL; harmless same-origin.
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });

    if (!response.ok) {
      // Read the body before throwing: the API explains refusals there
      // ("that link has expired", "somebody already claimed that player"), and
      // a bare status code would throw that away.
      const detail = await response
        .json()
        .then(body => body?.error || body?.message)
        .catch(() => null);

      const error: Error & { status?: number; code?: string } = new Error(
        detail || `API error: ${response.status} ${response.statusText}`
      );
      error.status = response.status;
      throw error;
    }

    return await response.json();
  } catch (error) {
    console.error('API fetch error:', error);
    throw error;
  }
}

