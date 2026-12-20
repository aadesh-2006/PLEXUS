import { randomBytes, randomUUID } from 'node:crypto';

export interface AttendeeSession {
  sessionToken: string;
  attendeeId: string;
  eventId: string;
  createdAt: string;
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
  private readonly sessionsByToken = new Map<string, AttendeeSession>();

  constructor(supportedEventId: string) {
    this.supportedEventId = supportedEventId;
  }

  public joinEvent(eventId: string): AttendeeSession | null {
    if (eventId !== this.supportedEventId) {
      return null;
    }

    const sessionToken = randomBytes(24).toString('hex');
    const attendeeId = `att_${randomUUID().slice(0, 8)}`;
    const session: AttendeeSession = {
      sessionToken,
      attendeeId,
      eventId,
      createdAt: new Date().toISOString(),
    };

    this.sessionsByToken.set(sessionToken, session);
    return session;
  }

  public resolveSession(token: string | undefined | null): AttendeeSession | null {
    if (!token) return null;
    const normalized = token.startsWith('Bearer ') ? token.slice(7).trim() : token.trim();
    if (!normalized) return null;
    return this.sessionsByToken.get(normalized) ?? null;
  }

  public revokeSession(token: string | undefined | null): boolean {
    if (!token) return false;
    const normalized = token.startsWith('Bearer ') ? token.slice(7).trim() : token.trim();
    if (!normalized) return false;
    return this.sessionsByToken.delete(normalized);
  }
}
