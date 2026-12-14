import { validateEnv } from './env.validation';

describe('validateEnv', () => {
  const validConfig = {
    NODE_ENV: 'production',
    JWT_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
    REDIS_URL: 'redis://localhost:6379',
    CORS_ORIGIN: 'https://admin.example.com',
    DATABASE_URL: 'postgresql://localhost:5432/mimkat',
  };

  it('accepts a valid production environment configuration and trims JWT secrets', () => {
    const result = validateEnv({
      ...validConfig,
      JWT_SECRET: `  ${validConfig.JWT_SECRET}  `,
    });
    expect(result.JWT_SECRET).toBe(validConfig.JWT_SECRET);
  });

  it('rejects wildcard or missing CORS_ORIGIN in production and invalid PORT', () => {
    expect(() => validateEnv({ ...validConfig, CORS_ORIGIN: '*' })).toThrow('CORS_ORIGIN');
    expect(() => validateEnv({ ...validConfig, PORT: '70000' })).toThrow('PORT');
  });

  it('rejects short or identical JWT secrets outside test mode', () => {
    expect(() => validateEnv({ ...validConfig, JWT_SECRET: 'short' })).toThrow(
      'at least 32 characters',
    );
    expect(() =>
      validateEnv({ ...validConfig, JWT_REFRESH_SECRET: validConfig.JWT_SECRET }),
    ).toThrow('distinct values');
  });

  it('rejects partially configured Firebase variables', () => {
    expect(() => validateEnv({ ...validConfig, FIREBASE_PROJECT_ID: 'proj-1' })).toThrow(
      'Incomplete Firebase configuration',
    );
  });
});
