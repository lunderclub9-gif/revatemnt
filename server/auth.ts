import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { getDb } from './db';
import { hasPermission } from '../src/domain/rbac';
import type { ModuleResource, PermissionAction, RoleKey, UserProfile } from '../src/types/domain';

export const SESSION_COOKIE_NAME = 'revetement_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  if (!salt || !storedHash) return false;
  const computed = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(storedHash, 'hex');
  if (computed.length !== target.length) return false;
  return crypto.timingSafeEqual(computed, target);
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function isSetupCompleted(): boolean {
  const envPasscode = process.env.REVETEMENT_OWNER_PASSCODE;
  if (envPasscode && envPasscode.trim().length >= 8) return true;
  const db = getDb();
  const row = db
    .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'OWNER' AND password_hash IS NOT NULL")
    .get() as { cnt: number };
  return Number(row?.cnt ?? 0) > 0;
}

export interface AuthSession {
  sessionId: string;
  user: UserProfile;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthSession;
      authViaCookie?: boolean;
    }
  }
}

export function createSession(
  userId: string,
  deviceName: string,
  platform: 'WINDOWS_ERP' | 'ANDROID_COMPANION' | 'WEB',
  ipAddress: string
): { rawToken: string; sessionId: string; expiresAt: string } {
  const db = getDb();
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const sessionId = `ses-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

  db.prepare(
    `INSERT INTO sessions (id, token_hash, user_id, device_name, platform, ip_address, created_at, last_active_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(sessionId, tokenHash, userId, deviceName.slice(0, 80), platform, ipAddress.slice(0, 64), now.toISOString(), now.toISOString(), expiresAt);

  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now.toISOString(), userId);
  return { rawToken, sessionId, expiresAt };
}

export function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http');
  const isHttps = proto.includes('https');
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isHttps) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http');
  const isHttps = proto.includes('https');
  const attrs = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

export function mapUserRow(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id),
    email: String(row.email),
    fullName: String(row.full_name),
    role: String(row.role) as RoleKey,
    title: String(row.title),
    phone: String(row.phone || ''),
    avatarInitials: String(row.avatar_initials),
    isActive: Number(row.is_active) === 1,
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
    createdAt: String(row.created_at),
  };
}

export function attachAuth(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let rawToken: string | undefined;
  let viaCookie = false;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    rawToken = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookieHeader(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      rawToken = cookies[SESSION_COOKIE_NAME];
      viaCookie = true;
    }
  }

  if (!rawToken) return next();

  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT s.id AS session_id, s.expires_at, s.revoked_at, u.*
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) return next();
  if (row.revoked_at) return next();
  if (Number(row.is_active) !== 1) return next();
  if (String(row.expires_at) < new Date().toISOString()) return next();

  db.prepare('UPDATE sessions SET last_active_at = ? WHERE id = ?').run(new Date().toISOString(), String(row.session_id));

  req.auth = {
    sessionId: String(row.session_id),
    user: mapUserRow(row),
  };
  req.authViaCookie = viaCookie;
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Authentification requise. Veuillez vous connecter.' });
    return;
  }
  // CSRF check on cookie-authenticated mutations
  if (req.authViaCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const origin = req.headers.origin;
    const xReq = req.headers['x-requested-with'];
    if (origin) {
      const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '');
      try {
        const originHost = new URL(origin).host;
        if (expectedHost && originHost !== expectedHost && !xReq) {
          res.status(403).json({ error: 'Origine de requête non autorisée.' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Origine de requête invalide.' });
        return;
      }
    }
  }
  next();
}

export function requirePermission(resource: ModuleResource, action: PermissionAction = 'view') {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }
    if (!hasPermission(req.auth.user.role, resource, action)) {
      res.status(403).json({
        error: `Accès refusé : votre rôle (${req.auth.user.role}) n’a pas la permission « ${action} » sur « ${resource} ».`,
      });
      return;
    }
    next();
  };
}
