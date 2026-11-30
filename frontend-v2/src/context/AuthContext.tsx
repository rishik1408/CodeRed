import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api, AUTH_TOKEN_KEY, AuthUser, LoginResponse } from '../lib/api'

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
  const [demoAccounts, setDemoAccounts] = useState<AuthUser[]>([])

  useEffect(() => {
    let active = true
    const init = async () => {
      try {
        const demos = await api<{ accounts: AuthUser[] }>('/api/auth/demo-accounts')
        if (active && demos.accounts) setDemoAccounts(demos.accounts)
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
    const res = await api<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    localStorage.setItem(AUTH_TOKEN_KEY, res.token)
    setUser(res.user)
  }, [])

  const loginAsDemo = useCallback(
    async (email: string) => {
      await login(email, 'cove-demo-2026')
    },
    [login],
  )

  const logout = useCallback(() => {
    localStorage.removeItem(AUTH_TOKEN_KEY)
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
