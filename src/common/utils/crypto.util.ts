import * as crypto from 'crypto';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function createExpiringToken(ttlHours: number): {
  token: string;
  digest: string;
  expiresAt: Date;
} {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date();
  expiresAt.setHours(expiresAt.getHours() + ttlHours);

  return {
    token,
    expiresAt,
    digest: sha256Hex(token),
  };
}
