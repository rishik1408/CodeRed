import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api, AUTH_TOKEN_KEY, AuthUser, isStaticPagesHost, LoginResponse } from '../lib/api'

const STATIC_DEMO_ACCOUNTS: AuthUser[] = [
  {
    user_id: 'USR-001',
    email: 'reception@covehospital.in',
    full_name: 'Ananya Sharma',
    role: 'staff',
    department: 'Front Desk Operations',
  },
  {
    user_id: 'USR-002',
    email: 'triage@covehospital.in',
    full_name: 'Nurse Priya Nair',
    role: 'nurse',
    department: 'Clinical Triage & Handoff',
  },
  {
    user_id: 'USR-003',
    email: 'admin@covehospital.in',
    full_name: 'Dr. Vikram Mehta',
    role: 'admin',
    department: 'Hospital Operations Command',
  },
]

const STATIC_DEMO_USER_KEY = 'cove_static_demo_user'

interface AuthContextValue {
  user: AuthUser | null
  loading: boolean
  demoAccounts: AuthUser[]
  login: (email: string, password: string) => Promise<void>
  loginAsDemo: (email: string) => Promise<void>
  logout: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [demoAccounts, setDemoAccounts] = useState<AuthUser[]>(STATIC_DEMO_ACCOUNTS)

  useEffect(() => {
    let active = true
    const init = async () => {
      if (isStaticPagesHost()) {
        try {
          const saved = localStorage.getItem(STATIC_DEMO_USER_KEY)
          if (saved && active) setUser(JSON.parse(saved) as AuthUser)
        } catch {}
        if (active) setLoading(false)
        return
      }

      try {
        const demos = await api<{ accounts: AuthUser[] }>('/api/auth/demo-accounts')
        if (active && demos.accounts?.length) setDemoAccounts(demos.accounts)
      } catch {
        // Fallback demo list if offline
      }

      const token = localStorage.getItem(AUTH_TOKEN_KEY)
      if (!token) {
        if (active) setLoading(false)
        return
      }
      try {
        const res = await api<{ user: AuthUser }>('/api/auth/me')
        if (active) setUser(res.user)
      } catch {
        localStorage.removeItem(AUTH_TOKEN_KEY)
        if (active) setUser(null)
      } finally {
        if (active) setLoading(false)
      }
    }
    init()
    return () => {
      active = false
    }
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const cleanEmail = email.trim().toLowerCase()
    if (isStaticPagesHost()) {
      const matched = STATIC_DEMO_ACCOUNTS.find((a) => a.email.toLowerCase() === cleanEmail)
      if (!matched || password !== 'cove-demo-2026') {
        throw new Error('Use one of the demo hospital staff accounts (password: cove-demo-2026).')
      }
      localStorage.setItem(STATIC_DEMO_USER_KEY, JSON.stringify(matched))
      setUser(matched)
      return
    }

    try {
      const res = await api<LoginResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      })
      localStorage.setItem(AUTH_TOKEN_KEY, res.token)
      setUser(res.user)
    } catch (err) {
      // Allow demo accounts cleanly if backend is unreachable
      const matched = STATIC_DEMO_ACCOUNTS.find((a) => a.email.toLowerCase() === cleanEmail)
      if (matched && password === 'cove-demo-2026' && err instanceof Error && err.message.includes('Failed to fetch')) {
        localStorage.setItem(STATIC_DEMO_USER_KEY, JSON.stringify(matched))
        setUser(matched)
        return
      }
      throw err
    }
  }, [])

  const loginAsDemo = useCallback(
    async (email: string) => {
      await login(email, 'cove-demo-2026')
    },
    [login],
  )

  const logout = useCallback(() => {
    localStorage.removeItem(AUTH_TOKEN_KEY)
    localStorage.removeItem(STATIC_DEMO_USER_KEY)
    setUser(null)
  }, [])

  return (
    <AuthContext.Provider value={{ user, loading, demoAccounts, login, loginAsDemo, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
