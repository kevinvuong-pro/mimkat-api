import type { Request } from 'express';

function getAllowedFrontendOrigins(): string[] {
  const configuredOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)
    .filter((origin) => origin !== '*');

  if (configuredOrigins.length > 0) {
    return configuredOrigins;
  }

  return process.env.NODE_ENV === 'production'
    ? []
    : ['http://localhost:3001', 'http://localhost:3002'];
}

export function isAllowedFrontendUrl(url: string): boolean {
  try {
    const parsed = new URL(url);

    return (
      ['http:', 'https:'].includes(parsed.protocol) &&
      getAllowedFrontendOrigins().includes(parsed.origin)
    );
  } catch {
    return false;
  }
}

export function extractFrontendUrl(req: Request): string {
  // Try origin header first (most reliable for CORS requests)
  if (req.headers.origin && isAllowedFrontendUrl(req.headers.origin)) {
    return new URL(req.headers.origin).origin;
  }

  // Fallback to referer header
  if (req.headers.referer) {
    try {
      const refererUrl = new URL(req.headers.referer);
      if (isAllowedFrontendUrl(refererUrl.origin)) return refererUrl.origin;
    } catch {
      // Fall through to the configured frontend origin.
    }
  }

  // Use a configured frontend origin if no trusted request header is available.
  return getAllowedFrontendOrigins()[0] || 'http://localhost:3001';
}
