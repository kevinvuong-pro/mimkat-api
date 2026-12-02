import { Request } from 'express';

import { extractFrontendUrl } from './frontend-url.util';

describe('extractFrontendUrl', () => {
  const originalCorsOrigin = process.env.CORS_ORIGIN;

  beforeEach(() => {
    process.env.CORS_ORIGIN = 'https://admin.example.com,https://app.example.com';
  });

  afterEach(() => {
    if (originalCorsOrigin === undefined) {
      delete process.env.CORS_ORIGIN;
    } else {
      process.env.CORS_ORIGIN = originalCorsOrigin;
    }
  });

  it('uses an allowlisted origin header', () => {
    const request = {
      headers: { origin: 'https://admin.example.com' },
    } as Request;

    expect(extractFrontendUrl(request)).toBe('https://admin.example.com');
  });

  it('ignores an untrusted origin and referer', () => {
    const request = {
      headers: {
        origin: 'https://attacker.example',
        referer: 'https://attacker.example/reset',
      },
    } as Request;

    expect(extractFrontendUrl(request)).toBe('https://admin.example.com');
  });

  it('uses only the origin of an allowlisted referer', () => {
    const request = {
      headers: { referer: 'https://app.example.com/register?next=/profile' },
    } as Request;

    expect(extractFrontendUrl(request)).toBe('https://app.example.com');
  });
});
