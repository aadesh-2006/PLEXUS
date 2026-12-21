import { useCallback, useEffect, useRef, useState } from 'react';
import {
  OrganizerAuthController,
  type OrganizerAuthSnapshot,
} from './organizerAuthController';

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://127.0.0.1:3001';

export interface OrganizerAuthState extends OrganizerAuthSnapshot {
  login: (accessKey: string) => Promise<boolean>;
  logout: () => Promise<void>;
  handleUnauthorized: () => void;
}

export function useOrganizerAuth(): OrganizerAuthState {
  const controllerRef = useRef<OrganizerAuthController | null>(null);
  if (!controllerRef.current || controllerRef.current.isDisposed()) {
    controllerRef.current = new OrganizerAuthController({
      apiBase: API_BASE,
      onChange: (next) => setSnapshot(next),
    });
  }

  const [snapshot, setSnapshot] = useState<OrganizerAuthSnapshot>(() =>
    controllerRef.current!.getState(),
  );

  useEffect(() => {
    const controller = controllerRef.current!;
    void controller.restoreSession();
    return () => {
      controller.dispose();
    };
  }, []);

  const login = useCallback(async (accessKey: string): Promise<boolean> => {
    return (await controllerRef.current?.login(accessKey)) ?? false;
  }, []);

  const logout = useCallback(async () => {
    await controllerRef.current?.logout();
  }, []);

  const handleUnauthorized = useCallback(() => {
    controllerRef.current?.handleUnauthorized();
  }, []);

  return {
    ...snapshot,
    login,
    logout,
    handleUnauthorized,
  };
}
