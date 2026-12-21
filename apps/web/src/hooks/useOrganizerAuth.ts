import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'plexus_organizer_token';
const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://127.0.0.1:3001';

export interface OrganizerAuthState {
  token: string | null;
  authenticated: boolean;
  checking: boolean;
  submitting: boolean;
  error: string | null;
  login: (accessKey: string) => Promise<boolean>;
  logout: () => Promise<void>;
  handleUnauthorized: () => void;
}

function readStoredToken(): string | null {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null): void {
  try {
    if (token) window.sessionStorage.setItem(STORAGE_KEY, token);
    else window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage failures
  }
}

export function useOrganizerAuth(): OrganizerAuthState {
  const [token, setToken] = useState<string | null>(() => readStoredToken());
  const [authenticated, setAuthenticated] = useState(false);
  const [checking, setChecking] = useState<boolean>(() => Boolean(readStoredToken()));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setAuthenticated(false);
      setChecking(false);
      return;
    }

    let cancelled = false;
    setChecking(true);

    void fetch(`${API_BASE}/api/organizer/session`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setAuthenticated(true);
          setError(null);
        } else {
          writeStoredToken(null);
          setToken(null);
          setAuthenticated(false);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setAuthenticated(false);
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const login = useCallback(async (accessKey: string): Promise<boolean> => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/api/organizer/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessKey }),
      });

      const body = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !body.token) {
        setError(body.error ?? 'Organizer sign-in failed.');
        setAuthenticated(false);
        return false;
      }

      writeStoredToken(body.token);
      setToken(body.token);
      setAuthenticated(true);
      setError(null);
      return true;
    } catch {
      setError('Unable to reach server for organizer sign-in.');
      return false;
    } finally {
      setSubmitting(false);
    }
  }, []);

  const logout = useCallback(async () => {
    const activeToken = token;
    writeStoredToken(null);
    setToken(null);
    setAuthenticated(false);
    setError(null);

    if (activeToken) {
      try {
        await fetch(`${API_BASE}/api/organizer/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${activeToken}` },
        });
      } catch {
        // Best-effort server revocation
      }
    }
  }, [token]);

  const handleUnauthorized = useCallback(() => {
    writeStoredToken(null);
    setToken(null);
    setAuthenticated(false);
    setError('Organizer session expired or revoked. Sign in to resume controls.');
  }, []);

  return {
    token,
    authenticated,
    checking,
    submitting,
    error,
    login,
    logout,
    handleUnauthorized,
  };
}
