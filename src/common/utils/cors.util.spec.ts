import { parseCorsOrigin } from './cors.util';

describe('parseCorsOrigin', () => {
  it('returns wildcard string in non-production and false in production when CORS_ORIGIN is *', () => {
    expect(parseCorsOrigin('*', 'development')).toBe('*');
    expect(parseCorsOrigin('*', 'production')).toBe(false);
  });

  it('splits comma-separated origins and strips trailing slashes', () => {
    expect(
      parseCorsOrigin('https://admin.mimkat.com/, http://localhost:3001/', 'production'),
    ).toEqual(['https://admin.mimkat.com', 'http://localhost:3001']);
  });
});
