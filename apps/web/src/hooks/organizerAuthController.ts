export interface OrganizerAuthSnapshot {
  token: string | null;
  authenticated: boolean;
  checking: boolean;
  submitting: boolean;
  error: string | null;
}

export interface TokenStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface OrganizerAuthControllerDeps {
  apiBase: string;
  storageKey?: string;
  storage?: TokenStorage | null;
  fetchFn?: typeof fetch;
  onChange: (snapshot: OrganizerAuthSnapshot) => void;
}

export class OrganizerAuthController {
  private readonly apiBase: string;
  private readonly storageKey: string;
  private readonly storage: TokenStorage | null;
  private readonly fetchFn: typeof fetch;
  private readonly onChange: (snapshot: OrganizerAuthSnapshot) => void;

  private generation = 0;
  private disposed = false;
  private state: OrganizerAuthSnapshot;

  constructor(deps: OrganizerAuthControllerDeps) {
    this.apiBase = deps.apiBase;
    this.storageKey = deps.storageKey ?? 'plexus_organizer_token';
    this.storage =
      deps.storage !== undefined
        ? deps.storage
        : typeof window !== 'undefined'
          ? window.sessionStorage
          : null;
    this.fetchFn = deps.fetchFn ?? fetch;
    this.onChange = deps.onChange;

    const initialToken = this.readStoredToken();
    this.state = {
      token: initialToken,
      authenticated: false,
      checking: Boolean(initialToken),
      submitting: false,
      error: null,
    };
  }

  public getState(): OrganizerAuthSnapshot {
    return { ...this.state };
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  public dispose(): void {
    this.disposed = true;
    this.generation += 1;
  }

  private emit(patch: Partial<OrganizerAuthSnapshot>): void {
    this.state = { ...this.state, ...patch };
    if (this.disposed) return;
    this.onChange(this.getState());
  }

  private readStoredToken(): string | null {
    try {
      return this.storage?.getItem(this.storageKey) ?? null;
    } catch {
      return null;
    }
  }

  private writeStoredToken(token: string | null): void {
    try {
      if (!this.storage) return;
      if (token) this.storage.setItem(this.storageKey, token);
      else this.storage.removeItem(this.storageKey);
    } catch {
      // Ignore storage errors
    }
  }

  /**
   * Validates any pre-existing stored token once on initial mount.
   * Never invoked after login() since login() already returns a fresh server token.
   */
  public async restoreSession(): Promise<void> {
    const initialToken = this.state.token;
    if (!initialToken) {
      this.emit({ authenticated: false, checking: false });
      return;
    }

    const myGen = this.generation;
    this.emit({ checking: true });

    try {
      const res = await this.fetchFn(`${this.apiBase}/api/organizer/session`, {
        headers: { Authorization: `Bearer ${initialToken}` },
      });

      if (this.disposed || this.generation !== myGen) return;

      if (res.ok) {
        this.emit({
          token: initialToken,
          authenticated: true,
          checking: false,
          error: null,
        });
      } else {
        this.writeStoredToken(null);
        this.emit({
          token: null,
          authenticated: false,
          checking: false,
        });
      }
    } catch {
      if (this.disposed || this.generation !== myGen) return;
      this.emit({
        authenticated: false,
        checking: false,
      });
    }
  }

  public async login(accessKey: string): Promise<boolean> {
    this.generation += 1;
    const myGen = this.generation;
    this.emit({ submitting: true, checking: false, error: null });

    try {
      const res = await this.fetchFn(`${this.apiBase}/api/organizer/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessKey }),
      });

      if (this.disposed || this.generation !== myGen) return false;

      const body = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !body.token) {
        this.emit({
          submitting: false,
          authenticated: false,
          error: body.error ?? 'Organizer sign-in failed.',
        });
        return false;
      }

      this.writeStoredToken(body.token);
      this.emit({
        token: body.token,
        authenticated: true,
        checking: false,
        submitting: false,
        error: null,
      });
      return true;
    } catch {
      if (this.disposed || this.generation !== myGen) return false;
      this.emit({
        submitting: false,
        error: 'Unable to reach server for organizer sign-in.',
      });
      return false;
    }
  }

  public async logout(): Promise<void> {
    this.generation += 1;
    const activeToken = this.state.token;
    this.writeStoredToken(null);
    this.emit({
      token: null,
      authenticated: false,
      checking: false,
      submitting: false,
      error: null,
    });

    if (activeToken) {
      try {
        await this.fetchFn(`${this.apiBase}/api/organizer/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${activeToken}` },
        });
      } catch {
        // Best-effort server revocation
      }
    }
  }

  public handleUnauthorized(): void {
    this.generation += 1;
    this.writeStoredToken(null);
    this.emit({
      token: null,
      authenticated: false,
      checking: false,
      submitting: false,
      error: 'Organizer session expired or revoked. Sign in to resume controls.',
    });
  }
}
