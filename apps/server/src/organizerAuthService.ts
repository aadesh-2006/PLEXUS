import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export interface OrganizerSession {
  sessionToken: string;
  organizerId: string;
  role: 'organizer';
  createdAt: string;
  expiresAt: string;
  expiresAtMs: number;
}

/**
 * In-memory prototype Organizer session manager.
 * Validates a server-configured access key using constant-time SHA-256 digest
 * comparison and issues opaque random bearer tokens with server-enforced TTL.
 * Designed to be replaced by multi-organizer database-backed auth in later phases.
 */
export class OrganizerAuthService {
  private readonly accessKeyDigest: Buffer | null;
  private readonly ttlMs: number;
  private readonly nowFn: () => number;
  private readonly sessionsByToken = new Map<string, OrganizerSession>();

  constructor(options: {
    accessKey?: string;
    ttlMs?: number;
    nowFn?: () => number;
  }) {
    const trimmed = options.accessKey?.trim();
    this.accessKeyDigest = trimmed ? sha256(trimmed) : null;
    this.ttlMs = Math.max(1000, options.ttlMs ?? 3_600_000);
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  public isConfigured(): boolean {
    return this.accessKeyDigest !== null;
  }

  public authenticate(candidateKey: unknown): OrganizerSession | null {
    if (!this.accessKeyDigest) return null;
    if (typeof candidateKey !== 'string' || !candidateKey.trim()) {
      return null;
    }

    const candidateDigest = sha256(candidateKey.trim());
    if (!timingSafeEqual(this.accessKeyDigest, candidateDigest)) {
      return null;
    }

    const nowMs = this.nowFn();
    const expiresAtMs = nowMs + this.ttlMs;
    const sessionToken = randomBytes(32).toString('hex');
    const session: OrganizerSession = {
      sessionToken,
      organizerId: 'org_default',
      role: 'organizer',
      createdAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(expiresAtMs).toISOString(),
      expiresAtMs,
    };

    this.sessionsByToken.set(sessionToken, session);
    return session;
  }

  public resolveSession(tokenOrHeader: string | undefined | null): OrganizerSession | null {
    const token = normalizeBearerToken(tokenOrHeader);
    if (!token) return null;

    const session = this.sessionsByToken.get(token);
    if (!session) return null;

    if (this.nowFn() > session.expiresAtMs) {
      this.sessionsByToken.delete(token);
      return null;
    }

    return session;
  }

  public revokeSession(tokenOrHeader: string | undefined | null): boolean {
    const token = normalizeBearerToken(tokenOrHeader);
    if (!token) return false;
    return this.sessionsByToken.delete(token);
  }

  public pruneExpired(): number {
    const nowMs = this.nowFn();
    let removed = 0;
    for (const [token, session] of this.sessionsByToken.entries()) {
      if (nowMs > session.expiresAtMs) {
        this.sessionsByToken.delete(token);
        removed += 1;
      }
    }
    return removed;
  }
}

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function normalizeBearerToken(value: string | undefined | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.startsWith('Bearer ') ? trimmed.slice(7).trim() : trimmed;
}
