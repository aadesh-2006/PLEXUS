import { randomBytes, randomUUID } from 'node:crypto';

export interface AttendeeSession {
  sessionToken: string;
  attendeeId: string;
  eventId: string;
  createdAt: string;
  expiresAtMs: number;
}

/**
 * In-memory anonymous session registry for demo event membership.
 *
 * Production authentication requirements:
 * - Replace anonymous session tokens with OIDC/OAuth2 or signed short-lived JWTs
 *   bound to verified ticket/event registration.
 * - Enforce HTTPS/WSS transport, token rotation/revocation, and per-IP/user rate limits.
 * - Bind group/friend visibility to explicit mutual consent records in a durable store.
 */
export class SessionService {
  private readonly supportedEventId: string;
  private readonly ttlMs: number;
  private readonly nowFn: () => number;
  private readonly sessionsByToken = new Map<string, AttendeeSession>();

  constructor(
    supportedEventId: string,
    options: { ttlMs?: number; nowFn?: () => number } = {},
  ) {
    this.supportedEventId = supportedEventId;
    this.ttlMs = Math.max(1000, options.ttlMs ?? 14_400_000);
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  public joinEvent(eventId: string): AttendeeSession | null {
    if (eventId !== this.supportedEventId) {
      return null;
    }

    const nowMs = this.nowFn();
    const sessionToken = randomBytes(24).toString('hex');
    const attendeeId = `att_${randomUUID().slice(0, 8)}`;
    const session: AttendeeSession = {
      sessionToken,
      attendeeId,
      eventId,
      createdAt: new Date(nowMs).toISOString(),
      expiresAtMs: nowMs + this.ttlMs,
    };

    this.sessionsByToken.set(sessionToken, session);
    return session;
  }

  public resolveSession(token: string | undefined | null): AttendeeSession | null {
    if (!token) return null;
    const normalized = token.startsWith('Bearer ') ? token.slice(7).trim() : token.trim();
    if (!normalized) return null;

    const session = this.sessionsByToken.get(normalized);
    if (!session) return null;

    if (this.nowFn() > session.expiresAtMs) {
      this.sessionsByToken.delete(normalized);
      return null;
    }

    return session;
  }

  /**
   * Extends session expiration while an attendee is actively sharing location.
   */
  public touchSession(token: string | undefined | null): void {
    const session = this.resolveSession(token);
    if (session) {
      session.expiresAtMs = this.nowFn() + this.ttlMs;
    }
  }

  public revokeSession(token: string | undefined | null): boolean {
    if (!token) return false;
    const normalized = token.startsWith('Bearer ') ? token.slice(7).trim() : token.trim();
    if (!normalized) return false;
    return this.sessionsByToken.delete(normalized);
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
