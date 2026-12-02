import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react'
import { API_ENDPOINTS, apiFetch } from '../config/api'

export interface Account {
  id: string
  email: string
  displayName: string | null
  playerId: string | null
  playerName: string | null
  isAdmin: boolean
}

interface AuthValue {
  user: Account | null
  /** True until the first /me has answered, so nothing flashes signed-out. */
  loading: boolean
  /** False when the server has no mail configuration, so links go nowhere. */
  mailConfigured: boolean
  /** Set while a sign-in link is being consumed from the URL. */
  verifying: boolean
  /** Populated when a sign-in link was rejected, e.g. expired or already used. */
  signInError: string | null
  requestLink: (email: string) => Promise<void>
  signOut: () => Promise<void>
  claimPlayer: (playerId: string) => Promise<void>
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

/** The query parameter a sign-in link arrives with. */
const SIGNIN_PARAM = 'signin'

/**
 * Session state for the whole app.
 *
 * The session itself lives in an httpOnly cookie, so there is nothing to keep
 * in storage here - this only mirrors who the server says we are.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Account | null>(null)
  const [loading, setLoading] = useState(true)
  const [mailConfigured, setMailConfigured] = useState(true)
  const [verifying, setVerifying] = useState(false)
  const [signInError, setSignInError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      const response = await apiFetch(API_ENDPOINTS.auth.me)
      setUser(response.data.user)
      setMailConfigured(response.data.mailConfigured !== false)
    } catch {
      // Anonymous is a perfectly good answer, and the rest of the app is
      // readable without an account.
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  // A sign-in link lands as ?signin=<token>. Consume it, then strip it from the
  // URL so the spent token is not left in history or copied into a shared link.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const token = params.get(SIGNIN_PARAM)

    if (!token) {
      refresh()
      return
    }

    setVerifying(true)

    const clearParam = () => {
      params.delete(SIGNIN_PARAM)
      const query = params.toString()
      window.history.replaceState(
        window.history.state,
        '',
        `${window.location.pathname}${query ? `?${query}` : ''}`
      )
    }

    apiFetch(API_ENDPOINTS.auth.verify, {
      method: 'POST',
      body: JSON.stringify({ token })
    })
      .then(response => {
        setUser(response.data.user)
        setSignInError(null)
      })
      .catch(error => {
        setSignInError(error instanceof Error ? error.message : 'That sign-in link did not work.')
      })
      .finally(() => {
        clearParam()
        setVerifying(false)
        setLoading(false)
      })
  }, [refresh])

  const requestLink = useCallback(async (email: string) => {
    const response = await apiFetch(API_ENDPOINTS.auth.requestLink, {
      method: 'POST',
      body: JSON.stringify({ email })
    })
    setMailConfigured(response.data.mailConfigured !== false)
  }, [])

  const signOut = useCallback(async () => {
    await apiFetch(API_ENDPOINTS.auth.signOut, { method: 'POST' })
    setUser(null)
  }, [])

  const claimPlayer = useCallback(async (playerId: string) => {
    const response = await apiFetch(API_ENDPOINTS.auth.claimPlayer, {
      method: 'POST',
      body: JSON.stringify({ playerId })
    })
    setUser(response.data.user)
  }, [])

  const value = useMemo(
    () => ({
      user,
      loading,
      mailConfigured,
      verifying,
      signInError,
      requestLink,
      signOut,
      claimPlayer,
      refresh
    }),
    [user, loading, mailConfigured, verifying, signInError, requestLink, signOut, claimPlayer, refresh]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
